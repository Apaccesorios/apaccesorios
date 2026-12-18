-- Candidate only. Run after ap-guest-referral-review.sql. No historical awards.
begin;
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text,'-',''),
  'ap_guest_referral_contact_hmac_v1','Private duplicate guard for manually attested guest referrals')
where not exists(select 1 from vault.secrets where name='ap_guest_referral_contact_hmac_v1');

create table ap_referrals.guest_awards (
 invite_id uuid primary key references ap_referrals.guest_claims(invite_id) on delete restrict,
 sale_id uuid unique not null references public.sales(id) on delete restrict,
 contact_hmac bytea unique not null check(octet_length(contact_hmac)=32),
 approved_at timestamptz not null default now(),
 approved_by uuid references auth.users(id) on delete set null,
 verification text not null check(verification='actual_buyer_distinct_first_purchase_not_rewarded_v1')
);
alter table ap_referrals.guest_awards enable row level security;
revoke all on ap_referrals.guest_awards from public,anon,authenticated,ap_guest;

-- Recognize an unambiguous Colombian mobile format only. A number is used as
-- a negative duplicate signal, never as verification of a person's identity.
create function ap_referrals.guest_contact_key(p_phone text)
returns text language sql immutable set search_path='' as $$
 with x as(select regexp_replace($1,'[^0-9]','','g') as n)
 select case when n~'^3[0-9]{9}$' then n when n~'^573[0-9]{9}$' then right(n,10) end from x
$$;
revoke all on function ap_referrals.guest_contact_key(text) from public,anon,authenticated,ap_guest;

create function public.ap_guest_referral_approve(
 p_invite uuid,p_corroborated boolean,p_distinct boolean,p_first_unrewarded boolean
) returns text language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); i ap_referrals.invites%rowtype; g ap_referrals.guest_claims%rowtype;
 s public.sales%rowtype; contact text; inviter_contact text; contact_hash bytea;
 key_secret text; current_coupons int; review_state text;
begin
 if actor is null or not coalesce(public.is_admin(),false) then raise exception 'Sin acceso.' using errcode='42501'; end if;
 if p_corroborated is distinct from true or p_distinct is distinct from true or p_first_unrewarded is distinct from true then
   raise exception 'Completa las verificaciones antes de aprobar.' using errcode='22023';
 end if;
 select * into i from ap_referrals.invites where id=p_invite for update;
 if not found then raise exception 'Referido no disponible.' using errcode='22023'; end if;
 select * into g from ap_referrals.guest_claims where invite_id=p_invite for update;
 if not found or g.declined_at is not null or i.referred_id is not null or g.guest_actor=i.inviter_id then
   raise exception 'Referido no elegible.' using errcode='22023';
 end if;
 if exists(select 1 from ap_referrals.guest_awards a where a.invite_id=p_invite) then return 'guest_credited'; end if;
 if i.verdict is not null then raise exception 'Referido no elegible.' using errcode='22023'; end if;
 select * into s from public.sales where id=g.sale_id for update;
 -- Same server-side gate used by the review display.
 select status.state into review_state from public.ap_guest_referral_status(array[p_invite]) status;
 if review_state is distinct from 'guest_identity_review' then
   raise exception 'El pedido todavía no cumple las condiciones del bono.' using errcode='22023';
 end if;
 select ap_referrals.guest_contact_key(d.delivery_phone) into contact
   from ap_shipping_private.delivery_checkout_details d where d.sale_id=s.id;
 select ap_referrals.guest_contact_key(c.phone) into inviter_contact
   from public.customers c where c.user_id=i.inviter_id;
 if contact is null or inviter_contact is null or contact=inviter_contact then
   raise exception 'No fue posible descartar un autorreferido con los contactos disponibles.' using errcode='22023';
 end if;
 -- A match on an older order (guest or registered) blocks the claim. An
 -- unmatched or changed number cannot attest that it is the first purchase.
 if exists(
   select 1 from public.sales old
   left join ap_shipping_private.delivery_checkout_details d on d.sale_id=old.id
   left join public.customers c on c.id=old.customer_id
   where (old.sale_date,old.id)<(s.sale_date,s.id) and old.status not in ('cancelled','canceled')
     and (ap_referrals.guest_contact_key(d.delivery_phone)=contact
          or ap_referrals.guest_contact_key(c.phone)=contact)
 ) then raise exception 'El contacto coincide con una compra anterior. No se aplicó el bono.' using errcode='22023'; end if;
 select v.decrypted_secret into key_secret from vault.decrypted_secrets v where v.name='ap_guest_referral_contact_hmac_v1';
 if key_secret is null or length(key_secret)<>64 then raise exception 'No está disponible la validación de duplicados.' using errcode='22023'; end if;
 contact_hash:=extensions.hmac(contact,key_secret,'sha256');

 -- Same wallet lock, cap and invite verdict as the registered flow. Existing
 -- redemption already applies 10% and uses at most one coupon per purchase.
 select w.coupons into current_coupons from ap_referrals.wallets w where w.inviter_id=i.inviter_id for update;
 if current_coupons is null then raise exception 'El saldo de bonos no está disponible.' using errcode='22023'; end if;
 if current_coupons>=10 then
   update ap_referrals.invites set first_sale_id=s.id,verdict='cap_reached',decided_at=now(),reviewed_by=actor where id=p_invite;
   return 'guest_cap_reached';
 end if;
 insert into ap_referrals.guest_awards(invite_id,sale_id,contact_hmac,approved_by,verification)
 values(p_invite,s.id,contact_hash,actor,'actual_buyer_distinct_first_purchase_not_rewarded_v1')
 on conflict do nothing;
 if not found then raise exception 'Esta compra o contacto ya está asociado a un bono.' using errcode='22023'; end if;
 update ap_referrals.invites set first_sale_id=s.id,verdict='credited',decided_at=now(),reviewed_by=actor where id=p_invite;
 update ap_referrals.wallets set coupons=coupons+1 where inviter_id=i.inviter_id;
 return 'guest_credited';
end $$;
revoke all on function public.ap_guest_referral_approve(uuid,boolean,boolean,boolean) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_referral_approve(uuid,boolean,boolean,boolean) to authenticated;
commit;
