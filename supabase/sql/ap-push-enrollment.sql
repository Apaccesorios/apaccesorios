-- Staged only. Opt-in availability is separate from automatic customer delivery.
begin;
alter table ap_push_private.settings add column enrollment_enabled boolean not null default false;
create or replace function public.ap_push_config_state(target_user uuid)
returns jsonb language sql set search_path = '' as $$
  select jsonb_build_object(
    'business_enabled',coalesce((select business_enabled from ap_push_private.settings where singleton),false),
    'enrollment_enabled',coalesce((select enrollment_enabled from ap_push_private.settings where singleton),false),
    'tester',exists(select 1 from ap_push_private.test_users where user_id=target_user)
  )
$$;
revoke all on function public.ap_push_config_state(uuid) from public,anon,authenticated;
grant execute on function public.ap_push_config_state(uuid) to service_role;
commit;
