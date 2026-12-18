-- Staged only. Tracks invitations and earns ledger rewards; does not modify checkout.
begin;
create schema ap_referrals;
revoke all on schema ap_referrals from public, anon, authenticated;

create table ap_referrals.wallets (
  inviter_id uuid primary key references auth.users(id) on delete cascade,
  coupons int not null default 0 check (coupons between 0 and 10)
);
create table ap_referrals.invites (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references ap_referrals.wallets(inviter_id) on delete cascade,
  label text not null check (char_length(label) between 1 and 35),
  created_at timestamptz not null default now(),
  referred_id uuid unique references auth.users(id) on delete set null,
  claimed_at timestamptz,
  first_sale_id uuid unique references public.sales(id),
  verdict text check (verdict in ('credited', 'cap_reached', 'below_minimum')),
  decided_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  check (referred_id is null or referred_id <> inviter_id),
  check ((verdict is null and first_sale_id is null and decided_at is null)
      or (verdict is not null and first_sale_id is not null and decided_at is not null))
);
create index ap_referrals_by_inviter on ap_referrals.invites(inviter_id, created_at desc, id);
create index ap_referrals_recent on ap_referrals.invites(created_at desc, id);
alter table ap_referrals.wallets enable row level security;
alter table ap_referrals.invites enable row level security;
revoke all on all tables in schema ap_referrals from public, anon, authenticated;

-- Only a new account, at creation, can claim an invitation. Never accepts associations after signup.
create function ap_referrals.claim_invite()
returns trigger language plpgsql security definer set search_path='' as $$
declare token text := new.raw_user_meta_data->>'ap_referral_token';
begin
  if token ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    update ap_referrals.invites
      set referred_id=new.id, claimed_at=now()
      where id=token::uuid and claimed_at is null and inviter_id<>new.id;
  end if;
  return new;
exception when others then
  raise log 'ap_referrals.claim_invite skipped (SQLSTATE %)', sqlstate;
  return new;
end $$;
create trigger ap_referrals_after_signup after insert on auth.users
  for each row execute function ap_referrals.claim_invite();

create function public.ap_referrals_create(p_label text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); clean_label text := trim(p_label); token uuid;
begin
  if actor is null or not exists (
    select 1 from public.profiles p join auth.users u on u.id=p.id
    where p.id=actor and p.role='customer' and u.email_confirmed_at is not null
  ) then raise exception 'Debes confirmar tu cuenta.' using errcode='42501'; end if;
  if clean_label is null or char_length(clean_label) not between 1 and 35 then
    raise exception 'Escribe una etiqueta de 1 a 35 caracteres.' using errcode='22023';
  end if;
  insert into ap_referrals.wallets(inviter_id) values(actor) on conflict do nothing;
  perform 1 from ap_referrals.wallets where inviter_id=actor for update;
  if (select count(*) from ap_referrals.invites where inviter_id=actor and claimed_at is null) >= 20 then
    raise exception 'Tienes 20 invitaciones sin usar. Comparte o elimina alguna antes de crear otra.' using errcode='22023';
  end if;
  insert into ap_referrals.invites(inviter_id,label) values(actor,clean_label) returning id into token;
  return token;
end $$;

create function public.ap_referrals_delete_unused(p_invite uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  delete from ap_referrals.invites where id=p_invite and inviter_id=auth.uid() and claimed_at is null;
  return found;
end $$;

-- First non-cancelled order, not the first one to be delivered out of sequence.
-- Merchandise subtotal is read from sale_items; no freight, interest, or frontend value.
-- Delivery alone is not evidence of payment. Cash-on-delivery is deliberately unverified.
create function ap_referrals.first_order(p_referred uuid)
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
    ) else false end,
    s.payment_mode
  from public.customers c join public.sales s on s.customer_id=c.id
  where c.user_id=p_referred and s.status not in ('cancelled','canceled')
  order by s.sale_date, s.id limit 1
$$;

create function ap_referrals.state(p ap_referrals.invites, confirmed boolean, order_state text, amount numeric, paid boolean, mode text)
returns text language sql stable set search_path='' as $$
  select case
    when p.claimed_at is null then 'not_registered'
    when p.referred_id is null then 'account_unavailable'
    when not coalesce(confirmed,false) then 'unconfirmed'
    when p.verdict is not null then p.verdict
    when order_state is null then 'no_order'
    when order_state<>'delivered' then 'order_in_progress'
    when not coalesce(paid,false) and mode='contra_entrega' then 'cash_not_verified'
    when not coalesce(paid,false) or amount is null then 'payment_pending'
    else 'reward_review'
  end
$$;

create function public.ap_referrals_list(p_admin boolean default false, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid := auth.uid(); payload jsonb;
begin
  if actor is null or (p_admin is true and not coalesce(public.is_admin(),false)) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  select jsonb_build_object('coupons', case when p_admin then null else
      coalesce((select coupons from ap_referrals.wallets where inviter_id=actor),0) end,
    'items', coalesce(jsonb_agg(to_jsonb(items) order by created_at desc,id),'[]'::jsonb))
    into payload
    from (
      select i.id, i.label, i.created_at, u.email_confirmed_at is not null as confirmed,
        case when p_admin then
          ap_referrals.state(i,u.email_confirmed_at is not null,o.sale_state,o.amount,o.paid,o.pay_mode)
        when i.claimed_at is null then 'not_registered'
        when i.referred_id is null then 'account_unavailable'
        when u.email_confirmed_at is null then 'unconfirmed'
        when i.verdict='credited' then 'credited'
        when i.verdict='cap_reached' then 'cap_reached'
        when i.verdict is not null then 'not_qualified'
        when o.sale_state='delivered' and o.paid and o.amount is not null then 'purchase_verified'
        else 'awaiting_reward' end as state,
        case when p_admin then referrer.full_name end as inviter_name,
        case when p_admin then invitee.full_name end as invitee_name,
        case when p_admin then o.sale_id end as sale_id
      from ap_referrals.invites i
      left join auth.users u on u.id=i.referred_id
      left join public.profiles referrer on p_admin and referrer.id=i.inviter_id
      left join public.profiles invitee on p_admin and invitee.id=i.referred_id
      left join lateral ap_referrals.first_order(i.referred_id) o on i.verdict is null and u.email_confirmed_at is not null
      where p_admin is true or i.inviter_id=actor
      order by i.created_at desc,i.id limit 25 offset greatest(0,coalesce(p_offset,0))
    ) items;
  return payload;
end $$;

-- Admin runs reconciliation per invitation. Cannot supply amount, order, buyer or arbitrary verdict.
create function ap_referrals.reconcile(p_invite uuid, actor uuid)
returns text language plpgsql set search_path='' as $$
declare
  invite ap_referrals.invites%rowtype; ord record; stored int; decision text;
begin
  select * into invite from ap_referrals.invites where id=p_invite for update;
  if not found then raise exception 'Invitación no disponible.' using errcode='22023'; end if;
  if invite.verdict is not null then return invite.verdict; end if;
  if invite.referred_id is null or not exists (
    select 1 from auth.users where id=invite.referred_id and email_confirmed_at is not null
  ) then raise exception 'El referido aún no confirmó su cuenta.' using errcode='22023'; end if;
  select * into ord from ap_referrals.first_order(invite.referred_id);
  if ord.sale_state is distinct from 'delivered' or not coalesce(ord.paid,false) or ord.amount is null then
    raise exception 'La primera compra aún no tiene entrega y pago verificables.' using errcode='22023';
  end if;
  select coupons into stored from ap_referrals.wallets where inviter_id=invite.inviter_id for update;
  decision := case when ord.amount < 100000 then 'below_minimum' when stored=10 then 'cap_reached' else 'credited' end;
  update ap_referrals.invites set first_sale_id=ord.sale_id, verdict=decision,
    decided_at=now(), reviewed_by=actor where id=p_invite;
  if decision='credited' then
    update ap_referrals.wallets set coupons=coupons+1 where inviter_id=invite.inviter_id;
  end if;
  return decision;
end $$;

create function public.ap_referrals_review(p_invite uuid)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not coalesce(public.is_admin(),false) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  return ap_referrals.reconcile(p_invite,actor);
end $$;

revoke all on all functions in schema ap_referrals from public, anon, authenticated;
revoke all on function public.ap_referrals_create(text), public.ap_referrals_delete_unused(uuid),
  public.ap_referrals_list(boolean,int), public.ap_referrals_review(uuid) from public, anon, authenticated;
grant execute on function public.ap_referrals_create(text), public.ap_referrals_delete_unused(uuid),
  public.ap_referrals_list(boolean,int), public.ap_referrals_review(uuid) to authenticated;
commit;
