-- Read-only recovery of a checkout attempt, by the original guest only.
begin;
create function public.ap_guest_order_for_attempt(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=ap_guest_private.actor();
  target uuid;
begin
  if p_request_id is null then return null; end if;
  -- Same lock as both checkout creation paths. Never open a second attempt
  -- just because a transport error obscured the first response.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ap_guest_checkout:'||actor::text,0));
  select o.sale_id into target
    from ap_guest_private.orders o
    where o.user_id=actor and o.request_id=p_request_id;
  if not found then return null; end if;
  return ap_guest_private.response(actor,target);
end;
$$;
revoke all on function public.ap_guest_order_for_attempt(uuid) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_order_for_attempt(uuid) to ap_guest;
commit;
