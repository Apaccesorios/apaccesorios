begin;
create schema ap_transfer_private;
revoke all on schema ap_transfer_private from public,anon,authenticated;
create table ap_transfer_private.intent (
  user_id uuid not null,
  xid xid8 not null,
  primary key(user_id,xid)
);
create table ap_transfer_private.reservations (
  sale_id uuid primary key references public.sales(id),
  user_id uuid not null references auth.users(id),
  request_id uuid not null,
  request_hash text not null,
  total numeric not null check(total>0),
  payment_method jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  expired_at timestamptz,
  unique(user_id,request_id)
);
create index ap_transfer_reservation_expiry on ap_transfer_private.reservations(expires_at) where expired_at is null;
create table ap_transfer_private.proof_uses (
  path text primary key,
  sale_id uuid not null references ap_transfer_private.reservations(sale_id),
  object_id uuid not null unique,
  created_at timestamptz not null default clock_timestamp()
);
create table ap_transfer_private.late (
  sale_id uuid primary key references ap_transfer_private.reservations(sale_id),
  proof_path text not null unique references ap_transfer_private.proof_uses(path),
  created_at timestamptz not null default clock_timestamp(),
  resolution_note text,
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id)
);
create index ap_transfer_late_tasks on ap_transfer_private.late(created_at desc,sale_id) where resolved_at is null;
create table ap_transfer_private.approvals (
  sale_id uuid primary key references ap_transfer_private.reservations(sale_id),
  payment_method_id uuid not null,
  bank_reference text not null,
  received_total numeric not null check(received_total>0),
  proof_path text not null references ap_transfer_private.proof_uses(path),
  reviewed_by uuid not null references auth.users(id),
  reviewed_at timestamptz not null default clock_timestamp(),
  unique(payment_method_id,bank_reference)
);
alter table ap_transfer_private.intent enable row level security;
alter table ap_transfer_private.reservations enable row level security;
alter table ap_transfer_private.proof_uses enable row level security;
alter table ap_transfer_private.late enable row level security;
alter table ap_transfer_private.approvals enable row level security;
revoke all on all tables in schema ap_transfer_private from public,anon,authenticated;

create function ap_transfer_private.reserve_intended(p_user uuid)
returns boolean language sql volatile set search_path='' as $$
  select exists(select 1 from ap_transfer_private.intent
    where user_id=p_user and xid=pg_current_xact_id())
$$;

create function ap_transfer_private.state(p_sale uuid)
returns text language sql stable set search_path='' as $$
  select case when l.resolved_at is not null then 'late_resolved'
    when l.sale_id is not null then 'late_review'
    when r.expired_at is not null then 'expired'
    when s.status='cancelled' then 'cancelled'
    when p.status='approved' then 'approved'
    when p.status='pending' then 'proof_pending'
    when r.expires_at<=now() then 'expired'
    when p.status='rejected' then 'proof_rejected'
    else 'awaiting_payment' end
  from ap_transfer_private.reservations r join public.sales s on s.id=r.sale_id
  left join public.sale_payment_proofs p on p.sale_id=r.sale_id
  left join ap_transfer_private.late l on l.sale_id=r.sale_id
  where r.sale_id=p_sale
$$;

create function ap_transfer_private.customer_response(p_sale uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('sale_id',r.sale_id,'total',r.total,'expires_at',r.expires_at,
    'state',status.val,'payment_method',case when status.val='awaiting_payment' then r.payment_method else null end)
  from ap_transfer_private.reservations r
  cross join lateral (select ap_transfer_private.state(r.sale_id) as val) status
  where r.sale_id=p_sale and r.user_id=auth.uid()
$$;

create function public.ap_transfer_methods()
returns table(id uuid,name text,entity text) language sql stable security definer set search_path='' as $$
  select m.id,m.name,m.entity from public.payment_methods m
  where auth.uid() is not null and m.is_active=true order by m.sort_order,m.name,m.id
$$;

create function public.ap_transfer_get(p_sale_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select ap_transfer_private.customer_response(p_sale_id)
$$;

create function public.ap_transfer_overview()
returns table(sale_id uuid,total numeric,expires_at timestamptz,state text)
language sql stable security definer set search_path='' as $$
  select r.sale_id,r.total,r.expires_at,ap_transfer_private.state(r.sale_id)
  from ap_transfer_private.reservations r where r.user_id=auth.uid() order by r.created_at desc limit 25
$$;

-- Expiry never acts on a submitted/approved proof; fulfilment remains on hold
-- for an administrative decision. Lock order is always sale -> proof.
create function ap_transfer_private.expire_one(p_sale uuid)
returns boolean language plpgsql set search_path='' as $$
declare current_state text; locked_until timestamptz;
begin
  select s.status,r.expires_at into current_state,locked_until
    from public.sales s join ap_transfer_private.reservations r on r.sale_id=s.id
    where s.id=p_sale for update of s;
  if current_state is distinct from 'pending' or locked_until>clock_timestamp()
    or exists(select 1 from public.sale_payment_proofs where sale_id=p_sale and status in ('pending','approved'))
  then return false; end if;
  update ap_transfer_private.reservations set expired_at=clock_timestamp() where sale_id=p_sale and expired_at is null;
  update public.sales set status='cancelled' where id=p_sale;
  return true;
end $$;

create function ap_transfer_private.expire_batch(p_limit int default 25)
returns integer language plpgsql set search_path='' as $$
declare row record; n int:=0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('ap_transfer_expiry',0)) then return 0; end if;
  for row in
    select s.id from ap_transfer_private.reservations r join public.sales s on s.id=r.sale_id
    where expired_at is null and r.expires_at<=clock_timestamp() and s.status='pending'
      and not exists(select 1 from public.sale_payment_proofs p where p.sale_id=s.id and p.status in ('pending','approved'))
    order by r.expires_at,r.sale_id limit least(50,greatest(1,coalesce(p_limit,25)))
    for update of s skip locked
  loop
    if ap_transfer_private.expire_one(row.id) then n:=n+1; end if;
  end loop;
  return n;
end $$;

create function public.ap_transfer_reserve(
  p_request_id uuid,p_products jsonb,p_recipient_mode text,p_delivery jsonb,
  p_payment_method_id uuid,p_expected_total numeric,p_recipient_name text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); prior ap_transfer_private.reservations%rowtype;
  digest text; sale uuid; account jsonb; order_total numeric; old_sale uuid;
begin
  if actor is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_request_id is null or p_expected_total is null or p_expected_total<=0
     or p_expected_total::text in ('NaN','Infinity','-Infinity') then
    raise exception 'Revisa el total y confirma nuevamente tu pedido.' using errcode='22023';
  end if;
  -- Request hash is private, not an authentication mechanism.
  digest:=md5(jsonb_build_array(p_products,p_recipient_mode,p_delivery,p_payment_method_id,
                              p_expected_total,p_recipient_name)::text);
  perform pg_advisory_xact_lock(hashtextextended('ap_transfer_reserve:'||actor::text,0));
  select * into prior from ap_transfer_private.reservations where user_id=actor and request_id=p_request_id;
  if found then
    if prior.request_hash<>digest then
      raise exception 'La solicitud cambió. Vuelve a confirmar con los datos nuevos.' using errcode='22023';
    end if;
    return ap_transfer_private.customer_response(prior.sale_id);
  end if;

  -- Frontend retries are safe and abandoned carts do not multiply stock holds.
  for old_sale in select s.id from ap_transfer_private.reservations r join public.sales s on s.id=r.sale_id
    where r.user_id=actor and r.expired_at is null and s.status='pending' and r.expires_at<=clock_timestamp()
    order by r.created_at,r.sale_id
  loop perform ap_transfer_private.expire_one(old_sale); end loop;
  if exists(select 1 from ap_transfer_private.reservations r join public.sales s on s.id=r.sale_id
     where r.user_id=actor and s.status='pending'
       and ap_transfer_private.state(r.sale_id) in ('awaiting_payment','proof_rejected')) then
    raise exception 'Ya tienes un pedido pendiente de transferir. Ábrelo en Pedidos para continuarlo o cancelarlo.' using errcode='22023';
  end if;
  if (select count(*) from ap_transfer_private.reservations r
      join public.sales s on s.id=r.sale_id
      where r.user_id=actor and s.status='pending')>=3 then
    raise exception 'Ya tienes varios pedidos en revisión. Continúa desde Pedidos antes de crear otro.' using errcode='22023';
  end if;
  select jsonb_build_object('id',m.id,'name',m.name,'entity',m.entity,'account_type',m.account_type,
    'account_number',m.account_number,'account_holder',m.account_holder,'instructions',m.instructions)
    into account from public.payment_methods m
    where m.id=p_payment_method_id and m.is_active=true and nullif(trim(m.account_number),'') is not null
    for share;
  if account is null then raise exception 'El medio de pago no está disponible. No transfieras.' using errcode='22023'; end if;
  insert into ap_transfer_private.intent values(actor,pg_current_xact_id());
  sale:=public.confirmar_pedido_cliente_v5(p_products,'contado',p_recipient_mode,p_delivery,true,
    p_recipient_name,p_payment_method_id,null,'transferencia',null);
  delete from ap_transfer_private.intent where user_id=actor and xid=pg_current_xact_id();
  select s.total into order_total from public.sales s where s.id=sale;
  if order_total is distinct from p_expected_total then
    raise exception 'Cambió el total de los productos. No transfieras: revisa nuevamente el carrito.' using errcode='22023';
  end if;
  insert into ap_transfer_private.reservations(sale_id,user_id,request_id,request_hash,total,payment_method,expires_at)
    values(sale,actor,p_request_id,digest,order_total,account,clock_timestamp()+interval '60 minutes');
  return ap_transfer_private.customer_response(sale);
end $$;

create function public.ap_transfer_cancel(p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_state text;
begin
  perform 1 from public.sales s join ap_transfer_private.reservations r on r.sale_id=s.id
    where s.id=p_sale_id and r.user_id=auth.uid() for update of s;
  if not found then raise exception 'Reserva no disponible.' using errcode='42501'; end if;
  perform ap_transfer_private.expire_one(p_sale_id);
  current_state:=ap_transfer_private.state(p_sale_id);
  if current_state in ('awaiting_payment','proof_rejected') then
    update public.sales set status='cancelled' where id=p_sale_id;
  elsif current_state not in ('expired','cancelled') then
    raise exception 'No puedes cancelar un pedido con pago en revisión o aprobado. Contáctanos desde Ayuda AP.' using errcode='22023';
  end if;
  return ap_transfer_private.customer_response(p_sale_id);
end $$;

-- Optimistic on normal rows, internally gated on reservations; serializes a
-- path against both future reserved and legacy use. Direct RLS inserts cannot bypass this.
create function ap_transfer_private.guard_proof()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  reserved boolean; path_owner uuid;
begin
  if tg_op='DELETE' then
    if exists(select 1 from ap_transfer_private.reservations r where r.sale_id=old.sale_id)
      then raise exception 'El comprobante de una reserva debe conservarse.' using errcode='22023'; end if;
    return old;
  end if;
  if new.proof_path is not null then
    perform pg_advisory_xact_lock(hashtextextended('ap_transfer_proof:'||new.proof_path,0));
  end if;
  select u.sale_id into path_owner from ap_transfer_private.proof_uses u where u.path=new.proof_path;
  if path_owner is not null and path_owner<>new.sale_id then
    raise exception 'Este archivo ya está asociado a otro pedido.' using errcode='22023';
  end if;
  if tg_op='UPDATE' and new.sale_id is distinct from old.sale_id
     and exists(select 1 from ap_transfer_private.reservations r where r.sale_id=old.sale_id) then
    raise exception 'No se puede mover un comprobante de reserva.' using errcode='22023';
  end if;
  select exists(select 1 from ap_transfer_private.reservations r where r.sale_id=new.sale_id) into reserved;
  if not reserved then return new; end if;
  if not exists(select 1 from ap_transfer_private.proof_uses u where u.sale_id=new.sale_id and u.path=new.proof_path)
    then raise exception 'Adjunta el comprobante a través del pedido reservado.' using errcode='22023'; end if;
  if new.status='pending' and (tg_op='INSERT' or old.status is distinct from new.status or old.proof_path is distinct from new.proof_path) then
    if ap_transfer_private.state(new.sale_id) not in ('awaiting_payment','proof_rejected')
     then raise exception 'El comprobante ya no puede asociarse a la reserva activa.' using errcode='22023'; end if;
  end if;
  if new.status='approved' and not exists(select 1 from ap_transfer_private.approvals a
    where a.sale_id=new.sale_id and a.proof_path=new.proof_path and a.payment_method_id=new.payment_method_id)
    then raise exception 'Verifica monto recibido y referencia bancaria antes de aprobar.' using errcode='22023'; end if;
  if tg_op='UPDATE' and old.status='approved' and
    (new.status,new.proof_path,new.payment_method_id,new.customer_id)
    is distinct from (old.status,old.proof_path,old.payment_method_id,old.customer_id) then
    raise exception 'Para cambiar un pago aprobado debes hacer conciliación manual.' using errcode='22023';
  end if;
  return new;
end $$;
create trigger ap_transfer_proof_guard before insert or update or delete on public.sale_payment_proofs
for each row execute function ap_transfer_private.guard_proof();

create function public.ap_transfer_attach_proof(p_sale_id uuid,p_proof_path text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); sale public.sales%rowtype; uploaded_id uuid; prior_public text; prior_path uuid;
  expires timestamptz; result jsonb; previous_late text;
begin
  if actor is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  select s.* into sale from public.sales s join ap_transfer_private.reservations r on r.sale_id=s.id
    where s.id=p_sale_id and r.user_id=actor for update of s;
  if not found then raise exception 'Reserva no disponible.' using errcode='42501'; end if;
  if p_proof_path is null or p_proof_path !~ ('^'||actor::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$') then
    raise exception 'El archivo del comprobante no es válido.' using errcode='22023';
  end if;
  -- Idempotent after a committed upload even if the HTTP response was lost.
  select u.sale_id into prior_path from ap_transfer_private.proof_uses u where u.path=p_proof_path;
  if prior_path=p_sale_id then return ap_transfer_private.customer_response(p_sale_id); end if;

  perform pg_advisory_xact_lock(hashtextextended('ap_transfer_proof:'||p_proof_path,0));
  select o.id into uploaded_id from storage.objects o
    where o.bucket_id='comprobantes_compras' and o.name=p_proof_path
      and (o.metadata->>'mimetype') in ('image/jpeg','image/png','image/webp')
      and case when (o.metadata->>'size') ~ '^[0-9]{1,9}$' then
        (o.metadata->>'size')::int between 1 and 5242880 else false end
    for key share;
  if uploaded_id is null then raise exception 'No encontramos una imagen JPG, PNG o WEBP válida de hasta 5 MB.' using errcode='22023'; end if;
  if exists(select 1 from public.sale_payment_proofs p where p.proof_path=p_proof_path)
     or exists(select 1 from ap_transfer_private.proof_uses u where u.path=p_proof_path or u.object_id=uploaded_id)
  then raise exception 'Este archivo ya se usó. Revisa el comprobante que corresponde al pedido.' using errcode='22023'; end if;

  select p.status into prior_public from public.sale_payment_proofs p where p.sale_id=p_sale_id for update;
  if prior_public in ('pending','approved') then
    raise exception 'Ya hay un comprobante en revisión o aprobado para este pedido.' using errcode='22023';
  end if;
  select r.expires_at into expires from ap_transfer_private.reservations r where r.sale_id=p_sale_id;
  select l.proof_path into previous_late from ap_transfer_private.late l where l.sale_id=p_sale_id;
  if previous_late is not null then
    raise exception 'Ya recibimos un comprobante fuera de plazo. Consulta su estado en Pedidos.' using errcode='22023';
  end if;
  if sale.status not in ('pending','cancelled') then
    raise exception 'El estado de este pedido no admite otro comprobante.' using errcode='22023';
  end if;
  insert into ap_transfer_private.proof_uses(path,sale_id,object_id) values(p_proof_path,p_sale_id,uploaded_id);
  if sale.status='cancelled' or expires<=clock_timestamp() then
    if sale.status='pending' then perform ap_transfer_private.expire_one(p_sale_id); end if;
    insert into ap_transfer_private.late(sale_id,proof_path) values(p_sale_id,p_proof_path);
  else
    insert into public.sale_payment_proofs(sale_id,customer_id,payment_method_id,proof_path,status)
      values(p_sale_id,sale.customer_id,sale.payment_method_id,p_proof_path,'pending')
    on conflict(sale_id) do update
      set proof_path=excluded.proof_path,status='pending',reviewed_by=null,reviewed_at=null,
          admin_observations=null,created_at=clock_timestamp()
      where sale_payment_proofs.status='rejected';
  end if;
  return ap_transfer_private.customer_response(p_sale_id);
end $$;

create function ap_transfer_private.guard_sale()
returns trigger language plpgsql security definer set search_path='' as $$
declare proof text;
begin
  if not exists(select 1 from ap_transfer_private.reservations r where r.sale_id=old.id) then return new; end if;
  if (new.id,new.total,new.customer_id,new.payment_type,new.payment_mode,new.payment_method_id)
    is distinct from (old.id,old.total,old.customer_id,old.payment_type,old.payment_mode,old.payment_method_id) then
    raise exception 'No se puede cambiar un importe o destino de cobro reservado.' using errcode='22023';
  end if;
  if new.status is not distinct from old.status then return new; end if;
  select p.status into proof from public.sale_payment_proofs p where p.sale_id=old.id;
  if old.status='cancelled' then
    raise exception 'La reserva cancelada no se puede reabrir.' using errcode='22023';
  end if;
  if new.status='cancelled' and proof in ('pending','approved') then
    raise exception 'No se puede liberar esta reserva: primero concilia el comprobante.' using errcode='22023';
  end if;
  if new.status in ('confirmed','preparing','shipped','delivered')
     and proof is distinct from 'approved' then
    raise exception 'Debes aprobar el comprobante antes de procesar el pedido.' using errcode='22023';
  end if;
  return new;
end $$;
create trigger ap_transfer_sale_guard before update of id,total,customer_id,payment_type,payment_mode,payment_method_id,status
on public.sales for each row execute function ap_transfer_private.guard_sale();

-- Reserve checkout deducts stock through v3. New orders restore automatically
-- for all cancellation entry points, exactly once; guard never reopens them.
create function ap_transfer_private.return_stock()
returns trigger language plpgsql security definer set search_path='' as $$
declare item record;
begin
  if not exists(select 1 from ap_transfer_private.reservations r where r.sale_id=new.id) then return new; end if;
  for item in select i.product_id,sum(i.quantity)::int as quantity from public.sale_items i
    where i.sale_id=new.id and i.product_id is not null group by i.product_id order by i.product_id
  loop
    update public.products p set stock=p.stock+item.quantity where p.id=item.product_id;
  end loop;
  return new;
end $$;
create trigger ap_transfer_return_stock after update of status on public.sales
for each row when (old.status is distinct from new.status and new.status='cancelled')
execute function ap_transfer_private.return_stock();

create function public.ap_transfer_admin_approve(p_sale_id uuid,p_received_total numeric,
  p_bank_reference text,p_note text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); sale public.sales%rowtype; p public.sale_payment_proofs%rowtype;
  ref text:=upper(regexp_replace(trim(p_bank_reference),'[[:space:]-]+','','g'));
  prior ap_transfer_private.approvals%rowtype;
begin
  if actor is null or not coalesce(public.is_admin(),false) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  select s.* into sale from public.sales s join ap_transfer_private.reservations r on r.sale_id=s.id
    where s.id=p_sale_id for update of s;
  if not found then raise exception 'Reserva no disponible.' using errcode='22023'; end if;
  if sale.total is null or p_received_total is distinct from sale.total then
    raise exception 'El monto recibido no coincide con el total reservado. No apruebes; concilia el pago.' using errcode='22023';
  end if;
  if ref is null or ref !~ '^[0-9A-Z]{4,80}$' then
    raise exception 'Escribe la referencia bancaria de la transferencia.' using errcode='22023';
  end if;
  select * into prior from ap_transfer_private.approvals a where a.sale_id=p_sale_id;
  if found then
    if prior.bank_reference=ref and prior.received_total=p_received_total then return true; end if;
    raise exception 'Este pago ya se había aprobado con otra referencia.' using errcode='22023';
  end if;
  select * into p from public.sale_payment_proofs x where x.sale_id=p_sale_id for update;
  if sale.status is distinct from 'pending' or p.status is distinct from 'pending' then
    raise exception 'No hay un comprobante pendiente de una reserva activa.' using errcode='22023';
  end if;
  if not exists(select 1 from ap_transfer_private.proof_uses u
    join storage.objects o on o.id=u.object_id and o.bucket_id='comprobantes_compras' and o.name=u.path
    where u.sale_id=p_sale_id and u.path=p.proof_path)
    then raise exception 'El archivo del comprobante ya no está disponible para verificar.' using errcode='22023';
  end if;
  -- Failure leaves both the financial review and proof untouched.
  insert into ap_transfer_private.approvals(sale_id,payment_method_id,bank_reference,received_total,proof_path,reviewed_by)
    values(p_sale_id,sale.payment_method_id,ref,p_received_total,p.proof_path,actor);
  return public.admin_aprobar_comprobante_compra(p_sale_id,p_note);
exception when unique_violation then
  raise exception 'Esta referencia bancaria ya se usó. Revisa si el comprobante está repetido.' using errcode='22023';
end $$;

create function public.ap_transfer_admin_flags(p_sales uuid[])
returns table(sale_id uuid,state text,total numeric,expires_at timestamptz)
language sql stable security definer set search_path='' as $$
  select r.sale_id,ap_transfer_private.state(r.sale_id),r.total,r.expires_at
  from ap_transfer_private.reservations r where r.sale_id=any(p_sales[1:100])
    and auth.uid() is not null and public.is_admin()
$$;

create function public.ap_transfer_admin_late(p_offset int default 0)
returns table(sale_id uuid,total numeric,proof_path text,created_at timestamptz,status text,note text)
language sql stable security definer set search_path='' as $$
  select l.sale_id,r.total,l.proof_path,l.created_at,
    case when l.resolved_at is null then 'late_review' else 'late_resolved' end,l.resolution_note
  from ap_transfer_private.late l join ap_transfer_private.reservations r on r.sale_id=l.sale_id
  where auth.uid() is not null and public.is_admin() order by l.resolved_at is not null,l.created_at desc,l.sale_id
  offset greatest(0,coalesce(p_offset,0)) limit 25
$$;

create function public.ap_transfer_admin_resolve_late(p_sale_id uuid,p_note text)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); note text:=trim(p_note);
begin
  if actor is null or not coalesce(public.is_admin(),false) then raise exception 'Sin acceso.' using errcode='42501'; end if;
  if note is null or char_length(note) not between 8 and 500
    then raise exception 'Describe qué gestionaste fuera de la app; no incluyas datos bancarios.' using errcode='22023'; end if;
  update ap_transfer_private.late set resolution_note=note,resolved_at=clock_timestamp(),resolved_by=actor
    where sale_id=p_sale_id and resolved_at is null;
  return found;
end $$;

revoke all on all functions in schema ap_transfer_private from public,anon,authenticated;
revoke all on function public.ap_transfer_methods(),public.ap_transfer_get(uuid),public.ap_transfer_overview(),
  public.ap_transfer_reserve(uuid,jsonb,text,jsonb,uuid,numeric,text),public.ap_transfer_cancel(uuid),
  public.ap_transfer_attach_proof(uuid,text),public.ap_transfer_admin_flags(uuid[]),
  public.ap_transfer_admin_approve(uuid,numeric,text,text),public.ap_transfer_admin_late(int),
  public.ap_transfer_admin_resolve_late(uuid,text) from public,anon,authenticated;
grant execute on function public.ap_transfer_methods(),public.ap_transfer_get(uuid),public.ap_transfer_overview(),
  public.ap_transfer_reserve(uuid,jsonb,text,jsonb,uuid,numeric,text),public.ap_transfer_cancel(uuid),
  public.ap_transfer_attach_proof(uuid,text),public.ap_transfer_admin_flags(uuid[]),
  public.ap_transfer_admin_approve(uuid,numeric,text,text),public.ap_transfer_admin_late(int),
  public.ap_transfer_admin_resolve_late(uuid,text) to authenticated;

do $guard$
declare src text;
begin
  select prosrc into src from pg_proc where oid='public.confirmar_pedido_cliente_v3(jsonb,text,uuid,text,text,text)'::regprocedure;
  if replace(src,chr(13),'') is distinct from $baseline$
DECLARE
    v_user_id uuid;
    v_customer_id uuid;
    v_sale_id uuid;
    v_total numeric := 0;
    v_item record;
    v_product record;
    v_quantity integer;
    v_product_id uuid;
    v_account record;
    v_method record;
    v_file_exists boolean;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Debes iniciar sesión para realizar un pedido.';
    END IF;

    IF p_payment_type IS NULL
       OR p_payment_type NOT IN ('contado', 'credito') THEN
        RAISE EXCEPTION 'Selecciona una modalidad de pago válida.';
    END IF;

    IF p_productos IS NULL
       OR jsonb_typeof(p_productos) <> 'array'
       OR jsonb_array_length(p_productos) = 0 THEN
        RAISE EXCEPTION 'El carrito está vacío.';
    END IF;

    IF jsonb_array_length(p_productos) > 100 THEN
        RAISE EXCEPTION 'El pedido supera el máximo de productos permitidos.';
    END IF;

    SELECT id
    INTO v_customer_id
    FROM public.customers
    WHERE user_id = v_user_id;

    IF v_customer_id IS NULL THEN
        RAISE EXCEPTION 'No se encontró tu registro de cliente.';
    END IF;

    -- Validar contado
    IF p_payment_type = 'contado' THEN

        IF p_repayment_frequency IS NOT NULL THEN
            RAISE EXCEPTION 'El pago de contado no debe tener frecuencia de cuotas.';
        END IF;

        IF p_payment_mode IS NULL
           OR p_payment_mode NOT IN ('transferencia', 'contra_entrega') THEN
            RAISE EXCEPTION 'Selecciona transferencia o pago contra entrega.';
        END IF;

        IF p_payment_mode = 'transferencia' THEN

            IF p_payment_method_id IS NULL THEN
                RAISE EXCEPTION 'Selecciona el medio de pago.';
            END IF;

            IF p_proof_path IS NULL
               OR btrim(p_proof_path) = ''
               OR position('..' in p_proof_path) > 0
               OR left(p_proof_path, length(v_user_id::text) + 1)
                    <> v_user_id::text || '/' THEN
                RAISE EXCEPTION 'Debes adjuntar un comprobante de pago válido.';
            END IF;

            SELECT *
            INTO v_method
            FROM public.payment_methods
            WHERE id = p_payment_method_id
              AND is_active = true;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'El medio de pago seleccionado no está disponible.';
            END IF;

            SELECT EXISTS (
                SELECT 1
                FROM storage.objects
                WHERE bucket_id = 'comprobantes_compras'
                  AND name = p_proof_path
            )
            INTO v_file_exists;

            IF NOT v_file_exists THEN
                RAISE EXCEPTION 'No encontramos el comprobante cargado. Intenta subirlo nuevamente.';
            END IF;

        ELSE
            IF p_payment_method_id IS NOT NULL
               OR p_proof_path IS NOT NULL THEN
                RAISE EXCEPTION 'El pago contra entrega no requiere medio de pago anticipado ni comprobante.';
            END IF;
        END IF;
    END IF;

    -- Validar crédito
    IF p_payment_type = 'credito' THEN

        IF p_payment_method_id IS NOT NULL
           OR p_payment_mode IS NOT NULL
           OR p_proof_path IS NOT NULL THEN
            RAISE EXCEPTION 'El pedido a crédito no debe incluir datos de pago de contado.';
        END IF;

        IF p_repayment_frequency IS NULL
           OR p_repayment_frequency NOT IN ('weekly', 'biweekly') THEN
            RAISE EXCEPTION 'Selecciona frecuencia semanal o quincenal.';
        END IF;

        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_customer_id;

        IF NOT FOUND OR v_account.account_status <> 'active' THEN
            RAISE EXCEPTION 'Necesitas tener un crédito aprobado y activo para comprar a crédito.';
        END IF;
    END IF;

    -- Validar productos
    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_productos)
    LOOP
        IF jsonb_typeof(v_item.value) <> 'object'
           OR NOT (v_item.value ? 'product_id')
           OR NOT (v_item.value ? 'quantity') THEN
            RAISE EXCEPTION 'El formato de un producto no es válido.';
        END IF;

        IF v_item.value->>'product_id' IS NULL
           OR v_item.value->>'product_id' !~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
            RAISE EXCEPTION 'El identificador de un producto no es válido.';
        END IF;

        IF v_item.value->>'quantity' IS NULL
           OR v_item.value->>'quantity' !~ '^[0-9]+$' THEN
            RAISE EXCEPTION 'Una cantidad no es válida.';
        END IF;

        v_quantity := (v_item.value->>'quantity')::integer;

        IF v_quantity <= 0 OR v_quantity > 10000 THEN
            RAISE EXCEPTION 'Las cantidades deben estar entre 1 y 10000.';
        END IF;

        v_product_id := (v_item.value->>'product_id')::uuid;

        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(p_productos) AS x(value)
            WHERE (x.value->>'product_id')::uuid = v_product_id
            GROUP BY (x.value->>'product_id')::uuid
            HAVING COUNT(*) > 1
        ) THEN
            RAISE EXCEPTION 'Hay productos repetidos en el carrito.';
        END IF;
    END LOOP;

    -- Bloquear productos y comprobar inventario
    FOR v_item IN
        SELECT
            (value->>'product_id')::uuid AS product_id,
            (value->>'quantity')::integer AS quantity
        FROM jsonb_array_elements(p_productos)
        ORDER BY (value->>'product_id')::uuid
    LOOP
        SELECT id, name, sale_price, stock, active
        INTO v_product
        FROM public.products
        WHERE id = v_item.product_id
        FOR UPDATE;

        IF NOT FOUND OR v_product.active IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Uno de los productos ya no está disponible.';
        END IF;

        IF v_product.stock < v_item.quantity THEN
            RAISE EXCEPTION 'Existencias insuficientes para: %', v_product.name;
        END IF;

        IF v_product.sale_price IS NULL OR v_product.sale_price <= 0 THEN
            RAISE EXCEPTION 'El precio de un producto no es válido.';
        END IF;

        v_total := v_total + (v_product.sale_price * v_item.quantity);
    END LOOP;

    v_total := ap_referrals.checkout_net_price(v_user_id, v_total);

    -- Verificar cupo y bloquear cuenta de crédito
    IF p_payment_type = 'credito' THEN

        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_customer_id
        FOR UPDATE;

        IF NOT FOUND OR v_account.account_status <> 'active' THEN
            RAISE EXCEPTION 'La cuenta de crédito no está activa.';
        END IF;

        IF v_account.available_balance < v_total THEN
            RAISE EXCEPTION
                'Cupo insuficiente. Disponible: %, pedido: %.',
                v_account.available_balance,
                v_total;
        END IF;
    END IF;

    -- Crear pedido
    INSERT INTO public.sales (
        customer_id,
        sale_date,
        total,
        payment_type,
        payment_method_id,
        repayment_frequency,
        payment_mode,
        status,
        notes
    )
    VALUES (
        v_customer_id,
        now(),
        v_total,
        p_payment_type,
        p_payment_method_id,
        p_repayment_frequency,
        CASE
            WHEN p_payment_type = 'contado' THEN p_payment_mode
            ELSE NULL
        END,
        'pending',
        'Pedido creado por el cliente desde AP ACCESORIOS.'
    )
    RETURNING id INTO v_sale_id;

    -- Registrar comprobante de transferencia
    IF p_payment_type = 'contado'
       AND p_payment_mode = 'transferencia' THEN

        INSERT INTO public.sale_payment_proofs (
            sale_id,
            customer_id,
            payment_method_id,
            proof_path,
            status
        )
        VALUES (
            v_sale_id,
            v_customer_id,
            p_payment_method_id,
            p_proof_path,
            'pending'
        );
    END IF;

    -- Registrar productos y descontar inventario
    FOR v_item IN
        SELECT
            (value->>'product_id')::uuid AS product_id,
            (value->>'quantity')::integer AS quantity
        FROM jsonb_array_elements(p_productos)
        ORDER BY (value->>'product_id')::uuid
    LOOP
        SELECT id, name, sale_price
        INTO v_product
        FROM public.products
        WHERE id = v_item.product_id;

        INSERT INTO public.sale_items (
            sale_id,
            product_id,
            product_name,
            quantity,
            unit_price,
            subtotal
        )
        VALUES (
            v_sale_id,
            v_product.id,
            v_product.name,
            v_item.quantity,
            v_product.sale_price,
            v_product.sale_price * v_item.quantity
        );

        UPDATE public.products
        SET stock = stock - v_item.quantity
        WHERE id = v_product.id;
    END LOOP;

    RETURN v_sale_id;
END;
$baseline$ then
    raise exception 'La función de pedidos cambió; se debe revisar con su nueva versión.';
  end if;
end $guard$;
do $guard$
declare src text;
begin
  select prosrc into src from pg_proc where oid='public.admin_actualizar_estado_pedido(uuid,text)'::regprocedure;
  if replace(src,chr(13),'') is distinct from $baseline$
DECLARE
    v_sale RECORD;
    v_account RECORD;
    v_credit_id uuid;
    v_credit RECORD;
    v_installment_count integer;
    v_installment_amount numeric;
    v_due_days integer;
    v_number integer;
    v_amount numeric;
BEGIN
    -- Verificar administrador
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'No tienes permisos para administrar pedidos.';
    END IF;

    -- Validar estado: el administrador NO puede marcar entregado
    IF p_estado IS NULL
       OR p_estado NOT IN (
            'pending',
            'confirmed',
            'preparing',
            'shipped',
            'cancelled'
       ) THEN
        RAISE EXCEPTION
            'Estado no válido. La entrega debe ser confirmada por el cliente.';
    END IF;

    -- Verificar identificador
    IF p_sale_id IS NULL THEN
        RAISE EXCEPTION 'Debes indicar un pedido válido.';
    END IF;

    -- Bloquear pedido
    SELECT *
    INTO v_sale
    FROM public.sales
    WHERE id = p_sale_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No se encontró el pedido.';
    END IF;

    IF v_sale.status = 'cancelled' THEN
        RAISE EXCEPTION 'Un pedido cancelado no se puede modificar.';
    END IF;

    IF v_sale.status IN ('shipped', 'delivered')
       AND p_estado = 'cancelled' THEN
        RAISE EXCEPTION 'No se puede cancelar un pedido enviado o entregado.';
    END IF;

    IF v_sale.status = p_estado THEN
        RETURN true;
    END IF;

    -- APROBACIÓN DEL PEDIDO
    IF p_estado = 'confirmed'
       AND v_sale.status = 'pending'
       AND v_sale.payment_type = 'credito' THEN

        IF v_sale.customer_id IS NULL THEN
            RAISE EXCEPTION 'El pedido no tiene un cliente asociado.';
        END IF;

        IF v_sale.repayment_frequency IS NULL
           OR v_sale.repayment_frequency NOT IN ('weekly', 'biweekly') THEN
            RAISE EXCEPTION 'El pedido no tiene una frecuencia de crédito válida.';
        END IF;

        IF v_sale.total IS NULL OR v_sale.total <= 0 THEN
            RAISE EXCEPTION 'El valor del pedido no es válido.';
        END IF;

        -- Bloquear cuenta de crédito
        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_sale.customer_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'El cliente no tiene una cuenta de crédito.';
        END IF;

        IF v_account.account_status IS DISTINCT FROM 'active' THEN
            RAISE EXCEPTION 'La cuenta de crédito del cliente no está activa.';
        END IF;

        IF v_account.available_balance IS NULL
           OR v_account.available_balance < v_sale.total THEN
            RAISE EXCEPTION
                'Cupo insuficiente. Disponible: %, pedido: %.',
                v_account.available_balance,
                v_sale.total;
        END IF;

        -- Evitar crédito duplicado
        IF EXISTS (
            SELECT 1
            FROM public.credits
            WHERE sale_id = p_sale_id
        ) THEN
            RAISE EXCEPTION 'Este pedido ya tiene un crédito registrado.';
        END IF;

        -- Definir número de cuotas
        IF v_sale.repayment_frequency = 'weekly' THEN
            v_installment_count := 4;
        ELSE
            v_installment_count := 2;
        END IF;

        -- Crear crédito sin intereses
        INSERT INTO public.credits (
            customer_id,
            sale_id,
            principal,
            interest_rate,
            interest_amount,
            total_amount,
            paid_amount,
            status,
            repayment_frequency,
            installment_count
        )
        VALUES (
            v_sale.customer_id,
            p_sale_id,
            v_sale.total,
            0,
            0,
            v_sale.total,
            0,
            'active',
            v_sale.repayment_frequency,
            v_installment_count
        )
        RETURNING id INTO v_credit_id;

        -- Crear cuotas
        v_installment_amount :=
            ROUND(v_sale.total / v_installment_count, 2);

        FOR v_number IN 1..v_installment_count LOOP

            IF v_sale.repayment_frequency = 'weekly' THEN
                v_due_days := v_number * 7;
            ELSE
                v_due_days := v_number * 15;
            END IF;

            -- Ajustar última cuota por redondeo
            IF v_number = v_installment_count THEN
                v_amount :=
                    v_sale.total -
                    (v_installment_amount * (v_installment_count - 1));
            ELSE
                v_amount := v_installment_amount;
            END IF;

            INSERT INTO public.installments (
                credit_id,
                installment_number,
                due_date,
                amount,
                paid_amount,
                status
            )
            VALUES (
                v_credit_id,
                v_number,
                CURRENT_DATE + v_due_days,
                v_amount,
                0,
                'pending'
            );
        END LOOP;

        -- Actualizar cupo utilizado
        UPDATE public.credit_accounts
        SET
            used_balance = used_balance + v_sale.total,
            updated_at = now()
        WHERE id = v_account.id;

        -- Registrar movimiento de compra
        INSERT INTO public.credit_movements (
            customer_id,
            credit_account_id,
            credit_id,
            sale_id,
            movement_type,
            amount,
            description,
            created_by
        )
        VALUES (
            v_sale.customer_id,
            v_account.id,
            v_credit_id,
            p_sale_id,
            'purchase',
            v_sale.total,
            'Crédito generado por aprobación del pedido.',
            auth.uid()
        );
    END IF;

    -- CANCELACIÓN
    IF p_estado = 'cancelled' THEN

        SELECT *
        INTO v_credit
        FROM public.credits
        WHERE sale_id = p_sale_id
        FOR UPDATE;

        IF FOUND THEN

            IF v_credit.total_amount IS NULL
               OR v_credit.total_amount <= 0 THEN
                RAISE EXCEPTION 'El valor del crédito no permite realizar la reversión.';
            END IF;

            -- Comprobar pagos directos
            IF EXISTS (
                SELECT 1
                FROM public.payments
                WHERE credit_id = v_credit.id
            ) THEN
                RAISE EXCEPTION
                    'No se puede cancelar: el crédito tiene pagos registrados.';
            END IF;

            -- Comprobar pagos distribuidos
            IF EXISTS (
                SELECT 1
                FROM public.payment_applications
                WHERE credit_id = v_credit.id
            ) THEN
                RAISE EXCEPTION
                    'No se puede cancelar: el crédito tiene aplicaciones de pago.';
            END IF;

            IF v_credit.paid_amount > 0 THEN
                RAISE EXCEPTION
                    'No se puede cancelar: el crédito tiene saldo pagado.';
            END IF;

            -- Bloquear cuenta
            SELECT *
            INTO v_account
            FROM public.credit_accounts
            WHERE customer_id = v_sale.customer_id
            FOR UPDATE;

            IF NOT FOUND THEN
                RAISE EXCEPTION
                    'No se encontró la cuenta de crédito para liberar el cupo.';
            END IF;

            IF v_account.used_balance < v_credit.total_amount THEN
                RAISE EXCEPTION
                    'El saldo utilizado no permite realizar la reversión.';
            END IF;

            -- Liberar cupo
            UPDATE public.credit_accounts
            SET
                used_balance = used_balance - v_credit.total_amount,
                updated_at = now()
            WHERE id = v_account.id;

            -- Cancelar cuotas
            UPDATE public.installments
            SET status = 'cancelled'
            WHERE credit_id = v_credit.id;

            -- Cancelar crédito conservando historial
            UPDATE public.credits
            SET status = 'cancelled'
            WHERE id = v_credit.id;

            -- Registrar reversión
            INSERT INTO public.credit_movements (
                customer_id,
                credit_account_id,
                credit_id,
                sale_id,
                movement_type,
                amount,
                description,
                created_by
            )
            VALUES (
                v_sale.customer_id,
                v_account.id,
                v_credit.id,
                p_sale_id,
                'reversal',
                v_credit.total_amount,
                'Reversión de crédito por cancelación de pedido sin pagos.',
                auth.uid()
            );
        END IF;

        -- Devolver inventario
        UPDATE public.products AS p
        SET stock = p.stock + cantidades.cantidad
        FROM (
            SELECT
                product_id,
                SUM(quantity)::integer AS cantidad
            FROM public.sale_items
            WHERE sale_id = p_sale_id
              AND product_id IS NOT NULL
            GROUP BY product_id
        ) AS cantidades
        WHERE p.id = cantidades.product_id;
    END IF;

    -- Actualizar estado del pedido
    UPDATE public.sales
    SET status = p_estado
    WHERE id = p_sale_id;

    RETURN true;
END;
$baseline$ then
    raise exception 'La función de pedidos cambió; se debe revisar con su nueva versión.';
  end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.confirmar_pedido_cliente_v3(p_productos jsonb, p_payment_type text, p_payment_method_id uuid DEFAULT NULL::uuid, p_repayment_frequency text DEFAULT NULL::text, p_payment_mode text DEFAULT NULL::text, p_proof_path text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_user_id uuid;
    v_customer_id uuid;
    v_sale_id uuid;
    v_total numeric := 0;
    v_item record;
    v_product record;
    v_quantity integer;
    v_product_id uuid;
    v_account record;
    v_method record;
    v_file_exists boolean;
    v_reserved_transfer boolean := false;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Debes iniciar sesión para realizar un pedido.';
    END IF;

    IF p_payment_type IS NULL
       OR p_payment_type NOT IN ('contado', 'credito') THEN
        RAISE EXCEPTION 'Selecciona una modalidad de pago válida.';
    END IF;

    IF p_productos IS NULL
       OR jsonb_typeof(p_productos) <> 'array'
       OR jsonb_array_length(p_productos) = 0 THEN
        RAISE EXCEPTION 'El carrito está vacío.';
    END IF;

    IF jsonb_array_length(p_productos) > 100 THEN
        RAISE EXCEPTION 'El pedido supera el máximo de productos permitidos.';
    END IF;

    SELECT id
    INTO v_customer_id
    FROM public.customers
    WHERE user_id = v_user_id;

    IF v_customer_id IS NULL THEN
        RAISE EXCEPTION 'No se encontró tu registro de cliente.';
    END IF;

    v_reserved_transfer := p_payment_type='contado' AND p_payment_mode='transferencia'
        AND ap_transfer_private.reserve_intended(v_user_id);

    -- Validar contado
    IF p_payment_type = 'contado' THEN

        IF p_repayment_frequency IS NOT NULL THEN
            RAISE EXCEPTION 'El pago de contado no debe tener frecuencia de cuotas.';
        END IF;

        IF p_payment_mode IS NULL
           OR p_payment_mode NOT IN ('transferencia', 'contra_entrega') THEN
            RAISE EXCEPTION 'Selecciona transferencia o pago contra entrega.';
        END IF;

        IF p_payment_mode = 'transferencia' THEN

            IF p_payment_method_id IS NULL THEN
                RAISE EXCEPTION 'Selecciona el medio de pago.';
            END IF;

            IF NOT v_reserved_transfer AND (p_proof_path IS NULL
               OR btrim(p_proof_path) = ''
               OR position('..' in p_proof_path) > 0
               OR left(p_proof_path, length(v_user_id::text) + 1)
                    <> v_user_id::text || '/') THEN
                RAISE EXCEPTION 'Debes adjuntar un comprobante de pago válido.';
            END IF;

            SELECT *
            INTO v_method
            FROM public.payment_methods
            WHERE id = p_payment_method_id
              AND is_active = true;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'El medio de pago seleccionado no está disponible.';
            END IF;

            IF NOT v_reserved_transfer THEN
            SELECT EXISTS (
                SELECT 1
                FROM storage.objects
                WHERE bucket_id = 'comprobantes_compras'
                  AND name = p_proof_path
            )
            INTO v_file_exists;

            IF NOT v_file_exists THEN
                RAISE EXCEPTION 'No encontramos el comprobante cargado. Intenta subirlo nuevamente.';
            END IF;
            END IF;

        ELSE
            IF p_payment_method_id IS NOT NULL
               OR p_proof_path IS NOT NULL THEN
                RAISE EXCEPTION 'El pago contra entrega no requiere medio de pago anticipado ni comprobante.';
            END IF;
        END IF;
    END IF;

    -- Validar crédito
    IF p_payment_type = 'credito' THEN

        IF p_payment_method_id IS NOT NULL
           OR p_payment_mode IS NOT NULL
           OR p_proof_path IS NOT NULL THEN
            RAISE EXCEPTION 'El pedido a crédito no debe incluir datos de pago de contado.';
        END IF;

        IF p_repayment_frequency IS NULL
           OR p_repayment_frequency NOT IN ('weekly', 'biweekly') THEN
            RAISE EXCEPTION 'Selecciona frecuencia semanal o quincenal.';
        END IF;

        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_customer_id;

        IF NOT FOUND OR v_account.account_status <> 'active' THEN
            RAISE EXCEPTION 'Necesitas tener un crédito aprobado y activo para comprar a crédito.';
        END IF;
    END IF;

    -- Validar productos
    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_productos)
    LOOP
        IF jsonb_typeof(v_item.value) <> 'object'
           OR NOT (v_item.value ? 'product_id')
           OR NOT (v_item.value ? 'quantity') THEN
            RAISE EXCEPTION 'El formato de un producto no es válido.';
        END IF;

        IF v_item.value->>'product_id' IS NULL
           OR v_item.value->>'product_id' !~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
            RAISE EXCEPTION 'El identificador de un producto no es válido.';
        END IF;

        IF v_item.value->>'quantity' IS NULL
           OR v_item.value->>'quantity' !~ '^[0-9]+$' THEN
            RAISE EXCEPTION 'Una cantidad no es válida.';
        END IF;

        v_quantity := (v_item.value->>'quantity')::integer;

        IF v_quantity <= 0 OR v_quantity > 10000 THEN
            RAISE EXCEPTION 'Las cantidades deben estar entre 1 y 10000.';
        END IF;

        v_product_id := (v_item.value->>'product_id')::uuid;

        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(p_productos) AS x(value)
            WHERE (x.value->>'product_id')::uuid = v_product_id
            GROUP BY (x.value->>'product_id')::uuid
            HAVING COUNT(*) > 1
        ) THEN
            RAISE EXCEPTION 'Hay productos repetidos en el carrito.';
        END IF;
    END LOOP;

    -- Bloquear productos y comprobar inventario
    FOR v_item IN
        SELECT
            (value->>'product_id')::uuid AS product_id,
            (value->>'quantity')::integer AS quantity
        FROM jsonb_array_elements(p_productos)
        ORDER BY (value->>'product_id')::uuid
    LOOP
        SELECT id, name, sale_price, stock, active
        INTO v_product
        FROM public.products
        WHERE id = v_item.product_id
        FOR UPDATE;

        IF NOT FOUND OR v_product.active IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Uno de los productos ya no está disponible.';
        END IF;

        IF v_product.stock < v_item.quantity THEN
            RAISE EXCEPTION 'Existencias insuficientes para: %', v_product.name;
        END IF;

        IF v_product.sale_price IS NULL OR v_product.sale_price <= 0 THEN
            RAISE EXCEPTION 'El precio de un producto no es válido.';
        END IF;

        v_total := v_total + (v_product.sale_price * v_item.quantity);
    END LOOP;

    v_total := ap_referrals.checkout_net_price(v_user_id, v_total);

    -- Verificar cupo y bloquear cuenta de crédito
    IF p_payment_type = 'credito' THEN

        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_customer_id
        FOR UPDATE;

        IF NOT FOUND OR v_account.account_status <> 'active' THEN
            RAISE EXCEPTION 'La cuenta de crédito no está activa.';
        END IF;

        IF v_account.available_balance < v_total THEN
            RAISE EXCEPTION
                'Cupo insuficiente. Disponible: %, pedido: %.',
                v_account.available_balance,
                v_total;
        END IF;
    END IF;

    -- Crear pedido
    INSERT INTO public.sales (
        customer_id,
        sale_date,
        total,
        payment_type,
        payment_method_id,
        repayment_frequency,
        payment_mode,
        status,
        notes
    )
    VALUES (
        v_customer_id,
        now(),
        v_total,
        p_payment_type,
        p_payment_method_id,
        p_repayment_frequency,
        CASE
            WHEN p_payment_type = 'contado' THEN p_payment_mode
            ELSE NULL
        END,
        'pending',
        'Pedido creado por el cliente desde AP ACCESORIOS.'
    )
    RETURNING id INTO v_sale_id;

    -- Registrar comprobante de transferencia
    IF p_payment_type = 'contado'
       AND p_payment_mode = 'transferencia' AND NOT v_reserved_transfer THEN

        INSERT INTO public.sale_payment_proofs (
            sale_id,
            customer_id,
            payment_method_id,
            proof_path,
            status
        )
        VALUES (
            v_sale_id,
            v_customer_id,
            p_payment_method_id,
            p_proof_path,
            'pending'
        );
    END IF;

    -- Registrar productos y descontar inventario
    FOR v_item IN
        SELECT
            (value->>'product_id')::uuid AS product_id,
            (value->>'quantity')::integer AS quantity
        FROM jsonb_array_elements(p_productos)
        ORDER BY (value->>'product_id')::uuid
    LOOP
        SELECT id, name, sale_price
        INTO v_product
        FROM public.products
        WHERE id = v_item.product_id;

        INSERT INTO public.sale_items (
            sale_id,
            product_id,
            product_name,
            quantity,
            unit_price,
            subtotal
        )
        VALUES (
            v_sale_id,
            v_product.id,
            v_product.name,
            v_item.quantity,
            v_product.sale_price,
            v_product.sale_price * v_item.quantity
        );

        UPDATE public.products
        SET stock = stock - v_item.quantity
        WHERE id = v_product.id;
    END LOOP;

    RETURN v_sale_id;
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_actualizar_estado_pedido(p_sale_id uuid, p_estado text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_sale RECORD;
    v_account RECORD;
    v_credit_id uuid;
    v_credit RECORD;
    v_installment_count integer;
    v_installment_amount numeric;
    v_due_days integer;
    v_number integer;
    v_amount numeric;
BEGIN
    -- Verificar administrador
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'No tienes permisos para administrar pedidos.';
    END IF;

    -- Validar estado: el administrador NO puede marcar entregado
    IF p_estado IS NULL
       OR p_estado NOT IN (
            'pending',
            'confirmed',
            'preparing',
            'shipped',
            'cancelled'
       ) THEN
        RAISE EXCEPTION
            'Estado no válido. La entrega debe ser confirmada por el cliente.';
    END IF;

    -- Verificar identificador
    IF p_sale_id IS NULL THEN
        RAISE EXCEPTION 'Debes indicar un pedido válido.';
    END IF;

    -- Bloquear pedido
    SELECT *
    INTO v_sale
    FROM public.sales
    WHERE id = p_sale_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No se encontró el pedido.';
    END IF;

    IF v_sale.status = 'cancelled' THEN
        RAISE EXCEPTION 'Un pedido cancelado no se puede modificar.';
    END IF;

    IF v_sale.status IN ('shipped', 'delivered')
       AND p_estado = 'cancelled' THEN
        RAISE EXCEPTION 'No se puede cancelar un pedido enviado o entregado.';
    END IF;

    IF v_sale.status = p_estado THEN
        RETURN true;
    END IF;

    -- APROBACIÓN DEL PEDIDO
    IF p_estado = 'confirmed'
       AND v_sale.status = 'pending'
       AND v_sale.payment_type = 'credito' THEN

        IF v_sale.customer_id IS NULL THEN
            RAISE EXCEPTION 'El pedido no tiene un cliente asociado.';
        END IF;

        IF v_sale.repayment_frequency IS NULL
           OR v_sale.repayment_frequency NOT IN ('weekly', 'biweekly') THEN
            RAISE EXCEPTION 'El pedido no tiene una frecuencia de crédito válida.';
        END IF;

        IF v_sale.total IS NULL OR v_sale.total <= 0 THEN
            RAISE EXCEPTION 'El valor del pedido no es válido.';
        END IF;

        -- Bloquear cuenta de crédito
        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_sale.customer_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'El cliente no tiene una cuenta de crédito.';
        END IF;

        IF v_account.account_status IS DISTINCT FROM 'active' THEN
            RAISE EXCEPTION 'La cuenta de crédito del cliente no está activa.';
        END IF;

        IF v_account.available_balance IS NULL
           OR v_account.available_balance < v_sale.total THEN
            RAISE EXCEPTION
                'Cupo insuficiente. Disponible: %, pedido: %.',
                v_account.available_balance,
                v_sale.total;
        END IF;

        -- Evitar crédito duplicado
        IF EXISTS (
            SELECT 1
            FROM public.credits
            WHERE sale_id = p_sale_id
        ) THEN
            RAISE EXCEPTION 'Este pedido ya tiene un crédito registrado.';
        END IF;

        -- Definir número de cuotas
        IF v_sale.repayment_frequency = 'weekly' THEN
            v_installment_count := 4;
        ELSE
            v_installment_count := 2;
        END IF;

        -- Crear crédito sin intereses
        INSERT INTO public.credits (
            customer_id,
            sale_id,
            principal,
            interest_rate,
            interest_amount,
            total_amount,
            paid_amount,
            status,
            repayment_frequency,
            installment_count
        )
        VALUES (
            v_sale.customer_id,
            p_sale_id,
            v_sale.total,
            0,
            0,
            v_sale.total,
            0,
            'active',
            v_sale.repayment_frequency,
            v_installment_count
        )
        RETURNING id INTO v_credit_id;

        -- Crear cuotas
        v_installment_amount :=
            ROUND(v_sale.total / v_installment_count, 2);

        FOR v_number IN 1..v_installment_count LOOP

            IF v_sale.repayment_frequency = 'weekly' THEN
                v_due_days := v_number * 7;
            ELSE
                v_due_days := v_number * 15;
            END IF;

            -- Ajustar última cuota por redondeo
            IF v_number = v_installment_count THEN
                v_amount :=
                    v_sale.total -
                    (v_installment_amount * (v_installment_count - 1));
            ELSE
                v_amount := v_installment_amount;
            END IF;

            INSERT INTO public.installments (
                credit_id,
                installment_number,
                due_date,
                amount,
                paid_amount,
                status
            )
            VALUES (
                v_credit_id,
                v_number,
                CURRENT_DATE + v_due_days,
                v_amount,
                0,
                'pending'
            );
        END LOOP;

        -- Actualizar cupo utilizado
        UPDATE public.credit_accounts
        SET
            used_balance = used_balance + v_sale.total,
            updated_at = now()
        WHERE id = v_account.id;

        -- Registrar movimiento de compra
        INSERT INTO public.credit_movements (
            customer_id,
            credit_account_id,
            credit_id,
            sale_id,
            movement_type,
            amount,
            description,
            created_by
        )
        VALUES (
            v_sale.customer_id,
            v_account.id,
            v_credit_id,
            p_sale_id,
            'purchase',
            v_sale.total,
            'Crédito generado por aprobación del pedido.',
            auth.uid()
        );
    END IF;

    -- CANCELACIÓN
    IF p_estado = 'cancelled' THEN

        SELECT *
        INTO v_credit
        FROM public.credits
        WHERE sale_id = p_sale_id
        FOR UPDATE;

        IF FOUND THEN

            IF v_credit.total_amount IS NULL
               OR v_credit.total_amount <= 0 THEN
                RAISE EXCEPTION 'El valor del crédito no permite realizar la reversión.';
            END IF;

            -- Comprobar pagos directos
            IF EXISTS (
                SELECT 1
                FROM public.payments
                WHERE credit_id = v_credit.id
            ) THEN
                RAISE EXCEPTION
                    'No se puede cancelar: el crédito tiene pagos registrados.';
            END IF;

            -- Comprobar pagos distribuidos
            IF EXISTS (
                SELECT 1
                FROM public.payment_applications
                WHERE credit_id = v_credit.id
            ) THEN
                RAISE EXCEPTION
                    'No se puede cancelar: el crédito tiene aplicaciones de pago.';
            END IF;

            IF v_credit.paid_amount > 0 THEN
                RAISE EXCEPTION
                    'No se puede cancelar: el crédito tiene saldo pagado.';
            END IF;

            -- Bloquear cuenta
            SELECT *
            INTO v_account
            FROM public.credit_accounts
            WHERE customer_id = v_sale.customer_id
            FOR UPDATE;

            IF NOT FOUND THEN
                RAISE EXCEPTION
                    'No se encontró la cuenta de crédito para liberar el cupo.';
            END IF;

            IF v_account.used_balance < v_credit.total_amount THEN
                RAISE EXCEPTION
                    'El saldo utilizado no permite realizar la reversión.';
            END IF;

            -- Liberar cupo
            UPDATE public.credit_accounts
            SET
                used_balance = used_balance - v_credit.total_amount,
                updated_at = now()
            WHERE id = v_account.id;

            -- Cancelar cuotas
            UPDATE public.installments
            SET status = 'cancelled'
            WHERE credit_id = v_credit.id;

            -- Cancelar crédito conservando historial
            UPDATE public.credits
            SET status = 'cancelled'
            WHERE id = v_credit.id;

            -- Registrar reversión
            INSERT INTO public.credit_movements (
                customer_id,
                credit_account_id,
                credit_id,
                sale_id,
                movement_type,
                amount,
                description,
                created_by
            )
            VALUES (
                v_sale.customer_id,
                v_account.id,
                v_credit.id,
                p_sale_id,
                'reversal',
                v_credit.total_amount,
                'Reversión de crédito por cancelación de pedido sin pagos.',
                auth.uid()
            );
        END IF;

        -- Reservas de transferencia devuelven inventario por trigger al cancelar.
        IF NOT EXISTS(select 1 from ap_transfer_private.reservations r where r.sale_id=p_sale_id) THEN
        -- Devolver inventario
        UPDATE public.products AS p
        SET stock = p.stock + cantidades.cantidad
        FROM (
            SELECT
                product_id,
                SUM(quantity)::integer AS cantidad
            FROM public.sale_items
            WHERE sale_id = p_sale_id
              AND product_id IS NOT NULL
            GROUP BY product_id
        ) AS cantidades
        WHERE p.id = cantidades.product_id;
        END IF;
    END IF;

    -- Actualizar estado del pedido
    UPDATE public.sales
    SET status = p_estado
    WHERE id = p_sale_id;

    RETURN true;
END;
$function$;
commit;
