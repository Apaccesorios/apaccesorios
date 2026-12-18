-- Payment attestation is separate from the customer's delivery confirmation.
create table ap_referrals.cod_receipts (
  sale_id uuid primary key references public.sales(id) on delete restrict,
  amount numeric not null check (amount > 0 and amount <= 1000000000),
  confirmed_at timestamptz not null default now(),
  confirmed_by uuid references auth.users(id) on delete set null
);
alter table ap_referrals.cod_receipts enable row level security;
revoke all on ap_referrals.cod_receipts from public,anon,authenticated;

create function public.ap_admin_cod_paid(p_sale_id uuid,p_amount numeric)
returns numeric language plpgsql security definer set search_path='' as $$
declare s record; actor uuid:=auth.uid();
begin
  if actor is null or not coalesce(public.is_admin(),false) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  select total,status,payment_type,payment_mode into s from public.sales where id=p_sale_id for update;
  if not found or s.status is distinct from 'delivered' or s.payment_type is distinct from 'contado' or s.payment_mode is distinct from 'contra_entrega' then
    raise exception 'Solo puedes confirmar el cobro de un pedido contra entrega ya entregado.' using errcode='22023';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000 or p_amount is distinct from s.total then
    raise exception 'El monto recibido debe coincidir con el total del pedido, sin sumar el flete pagado a la transportadora.' using errcode='22023';
  end if;
  insert into ap_referrals.cod_receipts(sale_id,amount,confirmed_by)
  values(p_sale_id,p_amount,actor) on conflict(sale_id) do nothing;
  return (select r.amount from ap_referrals.cod_receipts r where r.sale_id=p_sale_id);
end $$;

create function public.ap_admin_cod_status(p_sale_ids uuid[])
returns table(sale_id uuid, amount numeric)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  if coalesce(cardinality(p_sale_ids),0)>100 then raise exception 'Consulta hasta 100 pedidos.' using errcode='22023'; end if;
  return query select r.sale_id,r.amount from ap_referrals.cod_receipts r where r.sale_id=any(p_sale_ids);
end $$;
revoke all on function public.ap_admin_cod_paid(uuid,numeric),public.ap_admin_cod_status(uuid[]) from public,anon,authenticated;
grant execute on function public.ap_admin_cod_paid(uuid,numeric),public.ap_admin_cod_status(uuid[]) to authenticated;

create or replace function ap_referrals.first_order(p_referred uuid)
returns table(sale_id uuid, sale_state text, amount numeric, paid boolean, pay_mode text)
language sql stable set search_path='' as $$
  select s.id, s.status,
    (select sum(si.subtotal) from public.sale_items si where si.sale_id=s.id),
    case when s.payment_type='contado' and s.payment_mode='transferencia' then exists (
      select 1 from public.sale_payment_proofs p
        where p.sale_id=s.id and p.customer_id=s.customer_id and p.status='approved'
    ) when s.payment_type='credito' then exists (
      select 1 from public.credits c where c.sale_id=s.id and c.customer_id=s.customer_id
        and c.total_amount > 0 and c.paid_amount>=c.total_amount
    ) when s.payment_type='contado' and s.payment_mode='contra_entrega' then exists (
      select 1 from ap_referrals.cod_receipts r where r.sale_id=s.id and r.amount=s.total
    ) else false end,
    s.payment_mode
  from public.customers c join public.sales s on s.customer_id=c.id
  where c.user_id=p_referred and s.status not in ('cancelled','canceled')
  order by s.sale_date, s.id limit 1
$$;

