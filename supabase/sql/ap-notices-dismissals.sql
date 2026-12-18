
create table ap_inbox_private.dismissals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  through_at timestamptz not null,
  through_id uuid not null
);
alter table ap_inbox_private.dismissals enable row level security;
revoke all on ap_inbox_private.dismissals from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ap_admin_notices()
 RETURNS TABLE(id uuid, kind text, created_at timestamp with time zone, seen boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();
begin
  if actor is null or not exists(select 1 from public.profiles p where p.id=actor and p.role='admin') then
    raise exception 'Solo administradores' using errcode='42501';
  end if;
  return query select e.id,e.kind,e.created_at,r.event_id is not null
  from ap_inbox_private.events e
  left join ap_inbox_private.reads r on r.event_id=e.id and r.user_id=actor
  left join ap_inbox_private.dismissals d on d.user_id=actor
  where d.user_id is null or (e.created_at,e.id)>(d.through_at,d.through_id)
  order by e.created_at desc,e.id desc limit 80;
end $function$;

create function public.ap_admin_notices_clear(p_through uuid)
returns void language plpgsql security definer set search_path='' as $function$
declare actor uuid:=auth.uid();
begin
  if actor is null or not exists(select 1 from public.profiles p where p.id=actor and p.role='admin') then
    raise exception 'Solo administradores' using errcode='42501';
  end if;
  insert into ap_inbox_private.dismissals as current(user_id,through_at,through_id)
    select actor,e.created_at,e.id from ap_inbox_private.events e where e.id=p_through
  on conflict(user_id) do update set through_at=excluded.through_at,through_id=excluded.through_id
    where (excluded.through_at,excluded.through_id)>(current.through_at,current.through_id);
end $function$;
revoke all on function public.ap_admin_notices_clear(uuid) from public,anon,authenticated;
grant execute on function public.ap_admin_notices_clear(uuid) to authenticated;
