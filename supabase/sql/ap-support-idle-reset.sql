-- End idle customer sessions without deleting support history.
-- Unresolved human cases (pending/active) never expire here.
alter table ap_support_private.threads add column if not exists chat_start_id bigint not null default 0;

create or replace function ap_support_private.reset_idle(p_user uuid)
returns boolean language plpgsql volatile set search_path to '' as $reset$
declare
  tid uuid;
  cutoff bigint;
begin
  select t.id into tid
  from ap_support_private.threads t
  where t.user_id=p_user and t.status in ('self_service','resolved')
    and t.updated_at<=clock_timestamp()-interval '35 minutes'
    and exists(select 1 from ap_support_private.messages m where m.thread_id=t.id and m.id>t.chat_start_id)
  for update of t;
  if not found then return false; end if;

  select m.id into cutoff from ap_support_private.messages m
  where m.thread_id=tid order by m.id desc limit 1;
  if cutoff is null then return false; end if;

  update ap_support_private.threads
  set chat_start_id=cutoff, status='self_service', menu_scope='root',
      misses=0, offer=false, updated_at=clock_timestamp()
  where id=tid;
  return true;
end
$reset$;
revoke all on function ap_support_private.reset_idle(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION ap_support_private.snapshot(p_thread uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'thread_id',t.id, 'status',t.status, 'offer',t.offer, 'chat_start_id',t.chat_start_id,
    'guide',case when t.status='self_service' and not t.offer then ap_support_private.menu_info(t.menu_scope) end,
    'messages',coalesce((
      select jsonb_agg(to_jsonb(q) order by q.id)
      from (
        select m.id,m.kind,m.body,m.created_at
        from ap_support_private.messages m where m.thread_id=t.id and m.id>t.chat_start_id
        order by m.id desc limit 160
      ) q
    ),'[]'::jsonb)
  )
  from ap_support_private.threads t where t.id=$1
$function$;

CREATE OR REPLACE FUNCTION public.ap_support_read(p_thread uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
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
    if tid is not null then perform ap_support_private.reset_idle(uid); end if;
    if tid is null then
      return jsonb_build_object('thread_id',null,'status','self_service','offer',false,'chat_start_id',0,
        'messages','[]'::jsonb,'guide',ap_support_private.menu_info('root'));
    end if;
  end if;
  return ap_support_private.snapshot(tid);
end
$function$;

CREATE OR REPLACE FUNCTION public.ap_support_escalate()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); t ap_support_private.threads%rowtype;
begin
  if uid is null or (select public.is_admin()) is true then raise exception 'Chat no disponible.' using errcode='42501'; end if;
  if ap_support_private.reset_idle(uid) then
    select * into t from ap_support_private.threads where user_id=uid;
    return ap_support_private.snapshot(t.id);
  end if;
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
    perform ap_support_private.reset_idle(uid);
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
    where m.thread_id=t.id and m.id>t.chat_start_id and m.kind='system' and m.body like 'Solicitud enviada.%'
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
      from ap_support_private.messages m where m.thread_id=t.id and m.id>t.chat_start_id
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
