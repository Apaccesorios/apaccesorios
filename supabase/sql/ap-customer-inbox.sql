-- In-app registered-customer notices. No push, no historical backfill, no order updates.
begin;
create schema ap_customer_inbox_private;
revoke all on schema ap_customer_inbox_private from public, anon, authenticated, ap_guest;

create table ap_customer_inbox_private.events (
  actor uuid not null references auth.users(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  kind text not null check(kind in ('confirmed','preparing','shipped','delivered','review')),
  created_at timestamptz not null,
  seen_at timestamptz,
  primary key (actor,sale_id,kind)
);
alter table ap_customer_inbox_private.events enable row level security;
create index on ap_customer_inbox_private.events(actor,created_at desc,sale_id,kind);
create index on ap_customer_inbox_private.events(sale_id);

create function ap_customer_inbox_private.capture()
returns trigger language plpgsql security definer set search_path='' as $$
declare buyer uuid; event_at timestamptz:=pg_catalog.clock_timestamp();
begin
  if new.status is null or new.status not in ('confirmed','preparing','shipped','delivered')
     or old.status is not distinct from new.status then return new; end if;
  select c.user_id into buyer
    from public.customers c
    join public.profiles p on p.id=c.user_id and p.role='customer'
    join auth.users u on u.id=c.user_id and u.is_anonymous is false
   where c.id=new.customer_id;
  if buyer is null then return new; end if;
  insert into ap_customer_inbox_private.events(actor,sale_id,kind,created_at)
  values(buyer,new.id,new.status,event_at)
  on conflict(actor,sale_id,kind) do nothing;
  if new.status='delivered' and buyer=auth.uid() then
    insert into ap_customer_inbox_private.events(actor,sale_id,kind,created_at)
    values(buyer,new.id,'review',event_at+interval '48 hours')
    on conflict(actor,sale_id,kind) do nothing;
  end if;
  return new;
exception when others then
  raise warning 'No se pudo registrar el aviso de cliente (SQLSTATE %).',SQLSTATE;
  return new;
end;
$$;

create trigger ap_customer_inbox_capture
after update of status on public.sales
for each row execute function ap_customer_inbox_private.capture();

create function ap_customer_inbox_private.visible_events(p_actor uuid)
returns table(key text,kind text,sale_id uuid,created_at timestamptz,seen boolean)
language sql stable set search_path='' as $$
  select e.kind||':'||e.sale_id::text,e.kind,e.sale_id,e.created_at,e.seen_at is not null
    from ap_customer_inbox_private.events e
    join public.sales s on s.id=e.sale_id
    join public.customers c on c.id=s.customer_id and c.user_id=e.actor
    join public.profiles p on p.id=e.actor and p.role='customer'
    join auth.users u on u.id=e.actor and u.is_anonymous is false
   where e.actor=p_actor and e.created_at<=pg_catalog.now()
     and (e.kind<>'review' or (s.status='delivered' and exists(
       select 1 from public.sale_items i
        where i.sale_id=e.sale_id and i.product_id is not null
          and not exists(select 1 from public.product_reviews r where r.sale_id=e.sale_id and r.sale_item_id=i.id)
     )))
   order by e.created_at desc,e.sale_id,e.kind
   limit 50
$$;

create function public.ap_customer_inbox()
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(
    (select jsonb_agg(to_jsonb(v) order by v.created_at desc,v.sale_id,v.kind)
       from ap_customer_inbox_private.visible_events(auth.uid()) v),
    '[]'::jsonb
  )
$$;

create function public.ap_customer_inbox_seen(p_keys text[])
returns void language plpgsql security definer set search_path='' as $$
begin
  if coalesce(cardinality(p_keys),0)>50 or coalesce(array_ndims(p_keys),1)<>1 then
    raise exception 'Selecciona hasta 50 avisos.' using errcode='22023';
  end if;
  update ap_customer_inbox_private.events e
     set seen_at=pg_catalog.now()
    from ap_customer_inbox_private.visible_events(auth.uid()) v
   where e.actor=auth.uid() and e.sale_id=v.sale_id and e.kind=v.kind
     and e.seen_at is null and v.key=any(p_keys);
end;
$$;

revoke all on all tables in schema ap_customer_inbox_private from public, anon, authenticated, ap_guest;
revoke all on all functions in schema ap_customer_inbox_private from public, anon, authenticated, ap_guest;
revoke all on function public.ap_customer_inbox(),public.ap_customer_inbox_seen(text[]) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_customer_inbox(),public.ap_customer_inbox_seen(text[]) to authenticated;
commit;
