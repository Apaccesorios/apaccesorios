-- Owner-only operational notices. Installs disabled; no backfill or checkout changes.
begin;
-- The server-side claimant needs role, not customer or profile details.
grant select (id, role) on public.profiles to service_role;
alter table ap_push_private.settings
  add column owner_enabled boolean not null default false,
  add column owner_recipient uuid references auth.users(id) on delete set null,
  add column dispatch_url text;

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;
revoke usage on schema net,cron from public,anon,authenticated;
revoke all on all functions in schema net,cron from public,anon,authenticated;
revoke all on all tables in schema net,cron from public,anon,authenticated;

select vault.create_secret(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),
  'ap_push_dispatch_v1','Secreto interno de disparo AP ACCESORIOS')
where not exists(select 1 from vault.secrets where name='ap_push_dispatch_v1');

create function ap_push_private.verify_dispatch(token text)
returns boolean language sql security definer set search_path = '' as $$
  select coalesce(length($1)=64 and exists (
    select 1 from vault.decrypted_secrets where name='ap_push_dispatch_v1'
      and pg_catalog.sha256(convert_to(decrypted_secret,'UTF8')) = pg_catalog.sha256(convert_to($1,'UTF8'))
  ),false)
$$;
revoke all on function ap_push_private.verify_dispatch(text) from public,anon,authenticated;
grant execute on function ap_push_private.verify_dispatch(text) to service_role;
create function public.ap_push_verify_dispatch(token text)
returns boolean language sql set search_path = '' as $$
  select ap_push_private.verify_dispatch($1)
$$;
revoke all on function public.ap_push_verify_dispatch(text) from public,anon,authenticated;
grant execute on function public.ap_push_verify_dispatch(text) to service_role;

create function ap_push_private.nudge()
returns void language plpgsql security definer set search_path = '' as $$
declare target text; recipient uuid; dispatch_token text;
begin
  select cfg.dispatch_url,cfg.owner_recipient into target,recipient
  from ap_push_private.settings cfg where cfg.singleton and cfg.owner_enabled;
  if target is null or recipient is null then return; end if;
  if not exists (
    select 1 from ap_push_private.jobs j join public.ap_push_devices d on d.id=j.device_id
    join public.profiles p on p.id=d.user_id
    where d.user_id=recipient and p.role='admin' and j.audience='admin'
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
revoke all on function ap_push_private.nudge() from public,anon,authenticated;
create function ap_push_private.nudge_on_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.audience='admin' then perform ap_push_private.nudge(); end if;
  return new;
end
$$;
revoke all on function ap_push_private.nudge_on_insert() from public,anon,authenticated;
create trigger ap_push_dispatch_after_enqueue after insert on ap_push_private.jobs
for each row execute function ap_push_private.nudge_on_insert();

create or replace function ap_push_private.emit(event_key text, target_audience text, target_customer uuid, message text)
returns void language sql set search_path = '' as $$
  insert into ap_push_private.jobs(device_id,event_key,audience,message)
  select d.id, $1, $2, $4
  from public.ap_push_devices d join public.profiles p on p.id=d.user_id
  cross join ap_push_private.settings cfg
  where cfg.singleton and (($2='admin' and p.role='admin' and
         (cfg.business_enabled or (cfg.owner_enabled and cfg.owner_recipient=d.user_id))) or
         ($2='customer' and cfg.business_enabled and p.role='customer' and exists
          (select 1 from public.customers c where c.id=$3 and c.user_id=d.user_id)))
  on conflict (device_id,event_key) do nothing
$$;
create or replace function ap_push_private.events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s text; audience text; msg text; customer uuid; k text;
begin
  if not (select business_enabled or owner_enabled from ap_push_private.settings where singleton) then return new; end if;
  if tg_table_schema='auth' and tg_table_name='users' then
    if new.email_confirmed_at is not null then
      if tg_op='UPDATE' then
        if old.email_confirmed_at is not null then return new; end if;
      end if;
      perform ap_push_private.emit('account:'||new.id,'admin',null,'Se confirmó una cuenta nueva.');
    end if;
    return new;
  end if;
  s := new.status; customer := new.customer_id;
  if tg_op='UPDATE' then
    if old.status is not distinct from s then return new; end if;
  end if;
  k := tg_table_name||':'||new.id||':'||s;
  if tg_table_name='sales' then
    if tg_op='INSERT' and s='pending' then
      perform ap_push_private.emit(k,'admin',null,'Hay un pedido nuevo pendiente de aprobación.');
    elsif tg_op='UPDATE' then
      case s
        when 'confirmed' then msg := 'Tu pedido fue confirmado.';
        when 'preparing' then msg := 'Tu pedido está en preparación.';
        when 'shipped' then msg := 'Tu pedido fue despachado.';
        when 'cancelled' then
          msg := 'Tu pedido fue cancelado.';
          perform ap_push_private.emit(k,'admin',null,'Se canceló un pedido. Revisa el panel.');
        when 'delivered' then
          perform ap_push_private.emit(k,'admin',null,'Un cliente confirmó la entrega de un pedido.');
        else null;
      end case;
      if s='preparing' then
        perform ap_push_private.emit(k,'admin',null,'Tienes un pedido en preparación pendiente de despacho.');
      end if;
      if msg is not null then perform ap_push_private.emit(k,'customer',customer,msg); end if;
    end if;
  elsif tg_table_name='credit_applications' then
    if s='pending' then
      perform ap_push_private.emit(k,'admin',null,'Hay una solicitud de crédito por revisar.');
    elsif tg_op='UPDATE' and s in ('approved','rejected','correction_required') then
      perform ap_push_private.emit(k,'customer',customer,'Hay una actualización en tu solicitud de crédito.');
    end if;
  elsif tg_table_name in ('sale_payment_proofs','payment_submissions') then
    -- Sales proof pending is covered by the new-order notice; only pending
    -- credit installment proofs need a separate reminder.
    if s='pending' and tg_table_name='payment_submissions' then
      perform ap_push_private.emit(k,'admin',null,'Hay un comprobante de pago por revisar.');
    elsif tg_op='UPDATE' and s in ('approved','rejected','verified') then
      perform ap_push_private.emit(k,'customer',customer,'Hay una actualización en tu comprobante de pago.');
    end if;
  end if;
  return new;
exception when others then
  -- The delivery subsystem must not interrupt purchases or signups.
  raise warning 'No se pudo crear un aviso AP (%).', sqlstate;
  return new;
end
$$;
create or replace function public.ap_push_claim()
returns table(id uuid,lease_id uuid,device_id uuid,endpoint text,p256dh text,auth_key text,message text,tries integer)
language sql set search_path = '' as $$
  with picked as (
    select j.id
    from ap_push_private.jobs j
    join public.ap_push_devices d on d.id=j.device_id
    left join public.profiles p on p.id=d.user_id
    where j.finished_at is null and j.ready_at<=now() and j.tries<4
      and j.created_at>=now()-interval '1 day'
      and (j.audience<>'test' and j.audience=p.role and exists (
          select 1 from ap_push_private.settings cfg where cfg.singleton and
            (cfg.business_enabled or (cfg.owner_enabled and j.audience='admin' and cfg.owner_recipient=d.user_id))))
    order by j.ready_at,j.created_at
    limit 25 for update of j skip locked
  ), claimed as (
    update ap_push_private.jobs j set lease_id=gen_random_uuid(),ready_at=now()+interval '2 minutes',tries=j.tries+1
    from picked where picked.id=j.id returning j.*
  )
  select j.id,j.lease_id,j.device_id,d.endpoint,d.p256dh,d.auth_key,j.message,j.tries
  from claimed j join public.ap_push_devices d on d.id=j.device_id
$$;
select cron.schedule('ap_push_owner_retries_v1','* * * * *','select ap_push_private.nudge()');
commit;
