begin;
create schema if not exists ap_registered_cod_private;
revoke all on schema ap_registered_cod_private from public,anon,authenticated;
create table if not exists ap_registered_cod_private.requests(
 user_id uuid not null, request_id uuid not null,
 payload_hash bytea check(octet_length(payload_hash)=32),
 abandoned boolean not null default false, sale_id uuid,
 created_at timestamptz not null default now(), primary key(user_id,request_id),
 check ((abandoned and payload_hash is null and sale_id is null) or (not abandoned and payload_hash is not null))
);
alter table ap_registered_cod_private.requests enable row level security;
revoke all on ap_registered_cod_private.requests from public,anon,authenticated;
create or replace function public.ap_registered_cod_create(p_request_id uuid,p_productos jsonb,p_recipient_mode text,p_delivery jsonb,p_confirm_delivery boolean,p_expected_merchandise numeric,p_expected_total numeric,p_use_coupon boolean,p_recipient_name text default null) returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); cart jsonb; delivery jsonb; recipient text; fingerprint bytea;
 existing_hash bytea; existing_sale uuid; was_abandoned boolean; pedido uuid;
 gross numeric:=0; actual_total numeric; actual_gross numeric; item record; product record;
begin
 if actor is null or auth.jwt()->>'is_anonymous'='true' then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 if p_request_id is null or p_use_coupon is null or p_confirm_delivery is distinct from true or p_recipient_mode is null or p_recipient_mode not in ('anyone','named') then raise exception 'Revisa los datos del pedido.' using errcode='22023'; end if;
 if p_expected_merchandise is null or p_expected_total is null or p_expected_merchandise::text in ('NaN','Infinity','-Infinity') or p_expected_total::text in ('NaN','Infinity','-Infinity') or p_expected_merchandise<=0 or p_expected_total<=0 or p_expected_merchandise>1000000000000000 or p_expected_total>1000000000000000 then
 raise exception 'AP_COD_PRICE_CHANGED: Revisa el total del carrito.' using errcode='22023'; end if;
 if p_productos is null or jsonb_typeof(p_productos) is distinct from 'array' or octet_length(p_productos::text)>65536 then raise exception 'Revisa los productos del pedido.' using errcode='22023'; end if;
 if jsonb_array_length(p_productos) not between 1 and 100 or exists (select 1 from jsonb_array_elements(p_productos) as e(v) where jsonb_typeof(e.v) is distinct from 'object' or coalesce(e.v->>'product_id','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' or coalesce(e.v->>'quantity','') !~ '^[0-9]{1,5}$') then raise exception 'Revisa los productos del pedido.' using errcode='22023'; end if;
 if exists (select 1 from jsonb_array_elements(p_productos) e(v) where (e.v->>'quantity')::integer not between 1 and 10000) or exists (select 1 from jsonb_array_elements(p_productos) e(v) group by (e.v->>'product_id')::uuid having count(*)>1) then raise exception 'Revisa las cantidades del pedido.' using errcode='22023'; end if;
 select jsonb_agg(jsonb_build_object('product_id',(v->>'product_id')::uuid,'quantity',(v->>'quantity')::int) order by (v->>'product_id')::uuid) into cart from jsonb_array_elements(p_productos) e(v);
 if p_delivery is null or jsonb_typeof(p_delivery) is distinct from 'object' or octet_length(p_delivery::text)>8192 or length(p_recipient_name)>1000 then raise exception 'Revisa los datos de entrega.' using errcode='22023'; end if;
 if not(p_delivery ?& array['city','address','barrio','phone']) or exists (select 1 from jsonb_each(p_delivery) e where e.key not in ('city','address','barrio','phone','reference','instructions') or (jsonb_typeof(e.value) is distinct from 'string' and not(e.key in ('reference','instructions') and jsonb_typeof(e.value)='null'))) then raise exception 'Revisa los datos de entrega.' using errcode='22023'; end if;
 delivery:=jsonb_build_object('city',ap_shipping_private.delivery_input_text(p_delivery->>'city'),'address',ap_shipping_private.delivery_input_text(p_delivery->>'address'),'barrio',ap_shipping_private.delivery_input_text(p_delivery->>'barrio'),'phone',ap_shipping_private.delivery_input_text(p_delivery->>'phone'),'reference',ap_shipping_private.delivery_input_text(p_delivery->>'reference'),'instructions',ap_shipping_private.delivery_input_text(p_delivery->>'instructions'));
 recipient:=case when p_recipient_mode='named' then ap_shipping_private.delivery_input_text(p_recipient_name) else null end;
 fingerprint:=sha256(convert_to(jsonb_build_object('version',1,'user_id',actor,'request_id',p_request_id,'cart',cart,'recipient_mode',p_recipient_mode,'recipient_name',recipient,'delivery',delivery,'gross',trim_scale(p_expected_merchandise),'total',trim_scale(p_expected_total),'coupon',p_use_coupon)::text,'UTF8'));
 insert into ap_registered_cod_private.requests(user_id,request_id,payload_hash) values(actor,p_request_id,fingerprint) on conflict(user_id,request_id) do nothing;
 select r.payload_hash,r.sale_id,r.abandoned into existing_hash,existing_sale,was_abandoned from ap_registered_cod_private.requests r where r.user_id=actor and r.request_id=p_request_id for update;
 if was_abandoned then raise exception 'AP_COD_REQUEST_ABANDONED: Se abandonó este intento. Crea un nuevo pedido.' using errcode='22023'; end if;
 if existing_hash is distinct from fingerprint then raise exception 'AP_COD_REQUEST_CONFLICT: El código de este intento corresponde a otros datos.' using errcode='22023'; end if;
 if existing_sale is not null then return existing_sale; end if;
 for item in select (v->>'product_id')::uuid as id,(v->>'quantity')::int as qty from jsonb_array_elements(cart) e(v) order by (v->>'product_id')::uuid loop
  select p.sale_price,p.stock,p.active into product from public.products p where p.id=item.id for update;
  if not found or product.active is distinct from true or product.sale_price is null or product.sale_price<=0 or product.stock is null or product.stock<item.qty then raise exception 'Revisa la disponibilidad de los productos del carrito.' using errcode='22023'; end if;
  gross:=gross+product.sale_price*item.qty;
 end loop;
 if gross is distinct from p_expected_merchandise or (case when p_use_coupon then gross-round(gross/10,2) else gross end) is distinct from p_expected_total then raise exception 'AP_COD_PRICE_CHANGED: Cambió el total de tu carrito. Vuelve a revisarlo y confirma.' using errcode='22023'; end if;
 if p_use_coupon then pedido:=public.confirmar_pedido_cliente_v6(cart,'contado',p_recipient_mode,p_delivery,true,p_expected_merchandise,recipient,null,null,'contra_entrega',null);
 else pedido:=public.confirmar_pedido_cliente_v5(cart,'contado',p_recipient_mode,p_delivery,true,recipient,null,null,'contra_entrega',null); end if;
 select s.total into actual_total from public.sales s join public.customers c on c.id=s.customer_id and c.user_id=actor where s.id=pedido and s.payment_type='contado' and s.payment_mode='contra_entrega';
 select sum(si.subtotal) into actual_gross from public.sale_items si where si.sale_id=pedido;
 if actual_total is distinct from p_expected_total or actual_gross is distinct from p_expected_merchandise then raise exception 'AP_COD_PRICE_CHANGED: No se registró ningún pedido. Vuelve a revisar el total.' using errcode='22023'; end if;
 update ap_registered_cod_private.requests r set sale_id=pedido where r.user_id=actor and r.request_id=p_request_id;
 return pedido;
end $$;
create or replace function public.ap_registered_cod_status(p_request_id uuid) returns uuid language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); pedido uuid;
begin
 if actor is null or auth.jwt()->>'is_anonymous'='true' then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 select r.sale_id into pedido from ap_registered_cod_private.requests r where r.user_id=actor and r.request_id=p_request_id;
 return pedido;
end $$;
create or replace function public.ap_registered_cod_abandon(p_request_id uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); pedido uuid;
begin
 if actor is null or auth.jwt()->>'is_anonymous'='true' then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 if p_request_id is null then raise exception 'Revisa el intento del pedido.' using errcode='22023'; end if;
 insert into ap_registered_cod_private.requests(user_id,request_id,abandoned) values(actor,p_request_id,true) on conflict(user_id,request_id) do nothing;
 select r.sale_id into pedido from ap_registered_cod_private.requests r where r.user_id=actor and r.request_id=p_request_id for update;
 if pedido is null then update ap_registered_cod_private.requests r set abandoned=true,payload_hash=null where r.user_id=actor and r.request_id=p_request_id; end if;
 return pedido;
end $$;
revoke all on function public.ap_registered_cod_abandon(uuid) from public,anon,authenticated;
grant execute on function public.ap_registered_cod_abandon(uuid) to authenticated;
revoke all on function public.ap_registered_cod_create(uuid,jsonb,text,jsonb,boolean,numeric,numeric,boolean,text) from public,anon,authenticated;
revoke all on function public.ap_registered_cod_status(uuid) from public,anon,authenticated;
grant execute on function public.ap_registered_cod_create(uuid,jsonb,text,jsonb,boolean,numeric,numeric,boolean,text) to authenticated;
grant execute on function public.ap_registered_cod_status(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
