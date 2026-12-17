-- AP Ayuda: private history, read-only commerce answers, authenticated handoff.
create schema ap_support_private;
revoke all on schema ap_support_private from public, anon, authenticated;

create table ap_support_private.threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  status text not null default 'self_service' check(status in ('self_service','pending','active','resolved')),
  misses smallint not null default 0 check(misses between 0 and 2),
  offer boolean not null default false,
  updated_at timestamptz not null default clock_timestamp()
);
create index ap_support_queue on ap_support_private.threads(status,updated_at desc)
where status in ('pending','active');

create table ap_support_private.messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references ap_support_private.threads(id) on delete cascade,
  kind text not null check(kind in ('customer','assistant','agent','system')),
  body text not null check(length(body) between 1 and 1600),
  request_id uuid,
  created_at timestamptz not null default clock_timestamp()
);
create index ap_support_message_log on ap_support_private.messages(thread_id,id desc);
create unique index ap_support_request_dedupe on ap_support_private.messages(thread_id,kind,request_id)
where request_id is not null;
alter table ap_support_private.threads enable row level security;
alter table ap_support_private.messages enable row level security;
revoke all on all tables in schema ap_support_private from public, anon, authenticated;
revoke all on all sequences in schema ap_support_private from public, anon, authenticated;

create function ap_support_private.snapshot(p_thread uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'thread_id',t.id, 'status',t.status, 'offer',t.offer,
    'messages',coalesce((
      select jsonb_agg(to_jsonb(q) order by q.id)
      from (
        select m.id,m.kind,m.body,m.created_at
        from ap_support_private.messages m where m.thread_id=t.id
        order by m.id desc limit 160
      ) q
    ),'[]'::jsonb)
  )
  from ap_support_private.threads t where t.id=$1
$$;

create function ap_support_private.cop(p_value numeric)
returns text language sql immutable set search_path = '' as $$
  select '$' || translate(
    to_char($1,case when trunc($1)=$1 then 'FM999,999,999,999,990' else 'FM999,999,999,999,990.00' end),
    ',.','.,') || ' COP'
$$;

create function ap_support_private.answer(p_user uuid,p_input text)
returns table(response text, decision text) language plpgsql stable set search_path = '' as $$
declare
  q text := btrim(regexp_replace(translate(lower(p_input),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'));
  cust uuid;
  today date := (now() at time zone 'America/Bogota')::date;
  pay record;
  due record;
  past_due numeric;
  payment_pending boolean;
  sale record;
  item record;
  match_count int;
  application_state text;
begin
  select c.id into cust from public.customers c where c.user_id=p_user order by c.created_at,c.id limit 1;
  if q ~ '(no (me )?sirv|no (se )?resolv|pedido.*incompleto|llego (mal|incompleto|danado|equivocado)|no me llego|cobro duplicado|no reconozco|fraude|reembolso|garantia|devolucion|pago no aparece)' then
    return query select 'Para revisar ese caso hace falta una persona. Si quieres, toca «Hablar con un asesor»; verá el contexto de este chat.', 'human';
  elsif q ~ '(quedar al dia|ponerme al dia|poner (la )?cuenta al dia|al corriente|cuotas vencidas|en mora|cuanto.*pagar.*hoy|cuanto.*pago.*hoy|cuanto.*debo.*hoy|cuanto.*abonar.*hoy)' then
    select * into pay from ap_credit_private.payment_window(cust);
    select coalesce(sum(i.amount-i.paid_amount),0) into past_due
    from public.installments i join public.credits c on c.id=i.credit_id
    where c.customer_id=cust and i.due_date<=today and i.paid_amount<i.amount;
    select exists(select 1 from public.payment_submissions p where p.customer_id=cust and p.status='pending') into payment_pending;
    return query select
      (case when past_due>0 then 'El importe pendiente para cubrir las cuotas vencidas o que vencen hoy es '||ap_support_private.cop(greatest(past_due,coalesce(pay.minimum_amount,0)))||'. No es necesariamente tu deuda total. Abre Créditos para consultar el importe actual y adjuntar el comprobante.'
      when coalesce(pay.total_debt,0)>0 then 'No tienes cuotas vencidas ni que debas pagar hoy. Si quieres adelantar un pago, revisa en Créditos el importe mínimo de '||ap_support_private.cop(pay.minimum_amount)||'.'
      else 'No tienes cuotas pendientes registradas para pagar hoy.' end)
      ||case when payment_pending then ' Hay un comprobante en revisión; espera su validación antes de volver a pagar.' else '' end, 'answered';
  elsif q ~ '(cuanto (dinero )?(me falta|debo|adeudo)|valor.*(que debo|adeudado)|cuanto.*(deuda|saldo pendiente|saldo total)|deuda( total)?|saldo pendiente|saldo total|pagar todo|liquidar)' then
    select * into pay from ap_credit_private.payment_window(cust);
    return query select case when coalesce(pay.total_debt,0)=0 then 'No tienes deuda pendiente registrada en tus cuotas.'
    else 'El saldo pendiente de todas tus cuotas es '||ap_support_private.cop(pay.total_debt)||'. Este valor incluye cuotas futuras. Los comprobantes pendientes se aplican después de verificarse.' end,'answered';
  elsif q ~ '(proxima cuota|siguiente cuota|vencimiento|cuando.*(cuota|pagar|pago)|que dia.*(cuota|pagar|pago)|fecha.*(cuota|pago)|vence.*(cuota|credito))' then
    select i.due_date,i.amount-i.paid_amount remaining into due
    from public.installments i join public.credits c on c.id=i.credit_id
    where c.customer_id=cust and i.paid_amount<i.amount order by (i.due_date < today),i.due_date,i.installment_number,c.created_at,i.id limit 1;
    return query select case when due.due_date is null then 'No encontré una cuota pendiente. Puedes revisar el detalle en Créditos.'
    else (case when due.due_date<today then 'La primera cuota pendiente venció el ' else 'Tu próxima cuota vence el ' end)
      ||to_char(due.due_date,'DD/MM/YYYY')||' y tiene un saldo de '||ap_support_private.cop(due.remaining)||'. Puedes consultar las demás cuotas en Créditos.' end,'answered';
  elsif q ~ '(estado.*comprobante|comprobante.*estado|aprobaron.*pago|pago.*(revision|aprobad|rechazad))' then
    select p.status into application_state from public.payment_submissions p where p.customer_id=cust order by p.created_at desc,p.id desc limit 1;
    return query select case application_state
      when 'pending' then 'Tu último comprobante de crédito sigue en revisión. No vuelvas a pagar sin verificar primero.'
      when 'verified' then 'Tu último comprobante de crédito está verificado. Revisa el saldo actualizado en Créditos.'
      when 'rejected' then 'Tu último comprobante de crédito fue rechazado. Revisa el detalle de ese comprobante en Créditos antes de reenviarlo.'
      else 'No encontré un comprobante de crédito con un estado disponible. Para comprobantes de compra, abre el pedido correspondiente.' end,'answered';
  elsif q ~ '(adjunt|comprobante|transferencia|consignacion|como pagar|como.*pago|donde pago|medio.*pago)' then
    return query select 'Para una cuota, abre Créditos, elige la cuota y consulta los medios de pago y la opción para adjuntar el comprobante. Si pagas una compra de contado por transferencia, adjunta el comprobante al confirmar el pedido. No compartas comprobantes por este chat.','answered';
  elsif q ~ '(donde.*pedido|estado.*pedido|rastre|pedido.*(estado|envio|llega)|cuando.*llega|despach)' then
    select s.id,s.status into sale from public.sales s where s.customer_id=cust order by s.sale_date desc,s.id desc limit 1;
    return query select case when sale.id is null then 'No encontré pedidos de tu cuenta. Si esperabas uno, revisa Pedidos.'
    else 'Tu pedido más reciente ('||upper(left(sale.id::text,8))||') aparece como «'||
      case sale.status when 'pending' then 'Pendiente de aprobación' when 'confirmed' then 'Aprobado'
      when 'preparing' then 'En proceso de envío' when 'shipped' then 'En camino'
      when 'delivered' then 'Entregado' when 'cancelled' then 'Cancelado'
      else 'Estado por consultar en Pedidos' end||'». Abre Pedidos para ver el detalle. No tengo una hora de entrega confirmada.' end,'answered';
  elsif q ~ '(estado.*solicitud|solicitud.*(estado|aprobad|pendiente)|aprobaron.*credito)' then
    select a.status into application_state from public.credit_applications a where a.customer_id=cust order by a.created_at desc,a.id desc limit 1;
    return query select case application_state
      when 'pending' then 'Tu última solicitud de crédito está pendiente de revisión.'
      when 'approved' then 'Tu última solicitud de crédito figura como aprobada. Consulta tu cupo en Créditos.'
      when 'correction_required' then 'Tu última solicitud requiere correcciones. Consulta el detalle en Créditos para reenviar los documentos desde allí.'
      when 'rejected' then 'Tu última solicitud figura como rechazada. Consulta el detalle en Créditos.'
      when 'cancelled' then 'Tu última solicitud figura como cancelada.'
      else 'No encontré una solicitud de crédito con un estado disponible en tu cuenta.' end,'answered';
  elsif q ~ '(producto|catalogo|precio|cuesta|tienen|disponib|referencia)' and q !~ '(cuota|credito|pedido|envio|cupo)' then
    select count(*) into match_count from public.products p
    where p.active and length(trim(p.name))>=4 and
      strpos(' '||q||' ',' '||btrim(regexp_replace(translate(lower(p.name),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'))||' ')>0;
    if match_count=1 then
      select p.name,p.sale_price,p.stock into item from public.products p where p.active and length(trim(p.name))>=4 and
        strpos(' '||q||' ',' '||btrim(regexp_replace(translate(lower(p.name),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'))||' ')>0 limit 1;
      if q ~ '(precio|cuesta|valor|cuanto vale|tienen|disponib)' and q !~ '(color|garantia|compatible|version|referencia|talla)' then
        return query select left(item.name,120)||case when item.sale_price is not null then ': '||ap_support_private.cop(item.sale_price)||' según el catálogo.' else ' está en el catálogo.' end
        ||case when coalesce(item.stock,0)>0 then ' Aparece disponible.' else ' No aparece disponible para compra ahora.' end||' Abre Catálogo para ver la ficha.', 'answered';
      else
        return query select 'Encontré '||left(item.name,120)||' en el Catálogo. Los detalles confirmados del producto están en su ficha. Si no encuentras tu respuesta, dime qué dato te falta.', 'unknown';
      end if;
    else
      return query select 'En Catálogo puedes buscar por nombre o filtrar por categoría. Para consultar precio o disponibilidad, dime el nombre exacto de un producto.', 'unknown';
    end if;
  elsif q ~ '((solicitar|pedir|aplicar|obtener).*(credito|cupo)|como.*credito)' then
    return query select 'Puedes solicitar crédito desde Créditos. Si la app solicita documentos, súbelos solo desde el formulario de solicitud, no por este chat. La solicitud debe ser revisada antes de que puedas usar el cupo.', 'answered';
  elsif q ~ '(^hola ?$|^buenas ?$|^buen[oa]s (dias|tardes|noches) ?$|^gracias ?$|^muchas gracias ?$|^gracias.*ayuda ?$)' then
    return query select 'Estoy aquí para ayudarte. ¿Quieres consultar pedidos, próximas cuotas, comprobantes o solicitudes de crédito?',case when q ~ 'gracias' then 'answered' else 'greeting' end;
  else
    return query select 'No encontré una respuesta fiable. ¿Puedes decirme si se trata de un pedido, una cuota, un comprobante o una solicitud de crédito, y qué necesitas saber?', 'unknown';
  end if;
end
$$;

create function public.ap_support_read(p_thread uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); tid uuid;
begin
  if uid is null then raise exception 'Inicia sesión.' using errcode='42501'; end if;
  if (select public.is_admin()) is true then
    select t.id into tid from ap_support_private.threads t
    where t.id=p_thread and t.status in ('pending','active','resolved');
    if tid is null then raise exception 'Chat no disponible.' using errcode='42501'; end if;
  else
    select t.id into tid from ap_support_private.threads t where t.user_id=uid;
    if p_thread is not null and p_thread is distinct from tid then
      raise exception 'Chat no disponible.' using errcode='42501';
    end if;
    if tid is null then return '{"thread_id":null,"status":"self_service","offer":false,"messages":[]}'::jsonb; end if;
  end if;
  return ap_support_private.snapshot(tid);
end
$$;

create function public.ap_support_send(p_body text,p_thread uuid default null,p_request uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid:=auth.uid();
  admin boolean;
  t ap_support_private.threads%rowtype;
  msg text:=btrim(p_body);
  speaker text;
  answer record;
begin
  if uid is null then raise exception 'Inicia sesión.' using errcode='42501'; end if;
  if msg is null or length(msg) not between 1 and 800 or msg !~ '[^[:space:]]' then
    raise exception 'Escribe un mensaje de 1 a 800 caracteres.' using errcode='22023';
  end if;
  admin:=(select public.is_admin()) is true;
  if admin then
    select * into t from ap_support_private.threads where id=p_thread and status in ('pending','active','resolved') for update;
    if not found then raise exception 'Chat no disponible.' using errcode='42501'; end if;
    speaker:='agent';
  else
    if not exists(select 1 from public.profiles p where p.id=uid and p.role='customer') then
      raise exception 'Chat no disponible.' using errcode='42501';
    end if;
    if p_thread is null then
      insert into ap_support_private.threads(user_id) values (uid) on conflict (user_id) do nothing;
    end if;
    select * into t from ap_support_private.threads where user_id=uid and (p_thread is null or id=p_thread) for update;
    if not found then raise exception 'Chat no disponible.' using errcode='42501'; end if;
    speaker:='customer';
  end if;
  if p_request is not null and exists (
    select 1 from ap_support_private.messages m where m.thread_id=t.id and m.kind=speaker and m.request_id=p_request
  ) then return ap_support_private.snapshot(t.id); end if;
  if admin and t.status='resolved' then raise exception 'El chat está resuelto.' using errcode='22023'; end if;
  if (select count(*) from ap_support_private.messages m where m.thread_id=t.id and m.kind=speaker and m.created_at>clock_timestamp()-interval '30 seconds')>=12 then
    raise exception 'Espera unos segundos antes de escribir otro mensaje.' using errcode='P0001';
  end if;
  if admin and t.status='pending' and exists (
    select 1 from ap_support_private.messages m
    where m.thread_id=t.id and m.kind='system' and m.body like 'Solicitud enviada.%'
      and m.id > coalesce((select max(a.id) from ap_support_private.messages a where a.thread_id=t.id and a.kind='agent'),0)
  ) then
    insert into ap_support_private.messages(thread_id,kind,body) values(t.id,'system','Equipo AP se unió al chat.');
  end if;
  insert into ap_support_private.messages(thread_id,kind,body,request_id) values(t.id,speaker,msg,p_request);
  if admin then
    update ap_support_private.threads set status='active',updated_at=clock_timestamp() where id=t.id;
  elsif t.status in ('self_service','resolved') then
    select * into answer from ap_support_private.answer(uid,msg);
    if answer.decision='unknown' and t.status='self_service' and t.misses>=1 then
      answer.decision:='human';
      answer.response:='No encontré una respuesta fiable después de intentarlo. Si quieres, toca «Hablar con un asesor».';
    end if;
    insert into ap_support_private.messages(thread_id,kind,body) values (t.id,'assistant',answer.response);
    update ap_support_private.threads set status='self_service', offer=(answer.decision='human'),
      misses=case answer.decision when 'human' then 2 when 'unknown' then 1 when 'greeting' then t.misses else 0 end,
      updated_at=clock_timestamp() where id=t.id;
  else
    update ap_support_private.threads set status='pending',updated_at=clock_timestamp() where id=t.id;
  end if;
  return ap_support_private.snapshot(t.id);
end
$$;

create function public.ap_support_escalate()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); t ap_support_private.threads%rowtype;
begin
  if uid is null or (select public.is_admin()) is true then raise exception 'Chat no disponible.' using errcode='42501'; end if;
  select * into t from ap_support_private.threads where user_id=uid for update;
  if not found then raise exception 'Chat no disponible.' using errcode='42501'; end if;
  if t.status in ('pending','active') then return ap_support_private.snapshot(t.id); end if;
  if t.status<>'self_service' or not t.offer then
    raise exception 'Consulta primero al asistente.' using errcode='22023';
  end if;
  update ap_support_private.threads set status='pending',offer=false,misses=0,updated_at=clock_timestamp() where id=t.id;
  insert into ap_support_private.messages(thread_id,kind,body) values(t.id,'system','Solicitud enviada. Puedes cerrar el chat y volver para ver la respuesta.');
  return ap_support_private.snapshot(t.id);
end
$$;

create function public.ap_support_inbox()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or (select public.is_admin()) is not true then raise exception 'No autorizado.' using errcode='42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(q) order by (q.status='pending') desc,q.updated_at desc,q.id)
    from (select t.id,t.status,t.updated_at,
      coalesce(nullif(p.full_name,''),'Cliente') customer_name
      from ap_support_private.threads t left join public.profiles p on p.id=t.user_id
      where t.status in ('pending','active') order by (t.status='pending') desc,t.updated_at desc,t.id limit 75) q
  ),'[]'::jsonb);
end
$$;

create function public.ap_support_resolve(p_thread uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t ap_support_private.threads%rowtype;
begin
  if auth.uid() is null or (select public.is_admin()) is not true then raise exception 'No autorizado.' using errcode='42501'; end if;
  select * into t from ap_support_private.threads where id=p_thread and status in ('pending','active','resolved') for update;
  if not found then raise exception 'Chat no disponible.' using errcode='42501'; end if;
  if t.status<>'resolved' then
    update ap_support_private.threads set status='resolved',offer=false,misses=0,updated_at=clock_timestamp() where id=t.id;
    insert into ap_support_private.messages(thread_id,kind,body) values(t.id,'system','Equipo AP cerró este caso. Si tienes otra duda, puedes volver a escribir al asistente.');
  end if;
  return ap_support_private.snapshot(t.id);
end
$$;

revoke execute on all functions in schema ap_support_private from public, anon, authenticated;
revoke all on function public.ap_support_read(uuid), public.ap_support_send(text,uuid,uuid),
  public.ap_support_escalate(), public.ap_support_inbox(), public.ap_support_resolve(uuid) from public, anon, authenticated;
grant execute on function public.ap_support_read(uuid), public.ap_support_send(text,uuid,uuid),
  public.ap_support_escalate(), public.ap_support_inbox(), public.ap_support_resolve(uuid) to authenticated;
