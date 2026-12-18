-- Keep the existing shipping authentication and role grants unchanged.
-- The operational guest customer row and validations are in the same transaction.
DO $guard$
begin
  if regexp_replace(pg_get_functiondef('public.ap_guest_order_create(uuid,jsonb,jsonb,text,text,numeric,uuid)'::regprocedure),'[[:space:]]+$','') <> $prior$CREATE OR REPLACE FUNCTION public.ap_guest_order_create(p_request_id uuid, p_products jsonb, p_delivery jsonb, p_recipient_name text, p_payment_mode text, p_expected_total numeric, p_payment_method_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=ap_guest_private.actor(); prior ap_guest_private.orders%rowtype;
  req_hash text; name text; sale uuid; gross numeric; method uuid; quote jsonb; scope text;
begin
  if p_request_id is null or p_expected_total is null or p_expected_total<=0
    or p_expected_total::text in ('NaN','Infinity','-Infinity') or p_payment_mode is null
    or p_payment_mode not in ('contra_entrega','transferencia') then
    raise exception 'Completa el pedido y selecciona transferencia o pago contra entrega.' using errcode='22023';
  end if;
  name:=nullif(btrim(regexp_replace(normalize(p_recipient_name),'[[:space:]]+',' ','g')),'');
  if name is null or char_length(name) not between 2 and 100 then
    raise exception 'Escribe el nombre de la persona que recibe.' using errcode='22023';
  end if;
  -- Back-end fold: one concurrent action per private guest identity, no IP/phone
  -- trust here; CAPTCHA and platform/proxy rate limits are separate controls.
  perform pg_advisory_xact_lock(hashtextextended('ap_guest_checkout:'||actor::text,0));
  req_hash:=md5(jsonb_build_array(p_products,p_delivery,name,p_payment_mode,p_expected_total,p_payment_method_id)::text);
  select * into prior from ap_guest_private.orders where user_id=actor and request_id=p_request_id;
  if found then
    if prior.fingerprint<>req_hash then raise exception 'Los datos del pedido cambiaron.' using errcode='22023'; end if;
    return ap_guest_private.response(actor,prior.sale_id);
  end if;
  if exists(select 1 from public.profiles p where p.id=actor) then
    raise exception 'No se pudo separar la sesión de invitado de una cuenta registrada.' using errcode='42501';
  end if;

  if (select count(*) from ap_guest_private.orders g
      where g.user_id=actor and g.created_at>clock_timestamp()-interval '24 hours')>=3 then
    raise exception 'Hay varios pedidos recientes en esta sesión. Revisa tus pedidos antes de continuar.' using errcode='22023';
  end if;
  -- Cap outstanding COD, where no external proof prevents bogus holds.
  if p_payment_mode='contra_entrega' and exists(
    select 1 from ap_guest_private.orders g join public.sales s on s.id=g.sale_id
    where g.user_id=actor and s.payment_mode='contra_entrega' and s.status in ('pending','confirmed','preparing','shipped')
  ) then raise exception 'Ya tienes un domicilio contra entrega en curso.' using errcode='22023'; end if;
  scope:=public.ap_shipping_destination_context(p_delivery->>'city')->>'shipping_scope';
  if p_payment_mode='contra_entrega' and scope is distinct from 'local' then
    raise exception 'El pago contra entrega solo está disponible en Cartago.' using errcode='22023';
  end if;

  -- Operational FK only: no password, email, account profile, or cédula.
  -- Contact and address are in the existing order-specific shipping snapshot.
  insert into public.customers(user_id,full_name) values(actor,'Compra de invitado')
  on conflict(user_id) do nothing;

  if p_payment_mode='transferencia' then
    method:=p_payment_method_id;
    if method is null then
      select m.id into method from public.payment_methods m
      where m.is_active is true and nullif(trim(m.account_number),'') is not null
      order by m.sort_order,m.name,m.id limit 1 for share;
    end if;
    if method is null then raise exception 'No hay un medio activo. No transfieras.' using errcode='22023'; end if;
    quote:=public.ap_transfer_reserve(p_request_id,p_products,'named',p_delivery,method,p_expected_total,name);
    sale:=(quote->>'sale_id')::uuid;
  else
    if p_payment_method_id is not null then
      raise exception 'El pago contra entrega no requiere cuenta bancaria.' using errcode='22023';
    end if;
    sale:=public.confirmar_pedido_cliente_v5(p_products,'contado','named',p_delivery,true,
      name,null,null,'contra_entrega',null);
    select s.total into gross from public.sales s where s.id=sale;
    if gross is distinct from p_expected_total then
      raise exception 'Cambió el total. Revisa nuevamente el carrito.' using errcode='22023';
    end if;
  end if;
  if sale is null then raise exception 'No recibimos la confirmación del pedido.' using errcode='22023'; end if;
  insert into ap_guest_private.orders(user_id,request_id,fingerprint,sale_id) values(actor,p_request_id,req_hash,sale);
  return ap_guest_private.response(actor,sale);
end $function$$prior$ then
    raise exception 'Guest checkout changed; review exact definition before applying this patch.';
  end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.ap_guest_order_create(p_request_id uuid, p_products jsonb, p_delivery jsonb, p_recipient_name text, p_payment_mode text, p_expected_total numeric, p_payment_method_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=ap_guest_private.actor(); prior ap_guest_private.orders%rowtype;
  req_hash text; name text; sale uuid; gross numeric; method uuid; quote jsonb; scope text;
begin
  if p_request_id is null or p_expected_total is null or p_expected_total<=0
    or p_expected_total::text in ('NaN','Infinity','-Infinity') or p_payment_mode is null
    or p_payment_mode not in ('contra_entrega','transferencia') then
    raise exception 'Completa el pedido y selecciona transferencia o pago contra entrega.' using errcode='22023';
  end if;
  name:=nullif(btrim(regexp_replace(normalize(p_recipient_name),'[[:space:]]+',' ','g')),'');
  if name is null or char_length(name) not between 2 and 100 then
    raise exception 'Escribe el nombre de la persona que recibe.' using errcode='22023';
  end if;
  -- Back-end fold: one concurrent action per private guest identity, no IP/phone
  -- trust here; CAPTCHA and platform/proxy rate limits are separate controls.
  perform pg_advisory_xact_lock(hashtextextended('ap_guest_checkout:'||actor::text,0));
  req_hash:=md5(jsonb_build_array(p_products,p_delivery,name,p_payment_mode,p_expected_total,p_payment_method_id)::text);
  select * into prior from ap_guest_private.orders where user_id=actor and request_id=p_request_id;
  if found then
    if prior.fingerprint<>req_hash then raise exception 'Los datos del pedido cambiaron.' using errcode='22023'; end if;
    return ap_guest_private.response(actor,prior.sale_id);
  end if;
  if exists(select 1 from public.profiles p where p.id=actor) then
    raise exception 'No se pudo separar la sesión de invitado de una cuenta registrada.' using errcode='42501';
  end if;

  if (select count(*) from ap_guest_private.orders g
      where g.user_id=actor and g.created_at>clock_timestamp()-interval '24 hours')>=3 then
    raise exception 'Hay varios pedidos recientes en esta sesión. Revisa tus pedidos antes de continuar.' using errcode='22023';
  end if;
  -- Cap outstanding COD, where no external proof prevents bogus holds.
  if p_payment_mode='contra_entrega' and exists(
    select 1 from ap_guest_private.orders g join public.sales s on s.id=g.sale_id
    where g.user_id=actor and s.payment_mode='contra_entrega' and s.status in ('pending','confirmed','preparing','shipped')
  ) then raise exception 'Ya tienes un domicilio contra entrega en curso.' using errcode='22023'; end if;
  -- Operational FK only: no password, email, account profile, or cédula.
  -- Contact and address are in the existing order-specific shipping snapshot.
  insert into public.customers(user_id,full_name) values(actor,'Compra de invitado')
  on conflict(user_id) do nothing;

  scope:=public.ap_shipping_destination_context(p_delivery->>'city')->>'shipping_scope';
  if p_payment_mode='contra_entrega' and scope is distinct from 'local' then
    raise exception 'El pago contra entrega solo está disponible en Cartago.' using errcode='22023';
  end if;

  if p_payment_mode='transferencia' then
    method:=p_payment_method_id;
    if method is null then
      select m.id into method from public.payment_methods m
      where m.is_active is true and nullif(trim(m.account_number),'') is not null
      order by m.sort_order,m.name,m.id limit 1 for share;
    end if;
    if method is null then raise exception 'No hay un medio activo. No transfieras.' using errcode='22023'; end if;
    quote:=public.ap_transfer_reserve(p_request_id,p_products,'named',p_delivery,method,p_expected_total,name);
    sale:=(quote->>'sale_id')::uuid;
  else
    if p_payment_method_id is not null then
      raise exception 'El pago contra entrega no requiere cuenta bancaria.' using errcode='22023';
    end if;
    sale:=public.confirmar_pedido_cliente_v5(p_products,'contado','named',p_delivery,true,
      name,null,null,'contra_entrega',null);
    select s.total into gross from public.sales s where s.id=sale;
    if gross is distinct from p_expected_total then
      raise exception 'Cambió el total. Revisa nuevamente el carrito.' using errcode='22023';
    end if;
  end if;
  if sale is null then raise exception 'No recibimos la confirmación del pedido.' using errcode='22023'; end if;
  insert into ap_guest_private.orders(user_id,request_id,fingerprint,sale_id) values(actor,p_request_id,req_hash,sale);
  return ap_guest_private.response(actor,sale);
end $function$;

