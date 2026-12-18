-- Activate only the buyer's dispatch notice. Global business push remains unchanged.
do $guard$
begin
  if (select prosrc from pg_proc where oid='ap_push_private.events()'::regprocedure)
    is distinct from $baseline$
declare s text; audience text; msg text; customer uuid; k text;
begin
  if not (select business_enabled or owner_enabled from ap_push_private.settings where singleton) then return new; end if;
  if tg_table_schema='auth' and tg_table_name='users' then
    if tg_op='INSERT' then
      perform ap_push_private.emit('account:'||new.id,'admin',null,'Se registró una cuenta nueva.');
    elsif new.email_confirmed_at is not null and old.email_confirmed_at is null then
      -- Same key: confirmation is a fallback if the device was absent at registration.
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
        when 'preparing' then msg := 'Tu pedido está en proceso de envío.';
        when 'shipped' then msg := 'Tu pedido fue despachado.';
        when 'cancelled' then
          msg := 'Tu pedido fue cancelado.';
          perform ap_push_private.emit(k,'admin',null,'Se canceló un pedido. Revisa el panel.');
        when 'delivered' then
          perform ap_push_private.emit(k,'admin',null,'Un cliente confirmó la entrega de un pedido.');
        else null;
      end case;
      if s='preparing' then
        perform ap_push_private.emit(k,'admin',null,'Tienes un pedido en proceso de envío pendiente de despacho.');
      end if;
      if msg is not null then perform ap_push_private.emit(k,'customer',customer,msg); end if;
    end if;
  elsif tg_table_name='credit_applications' then
    if s='pending' then
      if tg_op='UPDATE' and old.status='correction_required' then
        -- Each real correction cycle is distinct from initial submission and previous cycles.
        perform ap_push_private.emit('credit_applications:'||new.id||':resubmitted:'||gen_random_uuid(),
          'admin',null,'Un cliente reenvió una solicitud de crédito corregida.');
      else
        perform ap_push_private.emit(k,'admin',null,'Hay una solicitud de crédito por revisar.');
      end if;
    elsif tg_op='UPDATE' and s='cancelled' then
      perform ap_push_private.emit(k,'admin',null,'Un cliente retiró su solicitud de crédito.');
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
$baseline$ then
    raise exception 'AP push baseline changed: events';
  end if;
  if (select prosrc from pg_proc where oid='ap_push_private.emit(text,text,uuid,text)'::regprocedure)
    is distinct from $baseline$
  insert into ap_push_private.jobs(device_id,event_key,audience,message)
  select d.id, $1, $2, $4
  from public.ap_push_devices d join public.profiles p on p.id=d.user_id
  cross join ap_push_private.settings cfg
  where cfg.singleton and (($2='admin' and p.role='admin' and
         (cfg.business_enabled or (cfg.owner_enabled and cfg.owner_recipient=d.user_id))) or
         ($2='customer' and cfg.business_enabled and p.role='customer' and exists
          (select 1 from public.customers c where c.id=$3 and c.user_id=d.user_id)))
  on conflict (device_id,event_key) do nothing
$baseline$ then
    raise exception 'AP push baseline changed: emit';
  end if;
  if (select prosrc from pg_proc where oid='public.ap_push_claim()'::regprocedure)
    is distinct from $baseline$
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
$baseline$ then
    raise exception 'AP push baseline changed: claim';
  end if;
  if (select prosrc from pg_proc where oid='ap_push_private.nudge()'::regprocedure)
    is distinct from $baseline$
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
$baseline$ then
    raise exception 'AP push baseline changed: nudge';
  end if;
end $guard$;

alter table ap_push_private.settings
 add column order_dispatch_enabled boolean not null default false;

create function ap_push_private.order_dispatch_job_allowed(event_key text, target_user uuid)
returns boolean language sql stable set search_path='' as $function$
  select exists (
    select 1
    from public.sales s join public.customers c on c.id=s.customer_id
    where s.id=substring($1 from '^sales:([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}):shipped$')::uuid
      and c.user_id=$2 and s.status='shipped'
  )
$function$;
revoke all on function ap_push_private.order_dispatch_job_allowed(text,uuid) from public,anon,authenticated;
grant execute on function ap_push_private.order_dispatch_job_allowed(text,uuid) to service_role;

CREATE OR REPLACE FUNCTION ap_push_private.emit(event_key text, target_audience text, target_customer uuid, message text)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  insert into ap_push_private.jobs(device_id,event_key,audience,message)
  select d.id, $1, $2, $4
  from public.ap_push_devices d join public.profiles p on p.id=d.user_id
  cross join ap_push_private.settings cfg
  where cfg.singleton and (($2='admin' and p.role='admin' and
         (cfg.business_enabled or (cfg.owner_enabled and cfg.owner_recipient=d.user_id))) or
         ($2='customer' and p.role='customer' and
           (cfg.business_enabled or
            (cfg.order_dispatch_enabled and ap_push_private.order_dispatch_job_allowed($1,d.user_id)))
           and exists
          (select 1 from public.customers c where c.id=$3 and c.user_id=d.user_id)))
  on conflict (device_id,event_key) do nothing
$function$;

CREATE OR REPLACE FUNCTION public.ap_push_claim()
 RETURNS TABLE(id uuid, lease_id uuid, device_id uuid, endpoint text, p256dh text, auth_key text, message text, tries integer)
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with picked as (
    select j.id from ap_push_private.jobs j
      join public.ap_push_devices d on d.id=j.device_id
      left join public.profiles p on p.id=d.user_id
    where j.finished_at is null and j.ready_at<=now() and j.tries<4
      and j.created_at>=now()-interval '1 day'
      and j.audience<>'test' and j.audience=p.role and exists (
        select 1 from ap_push_private.settings cfg where cfg.singleton and
          (cfg.business_enabled or (cfg.owner_enabled and j.audience='admin' and cfg.owner_recipient=d.user_id)
           or (cfg.credit_payments_enabled and ap_push_private.credit_job_allowed(j.event_key,j.audience,p.role))
           or (cfg.order_dispatch_enabled and j.audience='customer'
               and ap_push_private.order_dispatch_job_allowed(j.event_key,d.user_id))))
    order by j.ready_at,j.created_at limit 25 for update of j skip locked
  ), claimed as (
    update ap_push_private.jobs j set lease_id=gen_random_uuid(),ready_at=now()+interval '2 minutes',tries=j.tries+1
    from picked where picked.id=j.id returning j.*
  )
  select j.id,j.lease_id,j.device_id,d.endpoint,d.p256dh,d.auth_key,j.message,j.tries
    from claimed j join public.ap_push_devices d on d.id=j.device_id
$function$;

CREATE OR REPLACE FUNCTION ap_push_private.events()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s text; audience text; msg text; customer uuid; k text;
begin
  if not (select business_enabled or owner_enabled or
    (order_dispatch_enabled and tg_table_schema='public' and tg_table_name='sales' and tg_op='UPDATE')
    from ap_push_private.settings where singleton) then return new; end if;
  if tg_table_schema='auth' and tg_table_name='users' then
    if tg_op='INSERT' then
      perform ap_push_private.emit('account:'||new.id,'admin',null,'Se registró una cuenta nueva.');
    elsif new.email_confirmed_at is not null and old.email_confirmed_at is null then
      -- Same key: confirmation is a fallback if the device was absent at registration.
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
        when 'preparing' then msg := 'Tu pedido está en proceso de envío.';
        when 'shipped' then msg := 'Tu pedido ya fue despachado. Mantente pendiente y confirma la entrega en la app cuando lo recibas.';
        when 'cancelled' then
          msg := 'Tu pedido fue cancelado.';
          perform ap_push_private.emit(k,'admin',null,'Se canceló un pedido. Revisa el panel.');
        when 'delivered' then
          perform ap_push_private.emit(k,'admin',null,'Un cliente confirmó la entrega de un pedido.');
        else null;
      end case;
      if s='preparing' then
        perform ap_push_private.emit(k,'admin',null,'Tienes un pedido en proceso de envío pendiente de despacho.');
      end if;
      if msg is not null then perform ap_push_private.emit(k,'customer',customer,msg); end if;
    end if;
  elsif tg_table_name='credit_applications' then
    if s='pending' then
      if tg_op='UPDATE' and old.status='correction_required' then
        -- Each real correction cycle is distinct from initial submission and previous cycles.
        perform ap_push_private.emit('credit_applications:'||new.id||':resubmitted:'||gen_random_uuid(),
          'admin',null,'Un cliente reenvió una solicitud de crédito corregida.');
      else
        perform ap_push_private.emit(k,'admin',null,'Hay una solicitud de crédito por revisar.');
      end if;
    elsif tg_op='UPDATE' and s='cancelled' then
      perform ap_push_private.emit(k,'admin',null,'Un cliente retiró su solicitud de crédito.');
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
$function$;

CREATE OR REPLACE FUNCTION ap_push_private.nudge()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target text; dispatch_token text;
begin
  select cfg.dispatch_url into target from ap_push_private.settings cfg where cfg.singleton;
  if target is null then return; end if;
  if not exists (
    select 1 from ap_push_private.jobs j join public.ap_push_devices d on d.id=j.device_id
    join public.profiles p on p.id=d.user_id cross join ap_push_private.settings cfg
    where cfg.singleton and j.audience=p.role and j.audience<>'test' and
     ((cfg.owner_enabled and j.audience='admin' and d.user_id=cfg.owner_recipient)
        or (cfg.credit_payments_enabled and ap_push_private.credit_job_allowed(j.event_key,j.audience,p.role))
        or (cfg.order_dispatch_enabled and j.audience='customer'
            and ap_push_private.order_dispatch_job_allowed(j.event_key,d.user_id)))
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
$function$;

update ap_push_private.settings set order_dispatch_enabled=true where singleton;

