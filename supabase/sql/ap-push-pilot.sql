-- Install in staging first. Installing this script never enables business pushes.
begin;
create schema if not exists ap_push_private;
revoke all on schema ap_push_private from public, anon, authenticated;
grant usage on schema ap_push_private to service_role;

create table public.ap_push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique check (length(endpoint) between 20 and 2048),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_key text not null check (auth_key ~ '^[A-Za-z0-9_-]{22}$')
);
create index ap_push_devices_owner on public.ap_push_devices(user_id);
alter table public.ap_push_devices enable row level security;
revoke all on public.ap_push_devices from public, anon, authenticated;
grant select, delete on public.ap_push_devices to authenticated;
grant insert(endpoint,p256dh,auth_key),update(p256dh,auth_key) on public.ap_push_devices to authenticated;
grant select,delete on public.ap_push_devices to service_role;
create policy ap_read_device on public.ap_push_devices for select to authenticated using ((select auth.uid()) = user_id);
create policy ap_add_device on public.ap_push_devices for insert to authenticated with check ((select auth.uid()) = user_id);
create policy ap_update_device on public.ap_push_devices for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy ap_delete_device on public.ap_push_devices for delete to authenticated using ((select auth.uid()) = user_id);

create table ap_push_private.settings (
  singleton boolean primary key check(singleton),
  business_enabled boolean not null default false
);
insert into ap_push_private.settings(singleton) values (true);
create table ap_push_private.test_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_test timestamptz
);
create table ap_push_private.jobs (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.ap_push_devices(id) on delete cascade,
  event_key text not null,
  audience text not null check (audience in ('admin','customer','test')),
  message text not null,
  created_at timestamptz not null default now(),
  ready_at timestamptz not null default now(),
  lease_id uuid,
  tries integer not null default 0,
  finished_at timestamptz,
  unique(device_id,event_key)
);
alter table ap_push_private.settings enable row level security;
alter table ap_push_private.test_users enable row level security;
alter table ap_push_private.jobs enable row level security;
create index ap_push_jobs_ready on ap_push_private.jobs (ready_at, created_at) where finished_at is null;
grant select on ap_push_private.settings to service_role;
grant select, update on ap_push_private.test_users to service_role;
grant select,insert,update,delete on ap_push_private.jobs to service_role;

create function ap_push_private.emit(event_key text, target_audience text, target_customer uuid, message text)
returns void language sql set search_path = '' as $$
  insert into ap_push_private.jobs(device_id,event_key,audience,message)
  select d.id, $1, $2, $4
  from public.ap_push_devices d join public.profiles p on p.id=d.user_id
  where (select business_enabled from ap_push_private.settings where singleton)
    and (($2='admin' and p.role='admin') or
         ($2='customer' and p.role='customer' and exists
          (select 1 from public.customers c where c.id=$3 and c.user_id=d.user_id)))
  on conflict (device_id,event_key) do nothing
$$;

create function ap_push_private.events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s text; audience text; msg text; customer uuid; k text;
begin
  if not (select business_enabled from ap_push_private.settings where singleton) then return new; end if;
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
        when 'cancelled' then msg := 'Tu pedido fue cancelado.';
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
revoke all on function ap_push_private.emit(text,text,uuid,text) from public,anon,authenticated;
revoke all on function ap_push_private.events() from public,anon,authenticated;
create trigger ap_push_signup after insert or update of email_confirmed_at on auth.users for each row execute function ap_push_private.events();
create trigger ap_push_sales after insert or update of status on public.sales for each row execute function ap_push_private.events();
create trigger ap_push_credit after insert or update of status on public.credit_applications for each row execute function ap_push_private.events();
create trigger ap_push_checkout_proof after update of status on public.sale_payment_proofs for each row execute function ap_push_private.events();
create trigger ap_push_credit_proof after insert or update of status on public.payment_submissions for each row execute function ap_push_private.events();

-- Secrets are generated in the Edge runtime and encrypted here, not pasted into SQL.
create function ap_push_private.pilot_vapid(new_public text, new_private text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare kp text; ks text;
begin
  perform pg_advisory_xact_lock(682019405);
  select decrypted_secret into kp from vault.decrypted_secrets where name='ap_push_vapid_public_v1';
  select decrypted_secret into ks from vault.decrypted_secrets where name='ap_push_vapid_private_v1';
  if kp is null and ks is null and new_public ~ '^[A-Za-z0-9_-]{87}$' and new_private ~ '^[A-Za-z0-9_-]{43}$' then
    perform vault.create_secret(new_public,'ap_push_vapid_public_v1','Clave pública Web Push de AP ACCESORIOS');
    perform vault.create_secret(new_private,'ap_push_vapid_private_v1','Clave privada Web Push de AP ACCESORIOS');
    kp:=new_public; ks:=new_private;
  end if;
  return jsonb_build_object('public_key',kp,'private_key',ks);
end
$$;
revoke all on function ap_push_private.pilot_vapid(text,text) from public,anon,authenticated;
grant execute on function ap_push_private.pilot_vapid(text,text) to service_role;
create function public.ap_push_vapid(new_public text default null,new_private text default null)
returns jsonb language sql set search_path = '' as $$
  select ap_push_private.pilot_vapid(new_public,new_private)
$$;

create function public.ap_push_config_state(target_user uuid)
returns jsonb language sql set search_path = '' as $$
  select jsonb_build_object(
    'business_enabled',coalesce((select business_enabled from ap_push_private.settings where singleton),false),
    'tester',exists(select 1 from ap_push_private.test_users where user_id=target_user)
  )
$$;

create function public.ap_push_test(target_user uuid, target_endpoint text)
returns boolean language plpgsql set search_path = '' as $$
declare target_device uuid;
begin
  select d.id into target_device from public.ap_push_devices d
  where d.user_id=target_user and d.endpoint=target_endpoint;
  if target_device is null then return false; end if;
  update ap_push_private.test_users set last_test=now()
  where user_id=target_user and (last_test is null or last_test < now()-interval '1 minute');
  if not found then return false; end if;
  insert into ap_push_private.jobs(device_id,event_key,audience,message)
  values (target_device,'test:'||gen_random_uuid(),'test','Esta es una notificación de prueba de AP ACCESORIOS.');
  return true;
end
$$;

-- Lease only the just-requested pilot message for this exact device and account.
create function public.ap_push_claim_test(target_user uuid,target_endpoint text)
returns table(id uuid,lease_id uuid,device_id uuid,endpoint text,p256dh text,auth_key text,message text,tries integer)
language sql set search_path = '' as $$
  with picked as (
    select j.id from ap_push_private.jobs j
    join public.ap_push_devices d on d.id=j.device_id
    join ap_push_private.test_users t on t.user_id=d.user_id
    where d.user_id=target_user and d.endpoint=target_endpoint
      and j.audience='test' and j.finished_at is null and j.ready_at<=now()
      and j.created_at>=now()-interval '1 minute' and j.tries=0
    order by j.created_at desc limit 1 for update of j skip locked
  ), claimed as (
    update ap_push_private.jobs j set lease_id=gen_random_uuid(),ready_at=now()+interval '2 minutes',tries=j.tries+1
    from picked where picked.id=j.id returning j.*
  )
  select j.id,j.lease_id,j.device_id,d.endpoint,d.p256dh,d.auth_key,j.message,j.tries
  from claimed j join public.ap_push_devices d on d.id=j.device_id
$$;

create function public.ap_push_claim()
returns table(id uuid,lease_id uuid,device_id uuid,endpoint text,p256dh text,auth_key text,message text,tries integer)
language sql set search_path = '' as $$
  with picked as (
    select j.id
    from ap_push_private.jobs j
    join public.ap_push_devices d on d.id=j.device_id
    left join public.profiles p on p.id=d.user_id
    where j.finished_at is null and j.ready_at<=now() and j.tries<4
      and j.created_at>=now()-interval '1 day'
      and ((j.audience='test' and exists(select 1 from ap_push_private.test_users t where t.user_id=d.user_id))
        or (j.audience=p.role and (select business_enabled from ap_push_private.settings where singleton)))
    order by j.ready_at,j.created_at
    limit 25 for update of j skip locked
  ), claimed as (
    update ap_push_private.jobs j set lease_id=gen_random_uuid(),ready_at=now()+interval '2 minutes',tries=j.tries+1
    from picked where picked.id=j.id returning j.*
  )
  select j.id,j.lease_id,j.device_id,d.endpoint,d.p256dh,d.auth_key,j.message,j.tries
  from claimed j join public.ap_push_devices d on d.id=j.device_id
$$;

create function public.ap_push_finish(job uuid, lease uuid, result text)
returns void language plpgsql set search_path = '' as $$
begin
  if result='gone' then
    delete from public.ap_push_devices d
    using ap_push_private.jobs j
    where j.id=job and j.lease_id=lease and j.finished_at is null and d.id=j.device_id;
  elsif result in ('sent','drop','retry') then
    update ap_push_private.jobs j
    set finished_at=case when result<>'retry' or j.tries>=4 then now() else null end,
        ready_at=now()+make_interval(mins => j.tries*j.tries),
        lease_id=null
    where j.id=job and j.lease_id=lease and j.finished_at is null;
  end if;
end
$$;

create function public.ap_push_prune()
returns void language sql set search_path = '' as $$
  delete from ap_push_private.jobs where created_at < now()-interval '2 days';
$$;

revoke all on function public.ap_push_vapid(text,text),public.ap_push_claim_test(uuid,text),public.ap_push_config_state(uuid),public.ap_push_test(uuid,text),public.ap_push_claim(),public.ap_push_finish(uuid,uuid,text),public.ap_push_prune() from public,anon,authenticated;
grant execute on function public.ap_push_vapid(text,text),public.ap_push_claim_test(uuid,text),public.ap_push_config_state(uuid),public.ap_push_test(uuid,text),public.ap_push_claim(),public.ap_push_finish(uuid,uuid,text),public.ap_push_prune() to service_role;
commit;
