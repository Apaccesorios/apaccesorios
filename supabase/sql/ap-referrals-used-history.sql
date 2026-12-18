begin;

create index if not exists ap_referrals_redemption_spent_history
  on ap_referrals.redemptions (inviter_id, settled_at desc, sale_id desc)
  where state='spent';

create or replace function public.ap_referrals_used_history(p_offset integer default 0)
returns table(used_on date, savings_cop numeric)
language sql stable security definer set search_path='' as $$
  select (r.settled_at at time zone 'America/Bogota')::date,r.discount
  from ap_referrals.redemptions r
  where (select auth.uid()) is not null
    and r.inviter_id=(select auth.uid())
    and r.state='spent' and r.settled_at is not null
  order by r.settled_at desc,r.sale_id desc
  offset greatest(coalesce(p_offset,0),0) limit 11
$$;
revoke all on function public.ap_referrals_used_history(integer) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_referrals_used_history(integer) to authenticated;
commit;
