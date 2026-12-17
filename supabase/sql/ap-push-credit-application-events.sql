-- Owner account and credit-application alerts. Uses the existing subscription and queue gates.
CREATE OR REPLACE FUNCTION ap_push_private.events()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
