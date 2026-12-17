-- A buyer may privately report damage/incomplete delivery while confirming receipt.
-- Apply after ap-national-receipt.sql.
begin;

create table ap_receipt_private.issues (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  observacion text not null check (char_length(observacion) between 1 and 1000),
  phone text not null check (phone ~ '^\+?[0-9]{7,15}$'),
  created_at timestamptz not null default now()
);
alter table ap_receipt_private.issues enable row level security;
revoke all on table ap_receipt_private.issues from public, anon, authenticated;

create function ap_receipt_private.issue_push()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  -- Only the configured AP owner, never the buyer or all admins.
  insert into ap_push_private.jobs(device_id,event_key,audience,message)
  select d.id,'shipping-issue:'||new.sale_id,'admin','Hay una novedad de entrega por revisar en Pedidos.'
  from ap_push_private.settings cfg
  join public.ap_push_devices d on d.user_id=cfg.owner_recipient
  join public.profiles p on p.id=d.user_id and p.role='admin'
  where cfg.singleton and cfg.owner_enabled
  on conflict (device_id,event_key) do nothing;
  return new;
exception when others then
  -- Push is optional. A queue fault must never block the receipt.
  return new;
end $$;
revoke all on function ap_receipt_private.issue_push() from public, anon, authenticated;

create trigger ap_receipt_issue_push after insert on ap_receipt_private.issues
for each row execute function ap_receipt_private.issue_push();

create function public.ap_confirmar_entrega_con_novedad(
  p_sale_id uuid,p_paths text[],p_observacion text,p_phone text
)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid:=auth.uid();
  v_status text;
  v_observacion text:=regexp_replace(p_observacion,'^[[:space:]]+|[[:space:]]+$','','g');
  v_raw_phone text:=btrim(p_phone);
  v_digits text;
  v_phone text;
begin
  if v_uid is null or (select public.is_admin()) is true then return false; end if;
  if v_observacion is null or char_length(v_observacion) not between 1 and 1000 then
    raise exception 'Escribe una observación de máximo 1.000 caracteres.' using errcode='22023';
  end if;
  if v_raw_phone is null or char_length(v_raw_phone)>35 or v_raw_phone !~ '^\+?[0-9 ()-]+$' then
    raise exception 'Escribe un teléfono válido para que podamos contactarte.' using errcode='22023';
  end if;
  v_digits:=regexp_replace(v_raw_phone,'[^0-9]','','g');
  if char_length(v_digits) not between 7 and 15 then
    raise exception 'Escribe un teléfono válido para que podamos contactarte.' using errcode='22023';
  end if;
  v_phone:=(case when left(v_raw_phone,1)='+' then '+' else '' end)||v_digits;
  select s.status into v_status
  from public.sales s join public.customers c on c.id=s.customer_id
  where s.id=p_sale_id and c.user_id=v_uid and s.shipping_scope='national'
  for update of s;
  if not found then return false; end if;

  if v_status='delivered' then
    -- Identical retries (e.g. connection dropped after commit) return success.
    if not exists(select 1 from ap_receipt_private.issues n where n.sale_id=p_sale_id
      and n.observacion=v_observacion and n.phone=v_phone) then return false; end if;
    return public.ap_confirmar_entrega_con_fotos(p_sale_id,p_paths);
  end if;
  if v_status<>'shipped' then return false; end if;

  if public.ap_confirmar_entrega_con_fotos(p_sale_id,p_paths) is not true then return false; end if;
  insert into ap_receipt_private.issues(sale_id,observacion,phone) values(p_sale_id,v_observacion,v_phone);
  return true;
end $$;

create function public.ap_novedad_entrega_envio(p_sale_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('observacion',n.observacion,'phone',n.phone,'created_at',n.created_at)
  from ap_receipt_private.issues n
  join public.sales s on s.id=n.sale_id
  join public.customers c on c.id=s.customer_id
  where n.sale_id=p_sale_id and s.shipping_scope='national' and s.status='delivered'
    and (select auth.uid()) is not null and (c.user_id=(select auth.uid()) or (select public.is_admin()) is true)
$$;

revoke all on function public.ap_confirmar_entrega_con_novedad(uuid,text[],text,text),
 public.ap_novedad_entrega_envio(uuid) from public,anon,authenticated;
grant execute on function public.ap_confirmar_entrega_con_novedad(uuid,text[],text,text),
 public.ap_novedad_entrega_envio(uuid) to authenticated;

commit;
