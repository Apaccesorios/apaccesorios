create schema ap_manual_credit_private;
revoke all on schema ap_manual_credit_private from public,anon,authenticated,ap_guest;

create table ap_manual_credit_private.audit (
  movement_id uuid primary key references public.credit_movements(id) on delete restrict,
  customer_id uuid not null references public.customers(id) on delete restrict,
  account_id uuid not null references public.credit_accounts(id) on delete restrict,
  actor_id uuid not null references auth.users(id),
  approved_before numeric(12,2) not null check(approved_before>=0),
  approved_after numeric(12,2) not null check(approved_after>approved_before),
  used_at_change numeric(12,2) not null check(used_at_change>=0 and used_at_change<=approved_before),
  reason text not null check(char_length(reason) between 3 and 300),
  created_account boolean not null,
  created_at timestamptz not null default now()
);
alter table ap_manual_credit_private.audit enable row level security;
revoke all on ap_manual_credit_private.audit from public,anon,authenticated,ap_guest;

create function public.ap_admin_establecer_cupo_manual(
  p_customer_id uuid,p_available numeric,p_reason text
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); reason_text text;
 account public.credit_accounts%rowtype;
 previous_limit numeric; target_limit numeric; movement uuid;
 created boolean:=false; changed boolean:=false;
begin
 if actor is null or not coalesce(public.is_admin(),false) then
   raise exception 'Sin acceso.' using errcode='42501';
 end if;
 if p_customer_id is null or p_available is null or p_available<=0
    or p_available>9999999999.99 or p_available<>round(p_available,2) then
   raise exception 'Escribe un cupo disponible positivo en pesos, con máximo dos decimales.' using errcode='22023';
 end if;
 if p_reason is null or char_length(p_reason)>1000 then
   raise exception 'Escribe un motivo de 3 a 300 caracteres.' using errcode='22023';
 end if;
 reason_text:=regexp_replace(p_reason,'^[[:space:]]+|[[:space:]]+$','','g');
 if char_length(reason_text) not between 3 and 300 or reason_text ~ '[[:cntrl:]<>]' then
   raise exception 'Escribe un motivo en texto simple, de 3 a 300 caracteres.' using errcode='22023';
 end if;
 perform 1 from public.customers c join public.profiles p on p.id=c.user_id
    join auth.users u on u.id=c.user_id
 where c.id=p_customer_id and p.role='customer' and u.is_anonymous is not true
   and u.email_confirmed_at is not null for no key update of c;
 if not found then
   raise exception 'Selecciona un cliente registrado con correo confirmado.' using errcode='22023';
 end if;

 select * into account from public.credit_accounts a where a.customer_id=p_customer_id for update;
 if not found then
   insert into public.credit_accounts(customer_id,approved_limit,used_balance,total_verified_payments,account_status)
    values(p_customer_id,p_available,0,0,'active')
    on conflict(customer_id) do nothing returning * into account;
   if found then
     created:=true;
     changed:=true;
     previous_limit:=0;
   else
     select * into account from public.credit_accounts a where a.customer_id=p_customer_id for update;
     if not found then
       raise exception 'No se pudo confirmar la cuenta. Vuelve a intentarlo.' using errcode='40001';
     end if;
   end if;
 end if;

 if not created then
   if account.account_status is distinct from 'active' then
     raise exception 'La cuenta no está activa. Esta acción no levanta suspensiones ni rechazos.' using errcode='22023';
   end if;
   previous_limit:=account.approved_limit;
   target_limit:=account.used_balance+p_available;
   if target_limit>9999999999.99 then
     raise exception 'El saldo utilizado y el cupo solicitado superan el máximo admitido.' using errcode='22023';
   end if;
   if target_limit<previous_limit then
     raise exception 'La asignación manual no reduce un cupo ya aprobado.' using errcode='22023';
   end if;
   if target_limit>previous_limit then
     update public.credit_accounts a set approved_limit=target_limit,updated_at=now()
       where a.id=account.id returning * into account;
     changed:=true;
   end if;
 end if;

 if changed then
   insert into public.credit_movements(customer_id,credit_account_id,movement_type,amount,description,created_by)
    values(p_customer_id,account.id,'adjustment',account.approved_limit-previous_limit,
     case when created then 'Asignación administrativa inicial de cupo.'
          else 'Aumento administrativo de cupo disponible.' end,actor)
    returning id into movement;
   insert into ap_manual_credit_private.audit
    (movement_id,customer_id,account_id,actor_id,approved_before,approved_after,used_at_change,reason,created_account)
   values(movement,p_customer_id,account.id,actor,previous_limit,account.approved_limit,account.used_balance,reason_text,created);
 end if;

 return jsonb_build_object('account_id',account.id,'approved_limit',account.approved_limit,
   'used_balance',account.used_balance,'available_balance',account.available_balance,
   'account_status',account.account_status,'previous_limit',previous_limit,'created',created,'changed',changed);
end $$;
revoke all on function public.ap_admin_establecer_cupo_manual(uuid,numeric,text) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_admin_establecer_cupo_manual(uuid,numeric,text) to authenticated;
