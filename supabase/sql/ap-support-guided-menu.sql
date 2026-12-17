do $guard$
begin
  if (select md5(prosrc) from pg_proc where oid='public.ap_support_send(text,uuid,uuid)'::regprocedure) is distinct from '2298b1f273034b48879aa5e3b8f57a29' then
    raise exception 'Cambió Ayuda AP: revisa la versión antes de publicar el menú.';
  end if;
  if (select md5(prosrc) from pg_proc where oid='public.ap_support_read(uuid)'::regprocedure) is distinct from 'b304d01d7ff0516fcd27baece6c27821' then
    raise exception 'Cambió Ayuda AP: revisa la versión antes de publicar el menú.';
  end if;
  if (select md5(prosrc) from pg_proc where oid='ap_support_private.snapshot(uuid)'::regprocedure) is distinct from '01e493a4e6b7f422270b83e3fbd75124' then
    raise exception 'Cambió Ayuda AP: revisa la versión antes de publicar el menú.';
  end if;
end;
$guard$;

-- Menú guiado interno. Las opciones llaman a las mismas respuestas que el texto libre.
alter table ap_support_private.threads
  add column menu_scope text check (menu_scope in ('root','delivery','credit','payment','products','account'));

create function ap_support_private.menu_items(p_scope text)
returns table(choice integer,label text,target text,question text)
language sql immutable set search_path = '' as $$
  select v.choice,v.label,v.target,v.question from (values
    ('root',1,'Pedidos y domicilios','delivery',null),
    ('root',2,'Créditos y cuotas','credit',null),
    ('root',3,'Pagos y comprobantes','payment',null),
    ('root',4,'Productos','products',null),
    ('root',5,'Mi cuenta y APeople','account',null),
    ('delivery',1,'¿Cuánto falta para que llegue mi pedido?',null,'¿Por qué se demora tanto mi pedido?'),
    ('delivery',2,'¿Tengo un pedido pendiente?',null,'¿Tengo algún pedido pendiente?'),
    ('delivery',3,'Tiempo y horario de domicilios en Cartago',null,'¿En qué horarios hacen domicilios en Cartago?'),
    ('delivery',4,'Envíos nacionales y guía',null,'¿Hacen envíos nacionales fuera de Cartago?'),
    ('delivery',5,'Cómo hacer un pedido',null,'¿Cómo hago un pedido?'),
    ('credit',1,'Fecha y valor de mi próxima cuota',null,'¿Cuándo vence mi próxima cuota?'),
    ('credit',2,'Cuánto debo pagar hoy para ponerme al día',null,'¿Cuánto debo pagar hoy para quedar al día?'),
    ('credit',3,'Mi deuda total',null,'¿Cuánto debo en total?'),
    ('credit',4,'Cómo solicitar crédito',null,'¿Cómo solicito crédito y qué documentos necesito?'),
    ('credit',5,'Estado de mi solicitud de crédito',null,'¿Cuál es el estado de mi solicitud de crédito?'),
    ('payment',1,'Formas de pago',null,'¿Cuáles son las formas de pago?'),
    ('payment',2,'Dónde adjuntar un comprobante',null,'¿Dónde adjunto el comprobante?'),
    ('payment',3,'Estado de mi comprobante de crédito',null,'¿Cuál es el estado de mi comprobante?'),
    ('payment',4,'Abonar más o pagar toda mi deuda',null,'¿Puedo pagar más de la cuota o pagar toda mi deuda?'),
    ('payment',5,'Qué hago si rechazaron el comprobante',null,'¿Dónde reviso el motivo si rechazaron mi comprobante?'),
    ('products',1,'Precio y disponibilidad de un producto',null,'¿Cuál es el precio y disponibilidad del producto?'),
    ('products',2,'Ver fotos de un producto',null,'¿Dónde puedo ver las fotos del producto?'),
    ('products',3,'Colores y referencias',null,'¿Qué colores tienen disponibles?'),
    ('products',4,'Compatibilidad con mi celular',null,'¿Este producto es compatible con mi celular?'),
    ('account',1,'Editar mis datos',null,'¿Cómo cambio mi teléfono, mi correo o mi dirección en la app?'),
    ('account',2,'Recuperar mi contraseña',null,'¿Cómo recupero mi contraseña?'),
    ('account',3,'Activar notificaciones',null,'¿Cómo activo las notificaciones?'),
    ('account',4,'Publicar una reseña en APeople',null,'¿Cómo publico una reseña en APeople?')
  ) v(scope,choice,label,target,question)
  where v.scope=p_scope
  union all
  select 0,'Volver al menú principal',null,null
  where p_scope in ('delivery','credit','payment','products','account')
$$;

create function ap_support_private.menu_info(p_scope text)
returns jsonb language sql immutable strict set search_path = '' as $$
  select jsonb_build_object(
    'text',case p_scope when 'root' then '¿Sobre qué tema necesitas ayuda?'
      when 'delivery' then 'Pedidos y domicilios:'
      when 'credit' then 'Créditos y cuotas:'
      when 'payment' then 'Pagos y comprobantes:'
      when 'products' then 'Productos:'
      when 'account' then 'Mi cuenta y APeople:' end
      || chr(10) || string_agg(format('%s. %s',i.choice,i.label),chr(10)
        order by case when i.choice=0 then 99 else i.choice end)
      || chr(10) || 'Responde con el número de tu opción.',
    'options', jsonb_agg(jsonb_build_object('number',i.choice,'label',i.label)
        order by case when i.choice=0 then 99 else i.choice end)
  )
  from ap_support_private.menu_items(p_scope) i
  having count(*)>0
$$;

create function ap_support_private.menu_route(
  p_user uuid,p_body text,p_scope text,p_misses int,p_offer boolean
)
returns table(response text,decision text,next_scope text)
language plpgsql stable set search_path = '' as $$
declare
  q text := btrim(regexp_replace(translate(lower(p_body),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'));
  scope text := coalesce(p_scope,'root');
  destination text;
  n int;
  item record;
  a record;
begin
  if q ~ '^(menu|menu principal|opciones|ver opciones|ayuda|volver al menu|volver al inicio|0|opcion 0)$' then
    destination := 'root';
  elsif q ~ '^(?:opcion )?[0-9]{1,2}$' then
    n := substring(q from '([0-9]{1,2})$')::int;
    if n=9 and p_offer is true then
      return query select 'Le pasé tu consulta al Equipo AP. Te responderán aquí, en este mismo chat.', 'handoff', null::text;
      return;
    end if;
    select * into item from ap_support_private.menu_items(scope) m where m.choice=n;
    if found and item.target is not null then
      destination:=item.target;
    elsif found and item.question is not null then
      select * into a from ap_support_private.answer(p_user,item.question);
      return query select a.response,a.decision,null::text;
      return;
    end if;
  elsif q ~ '^(?:pedidos?(?: y domicilios?)?|domicilios?|envios?)$' then
    destination:='delivery';
  elsif q ~ '^(?:creditos?|creditos? y cuotas?|cuotas?)$' then
    destination:='credit';
  elsif q ~ '^(?:pagos?|comprobantes?|pagos? y comprobantes?)$' then
    destination:='payment';
  elsif q ~ '^(?:productos?|catalogo)$' then
    destination:='products';
  elsif q ~ '^(?:mi cuenta|mi cuenta y apeople|cuenta|apeople|ap people)$' then
    destination:='account';
  elsif q !~ '^(?:no (?:lo )?entiendo|no entendi|no se cual (?:elegir|escoger)|no encuentro (?:mi|la) opcion)$' then
    return;
  end if;

  if destination is not null then
    return query select ap_support_private.menu_info(destination)->>'text','guided',destination;
  elsif p_misses>=1 then
    return query select 'Si el menú no te ayudó, escribe 9 o toca «Hablar con un asesor». El Equipo AP te responderá aquí. Si prefieres volver a las opciones, escribe 0.', 'human', null::text;
  else
    return query select 'Elige uno de los números que aparecen en la lista. Si tu duda no está ahí, también puedes escribirla.'||chr(10)||chr(10)
      ||(ap_support_private.menu_info(scope)->>'text'),'guided_invalid',scope;
  end if;
end
$$;

revoke all on function ap_support_private.menu_items(text) from public, anon, authenticated;
revoke all on function ap_support_private.menu_info(text) from public, anon, authenticated;
revoke all on function ap_support_private.menu_route(uuid,text,text,int,boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION ap_support_private.snapshot(p_thread uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'thread_id',t.id, 'status',t.status, 'offer',t.offer,
    'guide',case when t.status='self_service' and not t.offer then ap_support_private.menu_info(t.menu_scope) end,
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
$function$;

CREATE OR REPLACE FUNCTION public.ap_support_read(p_thread uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if tid is null then
      return jsonb_build_object('thread_id',null,'status','self_service','offer',false,
        'messages','[]'::jsonb,'guide',ap_support_private.menu_info('root'));
    end if;
  end if;
  return ap_support_private.snapshot(tid);
end
$function$;

CREATE OR REPLACE FUNCTION public.ap_support_send(p_body text, p_thread uuid DEFAULT NULL::uuid, p_request uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid:=auth.uid();
  admin boolean;
  t ap_support_private.threads%rowtype;
  msg text:=btrim(p_body);
  speaker text;
  answer record;
  follow_up constant text:='¿Tu duda quedó resuelta? Si necesitas algo más, cuéntame.';
  last_reply text;
  menu_choice record;
  next_menu text;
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
    select * into menu_choice from ap_support_private.menu_route(
      uid,msg,case when t.status='self_service' then t.menu_scope end,
      case when t.status='self_service' then t.misses else 0 end,
      t.status='self_service' and t.offer
    );
    if found then
      select menu_choice.response as response,menu_choice.decision as decision into answer;
      next_menu:=menu_choice.next_scope;
    else
      select * into answer from ap_support_private.answer(uid,msg);
    end if;
    if answer.decision in ('unknown','continue','closed','greeting') then
      -- The immediately preceding bubble, not an old prompt elsewhere in the chat.
      select case when m.kind='assistant' then m.body end into last_reply
      from ap_support_private.messages m where m.thread_id=t.id
      order by m.id desc offset 1 limit 1;
      if (answer.decision<>'greeting' or right(last_reply,char_length(follow_up))=follow_up)
        and ap_support_private.is_resolution_reply(msg,coalesce(right(last_reply,char_length(follow_up))=follow_up,false)) then
        answer.decision:='closed';
        answer.response:='Me alegra que haya quedado resuelta. ¡Gracias por escribirnos!';
      end if;
    end if;
    if answer.decision='greeting' then
      next_menu:='root';
      answer.decision:='guided';
      answer.response:='¡Hola! Soy el Asistente AP.' || chr(10) || chr(10) ||
        (ap_support_private.menu_info(next_menu)->>'text');
    end if;
    if answer.decision='answered' then
      answer.response:=answer.response
        || case when menu_choice.decision is not null then chr(10)||chr(10)||'Escribe 0 para volver al menú.' else '' end
        || chr(10) || chr(10) || follow_up;
    end if;
    if answer.decision='unknown' and t.status='self_service' and t.misses>=1 then
      answer.decision:='human';
      answer.response:='No encontré una respuesta fiable después de intentarlo. Si quieres, toca «Hablar con un asesor».';
    end if;
    insert into ap_support_private.messages(thread_id,kind,body) values (t.id,'assistant',answer.response);
    if answer.decision='handoff' then
      update ap_support_private.threads set status='pending',offer=false,misses=0,menu_scope=null,updated_at=clock_timestamp() where id=t.id;
      insert into ap_support_private.messages(thread_id,kind,body) values(t.id,'system','Solicitud enviada. Puedes cerrar el chat y volver para ver la respuesta.');
      return ap_support_private.snapshot(t.id);
    end if;
    update ap_support_private.threads set status='self_service', offer=(answer.decision='human'),
      menu_scope=next_menu,
      misses=case answer.decision when 'human' then 2 when 'unknown' then 1 when 'guided_invalid' then 1 else 0 end,
      updated_at=clock_timestamp() where id=t.id;
  else
    update ap_support_private.threads set status='pending',updated_at=clock_timestamp() where id=t.id;
  end if;
  return ap_support_private.snapshot(t.id);
end
$function$;
