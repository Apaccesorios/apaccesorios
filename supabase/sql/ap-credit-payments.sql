-- Credit-installment payments; does not change balances or enroll devices during migration.
begin;
create schema ap_credit_private;
revoke all on schema ap_credit_private from public, anon, authenticated;
grant usage on schema ap_credit_private to authenticated;
alter table public.payment_submissions add column target_installment_id uuid
  references public.installments(id) on delete set null;
create index ap_credit_installments_due_idx on public.installments(due_date)
  where paid_amount<amount;
create index ap_credit_pending_proof_idx on public.payment_submissions(customer_id)
  where status='pending';
create unique index ap_credit_one_proof_per_upload on public.payment_submissions(proof_path)
  where target_installment_id is not null;

create function ap_credit_private.submit_proof(p_method uuid,p_reference text,p_path text,p_expected_amount numeric,p_installment uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_customer uuid; v_account public.credit_accounts%rowtype;
  v_method text; v_amount numeric; v_installment uuid; v_submission uuid;
begin
  if v_user is null or public.is_admin() then raise exception 'Debes ingresar como cliente.'; end if;
  select c.id into v_customer from public.customers c where c.user_id=v_user;
  select * into v_account from public.credit_accounts a
    where a.customer_id=v_customer for update;
  if not found or v_account.account_status<>'active' then raise exception 'Tu cuenta de crédito no está activa.'; end if;
  if exists(select 1 from public.payment_submissions s where s.customer_id=v_customer and s.status='pending') then
    raise exception 'Ya tienes un comprobante pendiente de revisión.';
  end if;
  select i.id,i.amount-i.paid_amount into v_installment,v_amount
    from public.installments i join public.credits c on c.id=i.credit_id
    where c.customer_id=v_customer and i.paid_amount<i.amount
    order by i.due_date,i.installment_number,c.created_at,i.id limit 1;
  if v_amount is null or v_amount>v_account.used_balance then raise exception 'No hay una cuota disponible para pagar.'; end if;
  if p_expected_amount is distinct from v_amount or p_installment is distinct from v_installment then raise exception 'La cuota cambió. Actualiza antes de enviar el comprobante.'; end if;
  if p_path is null or p_path !~ ('^'||v_user::text||'/cuotas/[0-9a-f-]{36}[.](jpg|png|webp)$') then
    raise exception 'La ruta del comprobante no es válida.';
  end if;
  if length(p_reference)>100 then raise exception 'La referencia debe tener máximo 100 caracteres.'; end if;
  select m.name into v_method from public.payment_methods m where m.id=p_method and m.is_active;
  if v_method is null then raise exception 'Ese medio de pago ya no está disponible.'; end if;
  if exists(select 1 from public.payment_submissions s where s.proof_path=p_path) then
    raise exception 'Esta foto ya se usó en otro comprobante. Sube la de esta transferencia.';
  end if;
  v_submission := public.cliente_enviar_comprobante_pago(v_amount,v_method,p_reference,p_path);
  update public.payment_submissions set target_installment_id=v_installment where id=v_submission;
  return v_submission;
end
$$;
revoke all on function ap_credit_private.submit_proof(uuid,text,text,numeric,uuid) from public,anon;
grant execute on function ap_credit_private.submit_proof(uuid,text,text,numeric,uuid) to authenticated;
create function public.ap_cliente_registrar_cuota(p_method uuid,p_reference text,p_path text,p_expected_amount numeric,p_installment uuid)
returns uuid language sql set search_path='' as $$
  select ap_credit_private.submit_proof($1,$2,$3,$4,$5)
$$;
revoke all on function public.ap_cliente_registrar_cuota(uuid,text,text,numeric,uuid) from public,anon;
grant execute on function public.ap_cliente_registrar_cuota(uuid,text,text,numeric,uuid) to authenticated;
revoke execute on function public.cliente_enviar_comprobante_pago(numeric,text,text,text) from public,anon,authenticated;

create function ap_credit_private.approve_proof(p_id uuid,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_proof public.payment_submissions%rowtype; v_amount numeric; v_installment uuid;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'No tienes permisos para verificar pagos.'; end if;
  if length(p_note)>500 then raise exception 'La observación debe tener máximo 500 caracteres.'; end if;
  select * into v_proof from public.payment_submissions s where s.id=p_id for update;
  if not found or v_proof.status<>'pending' then raise exception 'El comprobante ya fue revisado o no existe.'; end if;
  perform 1 from public.credit_accounts a
    where a.id=v_proof.credit_account_id and a.customer_id=v_proof.customer_id for update;
  if not found then raise exception 'No se encontró el cupo del cliente.'; end if;
  select i.id,i.amount-i.paid_amount into v_installment,v_amount
    from public.installments i join public.credits c on c.id=i.credit_id
    where c.customer_id=v_proof.customer_id and i.paid_amount<i.amount
    order by i.due_date,i.installment_number,c.created_at,i.id limit 1;
  if v_amount is distinct from v_proof.amount or v_installment is null or v_installment is distinct from v_proof.target_installment_id then
    raise exception 'La cuota cambió. Revisa el comprobante antes de decidir.';
  end if;
  return public.admin_verificar_comprobante_pago(p_id,nullif(btrim(p_note),''));
end
$$;
revoke all on function ap_credit_private.approve_proof(uuid,text) from public,anon;
grant execute on function ap_credit_private.approve_proof(uuid,text) to authenticated;
create function public.ap_admin_verificar_cuota(p_id uuid,p_note text)
returns jsonb language sql set search_path='' as $$
  select ap_credit_private.approve_proof($1,$2)
$$;
revoke all on function public.ap_admin_verificar_cuota(uuid,text) from public,anon;
grant execute on function public.ap_admin_verificar_cuota(uuid,text) to authenticated;
revoke execute on function public.admin_verificar_comprobante_pago(uuid,text) from public,anon,authenticated;

-- Only the two tables needed by the app, their existing RLS remains in force.
do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='credit_accounts') then
    alter publication supabase_realtime add table public.credit_accounts;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='payment_submissions') then
    alter publication supabase_realtime add table public.payment_submissions;
  end if;
end $$;

-- Deliver only reminders and payment outcomes to customers. Do not switch on business-wide alerts.
alter table ap_push_private.settings add column credit_payments_enabled boolean not null default false;

create function ap_push_private.credit_job_allowed(event_key text, target_audience text, role_name text)
returns boolean language sql immutable set search_path='' as $$
  select $2='customer' and $3='customer' and
    ($1 like 'creditdue:%' or $1 like 'creditreceipt:%')
$$;
revoke all on function ap_push_private.credit_job_allowed(text,text,text) from public,anon,authenticated;
grant execute on function ap_push_private.credit_job_allowed(text,text,text) to service_role;

create function ap_push_private.emit_credit_payment(p_key text,p_customer uuid,p_message text)
returns void language sql set search_path='' as $$
  insert into ap_push_private.jobs(device_id,event_key,audience,message)
  select d.id,$1,'customer',$3 from public.customers c
    join public.ap_push_devices d on d.user_id=c.user_id
    join public.profiles p on p.id=d.user_id
    cross join ap_push_private.settings cfg
  where c.id=$2 and cfg.singleton and cfg.credit_payments_enabled
    and ap_push_private.credit_job_allowed($1,'customer',p.role)
  on conflict(device_id,event_key) do nothing
$$;
revoke all on function ap_push_private.emit_credit_payment(text,uuid,text) from public,anon,authenticated;

create or replace function public.ap_push_claim()
returns table(id uuid,lease_id uuid,device_id uuid,endpoint text,p256dh text,auth_key text,message text,tries integer)
language sql set search_path='' as $$
  with picked as (
    select j.id from ap_push_private.jobs j
      join public.ap_push_devices d on d.id=j.device_id
      left join public.profiles p on p.id=d.user_id
    where j.finished_at is null and j.ready_at<=now() and j.tries<4
      and j.created_at>=now()-interval '1 day'
      and j.audience<>'test' and j.audience=p.role and exists (
        select 1 from ap_push_private.settings cfg where cfg.singleton and
          (cfg.business_enabled or (cfg.owner_enabled and j.audience='admin' and cfg.owner_recipient=d.user_id)
           or (cfg.credit_payments_enabled and ap_push_private.credit_job_allowed(j.event_key,j.audience,p.role))))
    order by j.ready_at,j.created_at limit 25 for update of j skip locked
  ), claimed as (
    update ap_push_private.jobs j set lease_id=gen_random_uuid(),ready_at=now()+interval '2 minutes',tries=j.tries+1
    from picked where picked.id=j.id returning j.*
  )
  select j.id,j.lease_id,j.device_id,d.endpoint,d.p256dh,d.auth_key,j.message,j.tries
    from claimed j join public.ap_push_devices d on d.id=j.device_id
$$;
revoke all on function public.ap_push_claim() from public,anon,authenticated;
grant execute on function public.ap_push_claim() to service_role;

create or replace function ap_push_private.nudge()
returns void language plpgsql security definer set search_path='' as $$
declare target text; dispatch_token text;
begin
  select cfg.dispatch_url into target from ap_push_private.settings cfg where cfg.singleton;
  if target is null then return; end if;
  if not exists (
    select 1 from ap_push_private.jobs j join public.ap_push_devices d on d.id=j.device_id
    join public.profiles p on p.id=d.user_id cross join ap_push_private.settings cfg
    where cfg.singleton and j.audience=p.role and j.audience<>'test' and
     ((cfg.owner_enabled and j.audience='admin' and d.user_id=cfg.owner_recipient)
        or (cfg.credit_payments_enabled and ap_push_private.credit_job_allowed(j.event_key,j.audience,p.role)))
      and j.finished_at is null and j.ready_at<=now() and j.tries<4 and j.created_at>=now()-interval '1 day'
  ) then return; end if;
  select decrypted_secret into dispatch_token from vault.decrypted_secrets where name='ap_push_dispatch_v1';
  if dispatch_token is null then return; end if;
  perform net.http_post(url:=target,body:='{}'::jsonb,
    headers:=jsonb_build_object('Content-Type','application/json','x-ap-push-tick',dispatch_token),
    timeout_milliseconds:=12000);
exception when others then
  raise warning 'No se pudo despertar el envío de avisos AP (%).', sqlstate;
end
$$;

create function ap_push_private.credit_receipt()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.status is distinct from new.status and new.status in ('verified','rejected')
    and not (select business_enabled from ap_push_private.settings where singleton) then
    perform ap_push_private.emit_credit_payment('creditreceipt:'||new.id||':'||new.status,new.customer_id,
      case new.status when 'verified' then 'Confirmamos tu pago. Consulta tu cupo disponible en Mis créditos.'
                      else 'Revisa el resultado de tu comprobante en Mis créditos.' end);
    perform ap_push_private.nudge();
  end if;
  return new;
exception when others then
  raise warning 'No se pudo crear un aviso de pago (%).',sqlstate;
  return new;
end
$$;
revoke all on function ap_push_private.credit_receipt() from public,anon,authenticated;
create trigger ap_credit_receipt_notice after update of status on public.payment_submissions
for each row execute function ap_push_private.credit_receipt();

create function ap_push_private.credit_due_reminders()
returns void language plpgsql security definer set search_path='' as $$
declare v_date date:=(now() at time zone 'America/Bogota')::date+2; v_due record;
begin
  if not coalesce((select credit_payments_enabled from ap_push_private.settings where singleton),false) then return; end if;
  for v_due in
    select c.customer_id,i.due_date,count(*) as due_count
      from public.installments i join public.credits c on c.id=i.credit_id
      join public.credit_accounts a on a.customer_id=c.customer_id
      where i.due_date=v_date and i.paid_amount<i.amount and i.status in ('pending','partial','overdue')
        and a.account_status='active'
        and not exists(select 1 from public.payment_submissions s where s.customer_id=c.customer_id and s.target_installment_id=i.id and s.status='pending')
      group by c.customer_id,i.due_date
  loop
    perform ap_push_private.emit_credit_payment('creditdue:'||v_due.customer_id||':'||v_due.due_date,v_due.customer_id,
      case when v_due.due_count=1 then 'Una cuota vence el ' else 'Tienes cuotas que vencen el ' end
       ||to_char(v_due.due_date,'DD/MM/YYYY')||'. Consulta cómo pagar en Mis créditos.');
  end loop;
  perform ap_push_private.nudge();
end
$$;
revoke all on function ap_push_private.credit_due_reminders() from public,anon,authenticated;
-- Bogotá is UTC−05:00 year-round; run at 09:00 local, never on the due date.
select cron.schedule('ap_credit_due_reminder_d2_v1','0 14 * * *','select ap_push_private.credit_due_reminders()');
commit;
