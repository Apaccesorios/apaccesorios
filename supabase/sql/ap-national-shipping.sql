-- National orders are gated until their shipping price workflow is configured.
begin;

create schema ap_shipping_private;
revoke all on schema ap_shipping_private from public, anon, authenticated;
create table ap_shipping_private.settings (
  singleton boolean primary key default true check (singleton),
  national_enabled boolean not null default false
);
insert into ap_shipping_private.settings(singleton) values (true);
alter table ap_shipping_private.settings enable row level security;
revoke all on ap_shipping_private.settings from public,anon,authenticated;

alter table public.sales
  add column shipping_city text,
  add column shipping_address text,
  add column shipping_barrio text,
  add column shipping_scope text check (shipping_scope in ('local','national'));
alter table public.sales add constraint ap_shipping_snapshot_required
  check ((shipping_scope is null and shipping_city is null and shipping_address is null and shipping_barrio is null)
         or (shipping_scope is not null and shipping_city is not null and shipping_address is not null and shipping_barrio is not null));

create table ap_shipping_private.guides (
  sale_id uuid primary key references public.sales(id),
  path text not null unique,
  object_id uuid not null unique references storage.objects(id),
  uploaded_at timestamptz not null default now()
);
alter table ap_shipping_private.guides enable row level security;
revoke all on ap_shipping_private.guides from public,anon,authenticated;

create function ap_shipping_private.scope_for_city(p_city text)
returns text language sql immutable set search_path='' as $$
  select case when nullif(btrim(p_city),'') is null then null
    when btrim(regexp_replace(lower(p_city),'[^a-z]+',' ','g')) in
      ('cartago','cartago valle','cartago valle del cauca','cartago colombia','cartago valle del cauca colombia')
      then 'local' else 'national' end
$$;

create function ap_shipping_private.verified(p_sale_id uuid,p_customer_id uuid,p_method uuid)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from public.sale_payment_proofs p
    where p.sale_id=$1 and p.customer_id=$2 and p.payment_method_id=$3
      and p.status='approved' and p.reviewed_by is not null and p.reviewed_at is not null
      and exists(select 1 from storage.objects o where o.bucket_id='comprobantes_compras' and o.name=p.proof_path)
  )
$$;

create function ap_shipping_private.enforce_shipping()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  city text;
  address_line text;
  barrio text;
  enabled boolean;
begin
  if tg_op='INSERT' then
    -- Administrative counter sales without a customer do not use checkout.
    if new.customer_id is null then
      new.shipping_city:=null; new.shipping_address:=null; new.shipping_barrio:=null; new.shipping_scope:=null;
      return new;
    end if;
    select nullif(btrim(c.city),''),nullif(btrim(c.address),''),nullif(btrim(c.barrio),'')
      into city,address_line,barrio from public.customers c where c.id=new.customer_id for share;
    if city is null or address_line is null or barrio is null then
      raise exception 'Completa la ciudad, dirección y barrio de entrega antes de hacer el pedido.' using errcode='22023';
    end if;
    if length(city)>120 or length(address_line)>300 or length(barrio)>120 then
      raise exception 'Los datos de entrega exceden el límite permitido.' using errcode='22023';
    end if;
    new.shipping_city:=city;
    new.shipping_address:=address_line;
    new.shipping_barrio:=barrio;
    new.shipping_scope:=ap_shipping_private.scope_for_city(city);
    if new.shipping_scope='national' then
      select s.national_enabled into enabled from ap_shipping_private.settings s where s.singleton for share;
      if enabled is distinct from true then
        raise exception 'El pago de envíos nacionales aún no está habilitado. No realices la transferencia.' using errcode='22023';
      end if;
      if new.status is distinct from 'pending' or new.payment_type is distinct from 'contado'
        or new.payment_mode is distinct from 'transferencia' or new.payment_method_id is null then
        raise exception 'Fuera de Cartago, el pago debe ser de contado por transferencia con comprobante.' using errcode='22023';
      end if;
    end if;
    return new;
  end if;

  if (new.shipping_city,new.shipping_address,new.shipping_barrio,new.shipping_scope)
       is distinct from (old.shipping_city,old.shipping_address,old.shipping_barrio,old.shipping_scope)
     or (old.shipping_scope is not null and new.customer_id is distinct from old.customer_id) then
    raise exception 'El destino registrado en el pedido no se puede modificar.' using errcode='22023';
  end if;
  if old.shipping_scope is distinct from 'national' then return new; end if;
  if (new.payment_type,new.payment_mode,new.payment_method_id)
      is distinct from (old.payment_type,old.payment_mode,old.payment_method_id) then
    raise exception 'La modalidad de pago del envío nacional no se puede modificar.' using errcode='22023';
  end if;
  if old.status is not distinct from new.status then return new; end if;
  if not (
    (old.status='pending' and new.status in ('confirmed','cancelled'))
    or (old.status='confirmed' and new.status in ('preparing','shipped','cancelled'))
    or (old.status='preparing' and new.status in ('shipped','cancelled'))
    or (old.status='shipped' and new.status='delivered')
  ) then
    raise exception 'La transición de estado no está permitida para este envío nacional.' using errcode='22023';
  end if;
  if new.status in ('confirmed','preparing','shipped','delivered')
     and not ap_shipping_private.verified(new.id,new.customer_id,new.payment_method_id) then
    raise exception 'Primero debes aprobar el comprobante de transferencia.' using errcode='22023';
  end if;
  if new.status in ('shipped','delivered') and not exists (
    select 1 from ap_shipping_private.guides g
    join storage.objects o on o.id=g.object_id and o.bucket_id='guias_envio' and o.name=g.path
    where g.sale_id=new.id
  ) then
    raise exception 'Adjunta la guía del envío antes de marcarlo como enviado.' using errcode='22023';
  end if;
  return new;
end
$$;
create trigger ap_shipping_sales_guard before insert or update on public.sales
for each row execute function ap_shipping_private.enforce_shipping();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('guias_envio','guias_envio',false,5242880,array['image/jpeg','image/png','image/webp']);

create function ap_shipping_private.path_matches(p_sale_id uuid,p_path text)
returns boolean language sql immutable set search_path='' as $$
  select $1 is not null and $2 is not null and $2 ~ (
    '^'||$1::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
  )
$$;

create function public.ap_shipping_upload_allowed(p_path text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare v_sale uuid;
begin
  if auth.uid() is null or not public.is_admin() or p_path is null
    or split_part(p_path,'/',1) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  v_sale:=split_part(p_path,'/',1)::uuid;
  return ap_shipping_private.path_matches(v_sale,p_path) and exists (
    select 1 from public.sales s where s.id=v_sale and s.shipping_scope='national'
      and s.status in ('confirmed','preparing','shipped')
      and ap_shipping_private.verified(s.id,s.customer_id,s.payment_method_id)
  );
end
$$;

create function public.ap_shipping_guide_read_allowed(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and (public.is_admin() or exists (
    select 1 from ap_shipping_private.guides g
    join public.sales s on s.id=g.sale_id
    join public.customers c on c.id=s.customer_id
    where g.path=$1 and c.user_id=auth.uid() and s.shipping_scope='national'
      and s.status in ('confirmed','preparing','shipped','delivered')
      and ap_shipping_private.verified(s.id,s.customer_id,s.payment_method_id)
  ))
$$;

create function public.ap_shipping_guide_delete_allowed(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and public.is_admin() and not exists (
    select 1 from ap_shipping_private.guides g where g.path=$1
  )
$$;

create policy ap_shipping_guide_upload on storage.objects for insert to authenticated
  with check (bucket_id='guias_envio' and public.ap_shipping_upload_allowed(name));
create policy ap_shipping_guide_read on storage.objects for select to authenticated
  using (bucket_id='guias_envio' and public.ap_shipping_guide_read_allowed(name));
create policy ap_shipping_guide_cleanup on storage.objects for delete to authenticated
  using (bucket_id='guias_envio' and public.ap_shipping_guide_delete_allowed(name));

create function public.ap_shipping_checkout_context()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'shipping_city',nullif(btrim(c.city),''),
    'shipping_scope',ap_shipping_private.scope_for_city(c.city),
    'national_enabled',coalesce((select s.national_enabled from ap_shipping_private.settings s where s.singleton),false)
  ) from public.customers c
  where auth.uid() is not null and c.user_id=auth.uid()
  order by c.created_at,c.id limit 1
$$;

create function public.admin_adjuntar_guia_envio(p_sale_id uuid,p_path text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  target public.sales%rowtype;
  v_object uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'No autorizado.' using errcode='42501';
  end if;
  if not ap_shipping_private.path_matches(p_sale_id,p_path) then
    raise exception 'La ruta de la guía no es válida para este pedido.' using errcode='22023';
  end if;
  select * into target from public.sales where id=p_sale_id for update;
  if not found or target.shipping_scope is distinct from 'national'
     or target.status not in ('confirmed','preparing','shipped')
     or not ap_shipping_private.verified(target.id,target.customer_id,target.payment_method_id) then
    raise exception 'Confirma el pedido nacional y aprueba el comprobante antes de adjuntar la guía.' using errcode='22023';
  end if;
  select o.id into v_object from storage.objects o where o.bucket_id='guias_envio' and o.name=p_path for key share;
  if not found then raise exception 'No encontramos la foto de la guía.' using errcode='22023'; end if;
  insert into ap_shipping_private.guides(sale_id,path,object_id) values(p_sale_id,p_path,v_object)
  on conflict(sale_id) do update set path=excluded.path,object_id=excluded.object_id,uploaded_at=now();
  return true;
end
$$;

create function public.obtener_guia_envio(p_sale_id uuid)
returns text language sql stable security definer set search_path='' as $$
  select g.path from ap_shipping_private.guides g
  join storage.objects o on o.id=g.object_id and o.bucket_id='guias_envio' and o.name=g.path
  where auth.uid() is not null and g.sale_id=$1 and public.ap_shipping_guide_read_allowed(g.path)
$$;

revoke execute on all functions in schema ap_shipping_private from public,anon,authenticated;
revoke all on function public.ap_shipping_upload_allowed(text), public.ap_shipping_guide_read_allowed(text),
  public.ap_shipping_guide_delete_allowed(text),public.ap_shipping_checkout_context(),
  public.admin_adjuntar_guia_envio(uuid,text),public.obtener_guia_envio(uuid) from public,anon,authenticated;
grant execute on function public.ap_shipping_upload_allowed(text), public.ap_shipping_guide_read_allowed(text),
  public.ap_shipping_guide_delete_allowed(text),public.ap_shipping_checkout_context(),
  public.admin_adjuntar_guia_envio(uuid,text),public.obtener_guia_envio(uuid) to authenticated;

commit;
