-- Allow paying the current installment, advancing later installments, or clearing the debt.
-- Existing receipts, authorization, dates, ledger allocation and notification rules are preserved.
begin;
-- The caller locks the owning credit account first.
create function ap_credit_private.payment_window(p_customer uuid)
returns table(first_installment uuid,minimum_amount numeric,total_debt numeric)
language sql stable set search_path='' as $$
  select due.id,due.remaining,due.debt
  from (
    select i.id,i.due_date,i.installment_number,c.created_at,
      i.amount-i.paid_amount as remaining,
      sum(i.amount-i.paid_amount) over () as debt
    from public.installments i join public.credits c on c.id=i.credit_id
    where c.customer_id=$1 and i.paid_amount<i.amount
  ) as due
  order by due.due_date,due.installment_number,due.created_at,due.id limit 1
$$;
revoke all on function ap_credit_private.payment_window(uuid) from public,anon,authenticated;

create or replace function ap_credit_private.submit_proof(p_method uuid,p_reference text,p_path text,p_expected_amount numeric,p_installment uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_customer uuid; v_account public.credit_accounts%rowtype;
  v_method text; v_minimum numeric; v_debt numeric; v_installment uuid; v_submission uuid;
begin
  if v_user is null or public.is_admin() then raise exception 'Debes ingresar como cliente.'; end if;
  select c.id into v_customer from public.customers c where c.user_id=v_user;
  select * into v_account from public.credit_accounts a
    where a.customer_id=v_customer for update;
  if not found or v_account.account_status<>'active' then raise exception 'Tu cuenta de crédito no está activa.'; end if;
  if exists(select 1 from public.payment_submissions s where s.customer_id=v_customer and s.status='pending') then
    raise exception 'Ya tienes un comprobante pendiente de revisión.';
  end if;
  select first_installment,minimum_amount,total_debt into v_installment,v_minimum,v_debt
    from ap_credit_private.payment_window(v_customer);
  if v_minimum is null or v_minimum>v_account.used_balance then
    raise exception 'No hay una cuota disponible para pagar.';
  end if;
  if p_installment is distinct from v_installment then
    raise exception 'La cuota cambió. Actualiza antes de enviar el comprobante.';
  end if;
  if p_expected_amount is null or p_expected_amount< v_minimum
     or p_expected_amount>least(v_debt,v_account.used_balance)
     or p_expected_amount<>round(p_expected_amount,2) then
    raise exception 'El monto debe ser al menos el de la cuota y no superar la deuda pendiente.';
  end if;
  if p_path is null or p_path !~ ('^'||v_user::text||'/cuotas/[0-9a-f-]{36}[.](jpg|png|webp)$') then
    raise exception 'La ruta del comprobante no es válida.';
  end if;
  if length(p_reference)>100 then raise exception 'La referencia debe tener máximo 100 caracteres.'; end if;
  select m.name into v_method from public.payment_methods m where m.id=p_method and m.is_active;
  if v_method is null then raise exception 'Ese medio de pago ya no está disponible.'; end if;
  if exists(select 1 from public.payment_submissions s where s.proof_path=p_path) then
    raise exception 'Esta foto ya se usó en otro comprobante. Sube la de esta transferencia.';
  end if;
  v_submission := public.cliente_enviar_comprobante_pago(p_expected_amount,v_method,p_reference,p_path);
  update public.payment_submissions set target_installment_id=v_installment where id=v_submission;
  return v_submission;
end
$$;

create or replace function ap_credit_private.approve_proof(p_id uuid,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_proof public.payment_submissions%rowtype; v_account public.credit_accounts%rowtype; v_minimum numeric; v_debt numeric; v_installment uuid;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'No tienes permisos para verificar pagos.'; end if;
  if length(p_note)>500 then raise exception 'La observación debe tener máximo 500 caracteres.'; end if;
  select * into v_proof from public.payment_submissions s where s.id=p_id for update;
  if not found or v_proof.status<>'pending' then raise exception 'El comprobante ya fue revisado o no existe.'; end if;
  select * into v_account from public.credit_accounts a
    where a.id=v_proof.credit_account_id and a.customer_id=v_proof.customer_id for update;
  if not found then raise exception 'No se encontró el cupo del cliente.'; end if;
  select first_installment,minimum_amount,total_debt into v_installment,v_minimum,v_debt
    from ap_credit_private.payment_window(v_proof.customer_id);
  if v_minimum is null or v_installment is distinct from v_proof.target_installment_id
     or v_proof.amount<v_minimum or v_proof.amount>least(v_debt,v_account.used_balance)
     or v_proof.amount<>round(v_proof.amount,2) then
    raise exception 'La cuota cambió. Revisa el comprobante antes de decidir.';
  end if;
  return public.admin_verificar_comprobante_pago(p_id,nullif(btrim(p_note),''));
end
$$;

commit;
