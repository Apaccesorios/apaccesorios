begin;
-- Add typed metadata only. The photo and proof workflows remain unchanged.
create table ap_guest_private.tracking_guides (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  carrier text not null check(carrier in ('servientrega','interrapidisimo','coordinadora','envia','tcc','472','deprisa')),
  guide_number text not null check(guide_number ~ '^[A-Z0-9][A-Z0-9-]{4,30}[A-Z0-9]$' and guide_number ~ '[0-9]'),
  updated_at timestamptz not null default now(),
  updated_by uuid not null
);
alter table ap_guest_private.tracking_guides enable row level security;
revoke all on table ap_guest_private.tracking_guides from public,anon,authenticated,ap_guest;

create function ap_guest_private.carrier_label(code text)
returns text language sql immutable set search_path='' as $$
  select case $1 when 'servientrega' then 'Servientrega'
    when 'interrapidisimo' then 'Inter Rapidísimo' when 'coordinadora' then 'Coordinadora'
    when 'envia' then 'Envía' when 'tcc' then 'TCC' when '472' then '4-72'
    when 'deprisa' then 'Deprisa' end
$$;
revoke all on function ap_guest_private.carrier_label(text) from public,anon,authenticated,ap_guest;

create function public.ap_admin_guest_tracking_guide(p_sale_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare value jsonb;
begin
  if auth.uid() is null or public.is_admin() is distinct from true
    then raise exception 'No autorizado.' using errcode='42501'; end if;
  select jsonb_build_object(
    'carrier',t.carrier,'guide_number',t.guide_number,
    'editable',s.status in ('confirmed','preparing','shipped')
      and ap_shipping_private.verified(s.id,s.customer_id,s.payment_method_id)
  ) into value
  from ap_guest_private.orders g
  join public.sales s on s.id=g.sale_id and s.shipping_scope='national'
  left join ap_guest_private.tracking_guides t on t.sale_id=s.id
  where g.sale_id=p_sale_id
    and (t.sale_id is not null or (s.status in ('confirmed','preparing','shipped')
      and ap_shipping_private.verified(s.id,s.customer_id,s.payment_method_id)));
  return value;
end $$;
revoke all on function public.ap_admin_guest_tracking_guide(uuid) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_admin_guest_tracking_guide(uuid) to authenticated;

create function public.ap_admin_save_guest_tracking_guide(
  p_sale_id uuid,p_carrier text,p_guide text,p_remove boolean
)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); target public.sales%rowtype; code text:=btrim(p_carrier);
  label_number text:=upper(btrim(p_guide));
begin
  if actor is null or public.is_admin() is distinct from true
    then raise exception 'No autorizado.' using errcode='42501'; end if;
  if p_remove is true then
    -- Revocation stays possible after shipping, delivery or cancellation.
    perform 1 from public.sales s join ap_guest_private.orders g on g.sale_id=s.id
      where s.id=p_sale_id and s.shipping_scope='national' for update of s;
    if not found then raise exception 'Pedido nacional de invitado no disponible.' using errcode='22023'; end if;
    delete from ap_guest_private.tracking_guides t where t.sale_id=p_sale_id;
    return true;
  end if;
  if ap_guest_private.carrier_label(code) is null or label_number is null
     or label_number !~ '^[A-Z0-9][A-Z0-9-]{4,30}[A-Z0-9]$' or label_number !~ '[0-9]'
    then raise exception 'Elige una transportadora válida y escribe el número de guía.' using errcode='22023'; end if;
  select s.* into target from public.sales s
  join ap_guest_private.orders g on g.sale_id=s.id
  where s.id=p_sale_id and s.shipping_scope='national' and s.status in ('confirmed','preparing','shipped')
  for update of s;
  if not found or ap_shipping_private.verified(target.id,target.customer_id,target.payment_method_id) is distinct from true
    then raise exception 'Solo para pedidos nacionales de invitados con pago verificado.' using errcode='22023'; end if;
  insert into ap_guest_private.tracking_guides(sale_id,carrier,guide_number,updated_by)
  values(target.id,code,label_number,actor)
  on conflict(sale_id) do update set carrier=excluded.carrier,guide_number=excluded.guide_number,
    updated_at=now(),updated_by=excluded.updated_by;
  return true;
end $$;
revoke all on function public.ap_admin_save_guest_tracking_guide(uuid,text,text,boolean) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_admin_save_guest_tracking_guide(uuid,text,text,boolean) to authenticated;

-- Keep existing bearer verification/ACL. Add exactly two typed strings, only
-- after dispatch; never return links, audit columns, paths or payment fields.
create or replace function public.ap_guest_tracking_status(p_secret text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare snapshot jsonb;
begin
  if p_secret is null or octet_length(p_secret)<>64 or p_secret !~ '^[a-f0-9]{64}$' then return null; end if;
  select jsonb_build_object(
    'reference',left(s.id::text,8),
    'status',case when s.status in ('pending','confirmed','preparing','shipped','delivered','cancelled') then s.status else 'pending' end,
    'expires_at',l.expires_at
  ) || case when t.sale_id is not null and ap_shipping_private.verified(s.id,s.customer_id,s.payment_method_id)
    then jsonb_build_object('carrier',ap_guest_private.carrier_label(t.carrier),'guide_number',t.guide_number)
    else '{}'::jsonb end
  into snapshot
  from ap_guest_private.tracking_links l
  join ap_guest_private.orders g on g.sale_id=l.sale_id
  join public.sales s on s.id=l.sale_id
  left join ap_guest_private.tracking_guides t on t.sale_id=s.id
    and s.shipping_scope='national' and s.status in ('shipped','delivered')
  where l.secret_hash=extensions.digest(p_secret,'sha256') and l.expires_at>now();
  return snapshot;
end;
$$;
revoke all on function public.ap_guest_tracking_status(text) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_tracking_status(text) to anon;
commit;
