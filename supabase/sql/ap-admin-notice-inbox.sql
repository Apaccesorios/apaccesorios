begin;
create schema ap_inbox_private;
revoke all on schema ap_inbox_private from public, anon, authenticated;
create table ap_inbox_private.events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  kind text not null,
  created_at timestamptz not null default now()
);
create index ap_inbox_recent on ap_inbox_private.events(created_at desc,id desc);
create table ap_inbox_private.reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references ap_inbox_private.events(id) on delete cascade,
  primary key(user_id,event_id)
);
create index ap_inbox_read_event on ap_inbox_private.reads(event_id);
alter table ap_inbox_private.events enable row level security;
alter table ap_inbox_private.reads enable row level security;
revoke all on all tables in schema ap_inbox_private from public, anon, authenticated;

create function ap_inbox_private.capture() returns trigger
language plpgsql security definer set search_path='' as $$
declare kind text; key text;
begin
  case tg_table_name
    when 'review_likes' then
      if not exists(select 1 from public.product_reviews r where r.id=new.review_id and r.publication_status='published')
         or exists(select 1 from public.profiles p where p.id=new.user_id and p.role='admin') then return new; end if;
      kind:='like'; key:=new.review_id::text||':'||new.user_id;
    when 'review_comments' then
      if new.moderation_status <> 'published' then return new; end if;
      if tg_op='UPDATE' and old.moderation_status is not distinct from new.moderation_status then return new; end if;
      if not exists(select 1 from public.product_reviews r where r.id=new.review_id and r.publication_status='published')
         or exists(select 1 from public.profiles p where p.id=new.user_id and p.role='admin') then return new; end if;
      kind:='comment'; key:=new.id::text;
    when 'sales' then
      if tg_op='INSERT' then
        if new.status='pending' and new.customer_id is not null then kind:='order'; end if;
      elsif old.status is distinct from new.status then
        kind:=case new.status when 'cancelled' then 'cancellation' when 'delivered' then 'delivered' when 'preparing' then 'dispatch' end;
      end if;
      key:=new.id::text;
    when 'credit_applications' then
      if new.status='pending' then
        if tg_op='INSERT' then kind:='credit';
        elsif old.status is distinct from new.status then kind:='credit_update'; end if;
      end if;
      key:=new.id::text||case when tg_op='UPDATE' then ':'||new.updated_at::text else '' end;
    when 'sale_payment_proofs' then
      if new.status='pending' then
        if tg_op='INSERT' then kind:='purchase_proof';
        elsif old.status is distinct from new.status or old.proof_path is distinct from new.proof_path then kind:='purchase_proof'; end if;
      end if;
      key:=new.id::text||case when tg_op='UPDATE' then ':'||txid_current()::text else '' end;
    when 'payment_submissions' then
      if new.status='pending' then kind:='credit_proof'; end if;
      key:=new.id::text;
    when 'threads' then
      if new.status='pending' and old.status is distinct from new.status then kind:='support'; end if;
      key:=new.id::text||':'||new.updated_at::text;
    when 'users' then
      if new.email_confirmed_at is not null and old.email_confirmed_at is null then kind:='account'; end if;
      key:=new.id::text;
    else return new;
  end case;
  if kind is not null and key is not null then
    insert into ap_inbox_private.events(event_key,kind) values(kind||':'||key,kind)
    on conflict (event_key) do nothing;
  end if;
  return new;
exception when others then
  raise warning 'No se pudo registrar un aviso de AP (%).', sqlstate;
  return new;
end $$;
revoke all on function ap_inbox_private.capture() from public, anon, authenticated;

create trigger ap_inbox_likes after insert on public.review_likes for each row execute function ap_inbox_private.capture();
create trigger ap_inbox_comments after insert or update of moderation_status on public.review_comments for each row execute function ap_inbox_private.capture();
create trigger ap_inbox_orders after insert or update of status on public.sales for each row execute function ap_inbox_private.capture();
create trigger ap_inbox_credit after insert or update of status on public.credit_applications for each row execute function ap_inbox_private.capture();
create trigger ap_inbox_purchase_proof after insert or update of status,proof_path on public.sale_payment_proofs for each row execute function ap_inbox_private.capture();
create trigger ap_inbox_credit_proof after insert on public.payment_submissions for each row execute function ap_inbox_private.capture();
create trigger ap_inbox_support after update of status on ap_support_private.threads for each row execute function ap_inbox_private.capture();
create trigger ap_inbox_account after update of email_confirmed_at on auth.users for each row execute function ap_inbox_private.capture();

-- The only exposed accessors check the signed-in administrator role every time.
create function public.ap_admin_notices()
returns table(id uuid, kind text, created_at timestamptz, seen boolean)
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null or not exists(select 1 from public.profiles p where p.id=actor and p.role='admin') then
    raise exception 'Solo administradores' using errcode='42501';
  end if;
  return query select e.id,e.kind,e.created_at,r.event_id is not null
  from ap_inbox_private.events e
  left join ap_inbox_private.reads r on r.event_id=e.id and r.user_id=actor
  order by e.created_at desc,e.id desc limit 80;
end $$;
create function public.ap_admin_notices_seen(p_ids uuid[])
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null or not exists(select 1 from public.profiles p where p.id=actor and p.role='admin') then
    raise exception 'Solo administradores' using errcode='42501';
  end if;
  if coalesce(cardinality(p_ids),0)>80 then raise exception 'Demasiados avisos'; end if;
  insert into ap_inbox_private.reads(user_id,event_id)
    select actor,e.id from ap_inbox_private.events e where e.id=any(p_ids) on conflict do nothing;
end $$;
revoke all on function public.ap_admin_notices(),public.ap_admin_notices_seen(uuid[]) from public,anon,authenticated;
grant execute on function public.ap_admin_notices(),public.ap_admin_notices_seen(uuid[]) to authenticated;
commit;
