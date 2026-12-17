begin;
-- Restrict using credit, not ordering. Day boundaries are local to AP.
create function ap_credit_private.has_late_checkout_installment(p_customer_id uuid)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1
      from public.credits c
      join public.installments i on i.credit_id=c.id
     where c.customer_id=$1
       and c.status is distinct from 'cancelled'
       and i.status is distinct from 'cancelled'
       and i.due_date < (now() at time zone 'America/Bogota')::date
       and i.amount > coalesce(i.paid_amount,0)
  );
$$;
revoke all on function ap_credit_private.has_late_checkout_installment(uuid) from public,anon,authenticated;

create function public.ap_checkout_credit_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  customer uuid;
  account_state text;
  available numeric;
  reason text;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para consultar el crédito.' using errcode='42501';
  end if;
  select c.id,a.account_status,a.available_balance
    into customer,account_state,available
    from public.customers c
    left join public.credit_accounts a on a.customer_id=c.id
   where c.user_id=(select auth.uid());
  reason:=case
    when customer is null then 'unavailable'
    when ap_credit_private.has_late_checkout_installment(customer) then 'overdue'
    when account_state is distinct from 'active' then 'no_active_credit'
    when coalesce(available,0)<=0 then 'no_available_credit'
    else 'ok'
  end;
  return jsonb_build_object('eligible',reason='ok','reason',reason)
    || case when reason='ok' then jsonb_build_object('available_balance',available) else '{}'::jsonb end;
end;
$$;
revoke all on function public.ap_checkout_credit_status() from public,anon,authenticated;
grant execute on function public.ap_checkout_credit_status() to authenticated;

create function ap_credit_private.check_checkout_sale_credit()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  account_state text;
  available numeric;
begin
  if new.payment_type is distinct from 'credito' then return new; end if;
  if tg_op='UPDATE' then
    if not (new.status='confirmed' and old.status='pending') then return new; end if;
  end if;
  -- Locks also serialize against proof verification. For approval the existing
  -- admin routine has already checked and may have debited available credit.
  select a.account_status,a.available_balance into account_state,available
    from public.credit_accounts a where a.customer_id=new.customer_id
    for update;
  if ap_credit_private.has_late_checkout_installment(new.customer_id) then
    raise exception 'Tienes cuotas vencidas. Puedes seguir comprando de contado. Para comprar a crédito, ponte al día y espera la verificación del pago.' using errcode='P0001';
  end if;
  if account_state is distinct from 'active' then
    raise exception 'No tienes un cupo de crédito activo. Puedes comprar de contado.' using errcode='P0001';
  end if;
  if tg_op='INSERT' and (new.total is null or new.total<=0 or coalesce(available,0)<new.total) then
    raise exception 'El cupo disponible no alcanza para este pedido. Puedes comprar de contado.' using errcode='P0001';
  end if;
  return new;
end;
$$;
revoke all on function ap_credit_private.check_checkout_sale_credit() from public,anon,authenticated;

create trigger ap_z_checkout_credit_guard
before insert or update of status on public.sales
for each row execute function ap_credit_private.check_checkout_sale_credit();
commit;
