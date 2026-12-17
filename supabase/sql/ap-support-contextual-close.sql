-- Resolve short positive replies using the current confirmation prompt and composable phrases.
create function ap_support_private.is_resolution_reply(p_input text,p_after_confirmation boolean)
returns boolean language plpgsql immutable set search_path='' as $$
declare
  q text:=btrim(regexp_replace(translate(lower(p_input),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'));
  affirm constant text:='(?:(?:ah|ahi|ahora) )?si+|sip|sipi|claro(?: que si)?|correcto|exacto|por supuesto|asi es|aja|de una|seguro';
  ack constant text:='ok(?:ey|ay)?|vale|dale|bueno|bien|list[oa]|perfecto|de acuerdo|entendid[oa]|genial|super|excelente|muy bien|todo bien|sin problema';
  resolved constant text:='ya (?:entendi|lo entendi|entendi todo)|(?:ya )?(?:me )?quedo (?:muy )?claro|(?:ya )?quedo resuelt[ao]|duda resuelta|(?:ya )?me (?:sirvio|ayudo)(?: mucho)?|(?:todo|muy) claro|eso era todo|eso es todo|era lo unico|con eso(?: quedo (?:bien|list[oa])| es suficiente| esta bien)|(?:no )?(?:ya )?asi esta bien|no (?:necesito (?:nada mas|mas ayuda)|tengo mas (?:dudas|preguntas)|hace falta)|(?:no )?nada mas';
  thanks constant text:='(?:muchas |muchisimas |mil )?gracias(?: por (?:todo|la ayuda|tu ayuda|la informacion|la info|la respuesta|la aclaracion|tu tiempo|su tiempo|estar pendiente))?|te agradezco(?: mucho)?';
  bye constant text:='hasta luego|nos vemos|feliz dia|buen dia|que tengas (?:un )?buen dia';
  piece text;
begin
  if q is null or p_input ~ '[¿?]' or char_length(q) not between 1 and 170 then return false; end if;
  piece:='(?:'||affirm||'|'||ack||'|'||resolved||'|'||thanks||'|'||bye||')';
  -- Require the entire reply to consist of conversational closing pieces.
  -- A new question, contradiction or detail therefore stays in the regular flow.
  if q !~ ('^'||piece||'( '||piece||'){0,6}$') then return false; end if;
  return coalesce(p_after_confirmation,false)
    or q ~ ('(^| )('||resolved||'|'||thanks||'|'||bye||')( |$)');
end
$$;
revoke all on function ap_support_private.is_resolution_reply(text,boolean) from public,anon,authenticated;

create or replace function public.ap_support_send(p_body text,p_thread uuid default null,p_request uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid:=auth.uid();
  admin boolean;
  t ap_support_private.threads%rowtype;
  msg text:=btrim(p_body);
  speaker text;
  answer record;
  follow_up constant text:='¿Tu duda quedó resuelta? Si necesitas algo más, cuéntame.';
  last_reply text;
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
    if answer.decision='answered' then
      answer.response:=answer.response || chr(10) || chr(10) || follow_up;
    end if;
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
