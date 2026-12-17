-- Per-order destination captured from the customer's explicit confirmation.
-- Legacy checkout remains compatible, and profile/shipping history is not edited.
begin;
create table ap_shipping_private.delivery_checkout_stage (
  xact_id xid8 not null,
  user_id uuid not null,
  city text not null,
  address text not null,
  barrio text not null,
  consumed_sale_id uuid,
  primary key (xact_id,user_id)
);
alter table ap_shipping_private.delivery_checkout_stage enable row level security;
revoke all on ap_shipping_private.delivery_checkout_stage from public,anon,authenticated;

create table ap_shipping_private.delivery_checkout_details (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  delivery_phone text not null check(length(delivery_phone) between 7 and 30),
  delivery_reference text check(length(delivery_reference) between 1 and 300),
  delivery_instructions text check(length(delivery_instructions) between 1 and 300)
);
alter table ap_shipping_private.delivery_checkout_details enable row level security;
revoke all on ap_shipping_private.delivery_checkout_details from public,anon,authenticated;

create function ap_shipping_private.delivery_input_text(p_value text)
returns text language sql immutable set search_path='' as $$
  select nullif(btrim(regexp_replace(normalize(p_value), '[[:space:]]+', ' ', 'g')), '')
$$;

CREATE OR REPLACE FUNCTION ap_shipping_private.enforce_shipping()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- Only v5 can write this transaction-local row. Match JWT user, actual
    -- customer FK, and transaction id; an arbitrary custom setting cannot
    -- influence checkout, even in a transaction that calls legacy v3/v4.
    update ap_shipping_private.delivery_checkout_stage s
    set consumed_sale_id=new.id
    where s.xact_id=pg_current_xact_id() and s.user_id=auth.uid()
      and s.consumed_sale_id is null
      and exists (select 1 from public.customers c where c.id=new.customer_id and c.user_id=s.user_id)
    returning s.city,s.address,s.barrio into city,address_line,barrio;
    if not found then
      select nullif(btrim(c.city),''),nullif(btrim(c.address),''),nullif(btrim(c.barrio),'')
        into city,address_line,barrio from public.customers c where c.id=new.customer_id for share;
    end if;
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
$function$;

create function public.ap_shipping_destination_context(p_city text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  city text:=ap_shipping_private.delivery_input_text(p_city);
  enabled boolean;
begin
  if auth.uid() is null or not exists(select 1 from public.customers c where c.user_id=auth.uid()) then
    raise exception 'Debes iniciar sesión como cliente.' using errcode='42501';
  end if;
  if city is null or length(city)>120 or city !~ '[[:alpha:]]' or city ~ '[[:cntrl:]<>]' then
    raise exception 'Indica una ciudad válida para este pedido.' using errcode='22023';
  end if;
  select s.national_enabled into enabled from ap_shipping_private.settings s where s.singleton;
  return jsonb_build_object('shipping_city',city,'shipping_scope',ap_shipping_private.scope_for_city(city),
    'national_enabled',coalesce(enabled,false));
end
$$;

create function public.confirmar_pedido_cliente_v5(
  p_productos jsonb, p_payment_type text, p_recipient_mode text,
  p_delivery jsonb, p_confirm_delivery boolean,
  p_recipient_name text default null,
  p_payment_method_id uuid default null,
  p_repayment_frequency text default null,
  p_payment_mode text default null, p_proof_path text default null
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid();
  checkout_xact xid8;
  pedido uuid;
  consumed uuid;
  context jsonb;
  city text;
  address_line text;
  neighborhood text;
  phone text;
  landmark text;
  instructions text;
begin
  if uid is null then raise exception 'Debes iniciar sesión para realizar un pedido.' using errcode='42501'; end if;
  if p_confirm_delivery is distinct from true then
    raise exception 'Revisa y confirma los datos de entrega de este pedido.' using errcode='22023';
  end if;
  if p_delivery is null or jsonb_typeof(p_delivery) is distinct from 'object' then
    raise exception 'Completa la ciudad, la dirección, el barrio y el teléfono de la entrega.' using errcode='22023';
  end if;
  if not (p_delivery ?& array['city','address','barrio','phone'])
     or exists (
       select 1 from jsonb_each(p_delivery) e
       where e.key not in ('city','address','barrio','phone','reference','instructions')
         or (jsonb_typeof(e.value) is distinct from 'string'
             and not (e.key in ('reference','instructions') and jsonb_typeof(e.value)='null'))
     ) then
    raise exception 'Completa la ciudad, la dirección, el barrio y el teléfono de la entrega.' using errcode='22023';
  end if;
  city:=ap_shipping_private.delivery_input_text(p_delivery->>'city');
  address_line:=ap_shipping_private.delivery_input_text(p_delivery->>'address');
  neighborhood:=ap_shipping_private.delivery_input_text(p_delivery->>'barrio');
  phone:=ap_shipping_private.delivery_input_text(p_delivery->>'phone');
  landmark:=ap_shipping_private.delivery_input_text(p_delivery->>'reference');
  instructions:=ap_shipping_private.delivery_input_text(p_delivery->>'instructions');
  context:=public.ap_shipping_destination_context(city);
  if address_line is null or neighborhood is null
     or length(address_line)>300 or length(neighborhood)>120
     or address_line ~ '[[:cntrl:]<>]' or neighborhood ~ '[[:cntrl:]<>]' then
    raise exception 'Indica una dirección y un barrio válidos para este pedido.' using errcode='22023';
  end if;
  if phone is null or length(phone)>30 or phone !~ '^\+?[0-9() .-]+$'
     or length(regexp_replace(phone,'[^0-9]','','g')) not between 7 and 15 then
    raise exception 'Escribe un teléfono de entrega válido.' using errcode='22023';
  end if;
  if length(landmark)>300 or length(instructions)>300
     or landmark ~ '[[:cntrl:]<>]' or instructions ~ '[[:cntrl:]<>]' then
    raise exception 'Revisa las referencias y las instrucciones (máximo 300 caracteres cada una).' using errcode='22023';
  end if;
  if context->>'shipping_scope'='national' then
    if context->'national_enabled' is distinct from 'true'::jsonb then
      raise exception 'El pago de envíos nacionales aún no está habilitado. No realices la transferencia.' using errcode='22023';
    end if;
    if p_payment_type is distinct from 'contado' or p_payment_mode is distinct from 'transferencia' then
      raise exception 'Fuera de Cartago, el pago debe ser de contado por transferencia con comprobante.' using errcode='22023';
    end if;
  end if;

  checkout_xact:=pg_current_xact_id();
  insert into ap_shipping_private.delivery_checkout_stage(xact_id,user_id,city,address,barrio)
  values(checkout_xact,uid,city,address_line,neighborhood);
  pedido:=public.confirmar_pedido_cliente_v4(p_productos,p_payment_type,p_recipient_mode,p_recipient_name,
    p_payment_method_id,p_repayment_frequency,p_payment_mode,p_proof_path);
  delete from ap_shipping_private.delivery_checkout_stage s
  where s.xact_id=checkout_xact and s.user_id=uid
  returning s.consumed_sale_id into consumed;
  if consumed is null or consumed is distinct from pedido then
    raise exception 'No pudimos confirmar el destino de este pedido.' using errcode='22023';
  end if;
  insert into ap_shipping_private.delivery_checkout_details(sale_id,delivery_phone,delivery_reference,delivery_instructions)
  values(pedido,phone,landmark,instructions);
  return pedido;
end
$$;

create function public.ap_order_delivery_details(p_sale_ids uuid[])
returns table(sale_id uuid,shipping_city text,shipping_address text,shipping_barrio text,
  delivery_phone text,delivery_reference text,delivery_instructions text)
language sql stable security definer set search_path='' as $$
  select s.id,s.shipping_city,s.shipping_address,s.shipping_barrio,
    d.delivery_phone,d.delivery_reference,d.delivery_instructions
  from ap_shipping_private.delivery_checkout_details d
  join public.sales s on s.id=d.sale_id
  where auth.uid() is not null
    and coalesce(cardinality($1),0) between 1 and 100
    and d.sale_id=any($1)
    and ((select public.is_admin()) or exists (
      select 1 from public.customers c where c.id=s.customer_id and c.user_id=(select auth.uid())
    ))
$$;

revoke all on function ap_shipping_private.delivery_input_text(text) from public,anon,authenticated;
revoke all on function public.ap_shipping_destination_context(text),
  public.confirmar_pedido_cliente_v5(jsonb,text,text,jsonb,boolean,text,uuid,text,text,text),
  public.ap_order_delivery_details(uuid[]) from public,anon,authenticated;
grant execute on function public.ap_shipping_destination_context(text),
  public.confirmar_pedido_cliente_v5(jsonb,text,text,jsonb,boolean,text,uuid,text,text,text),
  public.ap_order_delivery_details(uuid[]) to authenticated;
commit;
