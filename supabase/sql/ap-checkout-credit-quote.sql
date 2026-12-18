begin;
create schema ap_checkout_quote_private;
revoke all on schema ap_checkout_quote_private from public,anon,authenticated;
grant usage on schema ap_checkout_quote_private to authenticated;

create function ap_checkout_quote_private.quote(p_productos jsonb,p_frequency text,p_coupon boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); gross numeric; off numeric; principal numeric;
  available numeric; item_count int; matched int; quantity_ok boolean; stock_ok boolean;
  n int; days_delta int; portion numeric; reference_date date:=current_date; schedule jsonb;
begin
  if actor is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_frequency is null or p_frequency not in ('weekly','biweekly') or p_coupon is null then
    raise exception 'Selecciona la frecuencia de tus cuotas.' using errcode='22023';
  end if;
  if jsonb_typeof(p_productos) is distinct from 'array' then raise exception 'Revisa el carrito.' using errcode='22023'; end if;
  item_count:=jsonb_array_length(p_productos);
  if item_count not between 1 and 100 then raise exception 'Revisa el carrito.' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(p_productos) x
    where jsonb_typeof(x) is distinct from 'object'
      or coalesce(x->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(x->>'quantity','') !~ '^[0-9]{1,5}$') then
    raise exception 'Revisa los productos y cantidades del carrito.' using errcode='22023';
  end if;
  with products as (
    select (x->>'product_id')::uuid id, (x->>'quantity')::int quantity from jsonb_array_elements(p_productos) x
  )
  select count(distinct x.id),bool_and(x.quantity between 1 and 10000),
         bool_and(coalesce(p.stock>=x.quantity and p.active and p.sale_price>0,false)),
         sum(p.sale_price*x.quantity)
    into matched,quantity_ok,stock_ok,gross
    from products x left join public.products p on p.id=x.id;
  if matched<>item_count or quantity_ok is distinct from true or stock_ok is distinct from true
     or gross is null or gross<=0 then
    raise exception 'Hay productos repetidos o sin existencias. Revisa el carrito.' using errcode='22023';
  end if;
  off:=0;
  if p_coupon then
    if (select coalesce((select coupons from ap_referrals.wallets where inviter_id=actor),0)
       <= (select count(*) from ap_referrals.redemptions where inviter_id=actor and state='reserved')) then
      raise exception 'No tienes un bono disponible.' using errcode='22023';
    end if;
    off:=round(gross/10,2);
    if off<=0 or gross-off<=0 then raise exception 'No se puede aplicar el bono a este importe.' using errcode='22023'; end if;
  end if;
  principal:=gross-off;
  select a.available_balance into available from public.credit_accounts a
    join public.customers c on c.id=a.customer_id where c.user_id=actor and a.account_status='active';
  if available is null or available<principal then raise exception 'El cupo disponible no cubre este pedido.' using errcode='22023'; end if;
  n:=case p_frequency when 'weekly' then 4 else 2 end;
  days_delta:=case p_frequency when 'weekly' then 7 else 15 end;
  portion:=round(principal/n,2);
  select jsonb_agg(jsonb_build_object('number',i,'days_after_approval',i*days_delta,
     'example_due_date',reference_date+i*days_delta,
     'amount',case when i=n then principal-portion*(n-1) else portion end) order by i)
    into schedule from generate_series(1,n) i;
  return jsonb_build_object('gross',gross,'discount',off,'principal',principal,'charges',0,
    'interest_rate',0,'total',principal,'currency','COP','reference_date',reference_date,'installments',schedule);
end $$;
revoke all on function ap_checkout_quote_private.quote(jsonb,text,boolean) from public,anon;
grant execute on function ap_checkout_quote_private.quote(jsonb,text,boolean) to authenticated;

create function public.ap_cotizar_compra_credito(p_productos jsonb,p_frequency text,p_coupon boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select ap_checkout_quote_private.quote($1,$2,$3)
$$;
revoke all on function public.ap_cotizar_compra_credito(jsonb,text,boolean) from public,anon;
grant execute on function public.ap_cotizar_compra_credito(jsonb,text,boolean) to authenticated;

create function ap_checkout_quote_private.confirm(
  p_products jsonb,p_frequency text,p_coupon boolean,p_expected_gross numeric,p_expected_total numeric,
  p_recipient_mode text,p_recipient_name text,p_delivery jsonb,p_confirm_delivery boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare sale_id uuid; applied_total numeric; live_quote jsonb;
begin
  live_quote:=ap_checkout_quote_private.quote(p_products,p_frequency,p_coupon);
  if (live_quote->>'gross')::numeric is distinct from p_expected_gross or
     (live_quote->>'total')::numeric is distinct from p_expected_total then
    raise exception 'El precio cambió. Revisa la nueva cotización antes de confirmar.' using errcode='22023';
  end if;
  if p_coupon then
    sale_id:=public.confirmar_pedido_cliente_v6(p_products,'credito',p_recipient_mode,p_delivery,
      p_confirm_delivery,p_expected_gross,p_recipient_name,null,p_frequency,null,null);
  else
    sale_id:=public.confirmar_pedido_cliente_v5(p_products,'credito',p_recipient_mode,p_delivery,
      p_confirm_delivery,p_recipient_name,null,p_frequency,null,null);
  end if;
  select s.total into applied_total from public.sales s where s.id=sale_id;
  if applied_total is null or applied_total is distinct from p_expected_total then
    raise exception 'El precio cambió. No se registró el pedido; revisa la cotización.' using errcode='22023';
  end if;
  return sale_id;
end $$;
revoke all on function ap_checkout_quote_private.confirm(jsonb,text,boolean,numeric,numeric,text,text,jsonb,boolean) from public,anon;
grant execute on function ap_checkout_quote_private.confirm(jsonb,text,boolean,numeric,numeric,text,text,jsonb,boolean) to authenticated;

create function public.ap_confirmar_compra_credito(
  p_products jsonb,p_frequency text,p_coupon boolean,p_expected_gross numeric,p_expected_total numeric,
  p_recipient_mode text,p_recipient_name text,p_delivery jsonb,p_confirm_delivery boolean)
returns uuid language sql security invoker set search_path='' as $$
  select ap_checkout_quote_private.confirm($1,$2,$3,$4,$5,$6,$7,$8,$9)
$$;
revoke all on function public.ap_confirmar_compra_credito(jsonb,text,boolean,numeric,numeric,text,text,jsonb,boolean) from public,anon;
grant execute on function public.ap_confirmar_compra_credito(jsonb,text,boolean,numeric,numeric,text,text,jsonb,boolean) to authenticated;
commit;
