CREATE OR REPLACE FUNCTION public.ap_admin_credit_export()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  cutoff timestamptz := pg_catalog.statement_timestamp();
  local_day date := pg_catalog.timezone('America/Bogota',cutoff)::date;
  result jsonb;
begin
  if not coalesce(public.is_admin(),false) then
    raise exception 'No tienes permiso para exportar créditos.' using errcode='42501';
  end if;

  with application_rows as (
    select a.id, a.customer_id, c.full_name as customer_name, a.status,
      a.requested_limit, a.approved_limit, a.created_at, a.reviewed_at
    from public.credit_applications a
    join public.customers c on c.id=a.customer_id
    union all
    select r.sale_id, r.customer_id, c.full_name,
      case when s.status='cancelled' then 'cancelled'
           when r.approved_at is not null then 'approved' else 'pending' end,
      s.total, case when r.approved_at is not null then s.total else null end,
      r.accepted_at, coalesce(r.cancelled_at,r.approved_at)
    from ap_direct_credit_private.requests r
      join public.sales s on s.id=r.sale_id
      join public.customers c on c.id=r.customer_id
  ), latest as (
    select distinct on (customer_id) customer_id,id,status,requested_limit,created_at
    from application_rows
    order by customer_id,created_at desc nulls last,id desc
  ), people as (
    select customer_id from application_rows
    union select customer_id from public.credit_accounts
    union select customer_id from public.credits
  ), unpaid as (
    select i.id, c.customer_id, p.full_name as customer_name, i.credit_id,
      i.installment_number, i.due_date, i.amount, i.paid_amount,
      greatest(0,i.amount-coalesce(i.paid_amount,0)) as outstanding
    from public.installments i
    join public.credits c on c.id=i.credit_id
    join public.customers p on p.id=c.customer_id
    where coalesce(c.status,'') not in ('cancelled','canceled')
      and coalesce(i.status,'') not in ('paid','cancelled','canceled')
      and i.amount>coalesce(i.paid_amount,0)
  ), dues as (
    select customer_id, count(*) as pending_count, sum(outstanding) as outstanding,
      coalesce(sum(outstanding) filter (where due_date<local_day),0) as overdue,
      min(due_date) filter (where due_date>=local_day) as next_due
    from unpaid group by customer_id
  ), clients as (
    select c.id as customer_id,c.full_name as customer_name,
      l.id as latest_application_id,l.status as latest_status,
      l.requested_limit as latest_requested_limit,l.created_at as latest_requested_at,
      a.account_status,a.approved_limit,a.used_balance,a.available_balance,a.total_verified_payments,
      coalesce(d.pending_count,0) as pending_count, coalesce(d.outstanding,0) as outstanding,
      coalesce(d.overdue,0) as overdue,d.next_due
    from people p
    join public.customers c on c.id=p.customer_id
    left join latest l on l.customer_id=p.customer_id
    left join public.credit_accounts a on a.customer_id=p.customer_id
    left join dues d on d.customer_id=p.customer_id
  ), counts as (
    select count(*) as customers,
      count(latest_application_id) as applicants,
      count(*) filter(where latest_status in ('pending','correction_required')) as pending_applicants,
      count(*) filter(where account_status='active') as active_accounts,
      count(*) filter(where account_status='active' and approved_limit>0 and used_balance=0) as active_without_use,
      count(*) filter(where used_balance>0) as with_use,
      coalesce(sum(approved_limit) filter(where account_status='active'),0) as active_limit,
      coalesce(sum(used_balance),0) as used,
      coalesce(sum(available_balance) filter(where account_status='active'),0) as active_available,
      coalesce(sum(outstanding),0) as outstanding,
      coalesce(sum(overdue),0) as overdue,
      coalesce(sum(total_verified_payments),0) as verified
    from clients
  )
  select pg_catalog.jsonb_build_object(
    'cutoff',cutoff,'local_day',local_day,
    'summary',(select pg_catalog.to_jsonb(s) from counts s),
    'clients',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) order by c.customer_name,c.customer_id) from clients c),'[]'::jsonb),
    'applications',coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(a) order by a.created_at desc nulls last,a.id desc) from application_rows a),'[]'::jsonb),
    'installments',coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(u)||pg_catalog.jsonb_build_object(
          'due_status',case when u.due_date<local_day then 'Vencida' when u.due_date=local_day then 'Vence hoy' else 'Pendiente' end
        ) order by u.due_date nulls last,u.id)
      from unpaid u
    ),'[]'::jsonb)
  ) into result;
  return result;
end;
$function$;
