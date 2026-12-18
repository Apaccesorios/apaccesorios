-- Requires the isolated ap_guest checkout and existing referrals/COD migrations.
begin;

create table ap_referrals.guest_claims (
 invite_id uuid primary key references ap_referrals.invites(id) on delete restrict,
 guest_actor uuid not null unique references auth.users(id) on delete restrict,
 sale_id uuid not null unique references ap_guest_private.orders(sale_id) on delete restrict,
 attached_at timestamptz not null default now(),
 declined_at timestamptz,
 declined_by uuid references auth.users(id) on delete set null
);
alter table ap_referrals.guest_claims enable row level security;
revoke all on ap_referrals.guest_claims from public,anon,authenticated,ap_guest;

create function public.ap_guest_order_create_referred(
 p_request_id uuid,p_products jsonb,p_delivery jsonb,p_recipient_name text,p_payment_mode text,
 p_expected_total numeric,p_payment_method_id uuid default null,p_referral uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=ap_guest_private.actor(); payload jsonb; sale uuid; first_sale uuid;
begin
 -- Freeze attribution on the original checkout; idempotent retries cannot
 -- add or change a referral on a previously-created order.
 perform pg_advisory_xact_lock(hashtextextended('ap_guest_checkout:'||actor::text,0));
 if exists(select 1 from ap_guest_private.orders g where g.user_id=actor and g.request_id=p_request_id) then
   return public.ap_guest_order_create(p_request_id,p_products,p_delivery,p_recipient_name,
     p_payment_mode,p_expected_total,p_payment_method_id);
 end if;
 -- Checkout remains the existing guarded, idempotent RPC. An invalid token
 -- must not stop a legitimate purchase or expose details about an invitation.
 payload:=public.ap_guest_order_create(p_request_id,p_products,p_delivery,p_recipient_name,
   p_payment_mode,p_expected_total,p_payment_method_id);
 if p_referral is null then return payload; end if;
 sale:=(payload->>'sale_id')::uuid;
 select g.sale_id into first_sale from ap_guest_private.orders g join public.sales s on s.id=g.sale_id
   where g.user_id=actor and s.status not in ('cancelled','canceled')
   order by g.created_at,g.sale_id limit 1;
 if sale is distinct from first_sale then return payload; end if;

 -- Lock the same invitation row as registered signup/review. Do not assign
 -- referred_id: an anonymous Auth identity does not identify a person.
 perform 1 from ap_referrals.invites i where i.id=p_referral and i.claimed_at is null
   and i.referred_id is null and i.verdict is null and i.inviter_id<>actor for update;
 if not found then return payload; end if;
 insert into ap_referrals.guest_claims(invite_id,guest_actor,sale_id)
 values(p_referral,actor,sale) on conflict do nothing;
 if found then update ap_referrals.invites i set claimed_at=now() where i.id=p_referral; end if;
 return payload;
end $$;
revoke all on function public.ap_guest_order_create_referred(uuid,jsonb,jsonb,text,text,numeric,uuid,uuid)
from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_order_create_referred(uuid,jsonb,jsonb,text,text,numeric,uuid,uuid) to ap_guest;

create function public.ap_guest_referral_status(p_invites uuid[])
returns table(invite_id uuid,state text,order_id uuid)
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); admin boolean:=coalesce(public.is_admin(),false);
begin
 if actor is null or coalesce(cardinality(p_invites),0)>25 then
   raise exception 'Sin acceso.' using errcode='42501';
 end if;
 return query select i.id,
   case when i.verdict='credited' then 'guest_credited'
     when i.verdict='cap_reached' then 'guest_cap_reached'
     when g.declined_at is not null then 'guest_declined'
     when s.status in ('cancelled','canceled') then 'guest_cancelled'
     when s.status is distinct from 'delivered' then 'guest_in_progress'
     when s.payment_type is distinct from 'contado'
       or s.payment_mode is null or s.payment_mode not in ('contra_entrega','transferencia') then 'guest_declined'
     when s.payment_mode='contra_entrega' and not exists(
       select 1 from ap_referrals.cod_receipts r where r.sale_id=s.id and r.amount=s.total
     ) then 'guest_cash_pending'
     when s.payment_mode='transferencia' and not exists(
       select 1 from public.sale_payment_proofs p where p.sale_id=s.id and p.customer_id=s.customer_id and p.status='approved'
     ) then 'guest_payment_pending'
     when coalesce((select sum(j.subtotal) from public.sale_items j where j.sale_id=s.id),0)<100000 then 'guest_below_minimum'
     else 'guest_identity_review' end,
   case when admin then g.sale_id else null end
 from ap_referrals.guest_claims g join ap_referrals.invites i on i.id=g.invite_id
 join public.sales s on s.id=g.sale_id
 where i.id=any(p_invites) and (admin or i.inviter_id=actor);
end $$;

-- Admin may decline a duplicate, unverified, or invalid pending claim.
create function public.ap_guest_referral_decline(p_invite uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(public.is_admin(),false) then raise exception 'Sin acceso.' using errcode='42501'; end if;
 perform 1 from ap_referrals.invites i where i.id=p_invite and i.verdict is null for update;
 if not found then return false; end if;
 update ap_referrals.guest_claims g set declined_at=now(),declined_by=actor
 where g.invite_id=p_invite and g.declined_at is null
   and not exists(select 1 from ap_referrals.invites i where i.id=g.invite_id and i.verdict is not null);
 return found;
end $$;
revoke all on function public.ap_guest_referral_status(uuid[]),public.ap_guest_referral_decline(uuid) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_referral_status(uuid[]),public.ap_guest_referral_decline(uuid) to authenticated;
commit;
