-- Ayuda AP: read only the authenticated customer's order snapshots.
-- Colombia business dates: Ley 51 de 1983; the movable dates are observed Mondays.
create or replace function ap_support_private.cartago_delivery_day(p_date date)
returns boolean language plpgsql immutable strict set search_path = '' as $$
declare
  y int := extract(year from p_date);
  a int := y % 19;
  b int := y / 100;
  c int := y % 100;
  h int := (19*a + b - b/4 - (b-(b+8)/25+1)/3 + 15) % 30;
  l int := (32 + 2*(b%4) + 2*(c/4) - h - c%4) % 7;
  k int := h+l-7*((a+11*h+22*l)/451)+114;
  easter date := make_date(y,k/31,k%31+1);
  movable date;
begin
  if extract(isodow from p_date)=7 or p_date in (
    make_date(y,1,1),make_date(y,5,1),make_date(y,7,20),make_date(y,8,7),
    make_date(y,12,8),make_date(y,12,25),easter-3,easter-2,easter+43,easter+64,easter+71
  ) then return false; end if;
  foreach movable in array array[
    make_date(y,1,6),make_date(y,3,19),make_date(y,6,29),make_date(y,8,15),
    make_date(y,10,12),make_date(y,11,1),make_date(y,11,11)
  ] loop
    if p_date=movable+((8-extract(isodow from movable)::int)%7) then return false; end if;
  end loop;
  return true;
end;
$$;

create or replace function ap_support_private.order_wait(
  p_user uuid, p_reference text, p_now timestamptz
)
returns table(response text, decision text)
language plpgsql stable set search_path = '' as $$
declare
  cust uuid;
  ids uuid[];
  sale record;
  eligible_since timestamptz;
  local_now timestamp := p_now at time zone 'America/Bogota';
  local_start timestamp;
  elapsed int;
  minutes_left int;
  elapsed_text text;
  status_text text;
  heading text;
  items text;
  item_count int;
  choices text;
  reference text := lower(p_reference);
begin
  select c.id into cust from public.customers c where c.user_id=p_user;
  if cust is null then
    return query select 'No veo ningún pedido pendiente o en camino en tu cuenta. Si esperabas uno, revisa Pedidos.', 'answered';
    return;
  end if;

  if reference is not null and reference !~ '^[0-9a-f]{8}$' then
    return query select 'Escríbeme los primeros 8 caracteres del número que aparece en el detalle de Pedidos.', 'continue';
    return;
  end if;

  select array_agg(m.id order by m.sale_date desc, m.id desc) into ids
  from (
    select s.id,s.sale_date from public.sales s
    where s.customer_id=cust
      and (case when reference is null then s.status in ('pending','confirmed','preparing','shipped')
        else left(s.id::text,8)=reference end)
    order by s.sale_date desc,s.id desc limit 4
  ) m;

  if ids is null then
    if reference is null then
      return query select 'No veo ningún pedido pendiente o en camino en tu cuenta. Si esperabas uno, revisa Pedidos.', 'answered';
    else
      return query select 'No encontré ese número en tus pedidos. Revisa los primeros 8 caracteres en Pedidos e inténtalo de nuevo.', 'continue';
    end if;
    return;
  end if;

  if cardinality(ids)>1 then
    if reference is not null then
      return query select 'Hay más de un pedido de tu cuenta con esos primeros caracteres. Puedes distinguirlos por la fecha y el estado en Pedidos. Si necesitas que revisemos uno contigo, toca «Hablar con un asesor».', 'human';
      return;
    end if;
    select string_agg(format('• #%s · %s · %s', upper(left(s.id::text,8)),
      to_char(s.sale_date at time zone 'America/Bogota','DD/MM HH24:MI'),
      case s.status when 'pending' then 'Pendiente de aprobación' when 'confirmed' then 'Aprobado'
        when 'preparing' then 'En proceso de envío' else 'En camino' end), chr(10) order by i.nr)
    into choices
    from unnest(ids[1:3]) with ordinality i(id,nr)
    join public.sales s on s.id=i.id and s.customer_id=cust;
    return query select 'Tienes varios pedidos activos. ¿Cuál revisamos?'||chr(10)||choices||chr(10)
      ||case when cardinality(ids)>3 then 'Si buscas otro, abre Pedidos. ' else '' end
      ||'Escríbeme el número tal como aparece arriba, incluyendo el #.', 'continue';
    return;
  end if;

  select s.id,s.sale_date,s.status,s.shipping_scope,s.payment_mode,
    pp.status as proof_status,pp.reviewed_at as proof_reviewed_at
  into sale
  from public.sales s
  left join public.sale_payment_proofs pp on pp.sale_id=s.id and pp.customer_id=cust
  where s.id=ids[1] and s.customer_id=cust;

  select string_agg(w.name, ', ' order by w.id), count(*)::int into items,item_count
  from (
    select i.id,left(btrim(regexp_replace(i.product_name,'[[:space:]]+',' ','g')),48) as name
    from public.sale_items i where i.sale_id=sale.id and nullif(btrim(i.product_name),'') is not null
    order by i.id limit 3
  ) w;

  status_text := case sale.status when 'pending' then 'Pendiente de aprobación'
    when 'confirmed' then 'Aprobado' when 'preparing' then 'En proceso de envío' when 'shipped' then 'En camino'
    when 'delivered' then 'Entregado' when 'cancelled' then 'Cancelado' else 'Por consultar en Pedidos' end;
  heading := format('El pedido #%s%s figura como «%s».', upper(left(sale.id::text,8)),
    case when items is null then '' else ' (' || items || case when item_count=3 then '; consulta el detalle en Pedidos' else '' end || ')' end,
    status_text);
  if sale.status not in ('pending','confirmed','preparing','shipped') then
    return query select heading||' Puedes consultar su detalle en Pedidos. No figura como un pedido activo.', 'answered';
    return;
  end if;

  if sale.sale_date<=p_now then
    elapsed := floor(extract(epoch from (p_now-sale.sale_date))/60)::int;
    elapsed_text := case
      when elapsed<1 then 'menos de un minuto'
      when elapsed=1 then '1 minuto'
      when elapsed<60 then elapsed::text||' minutos'
      when elapsed<1440 then (elapsed/60)::text||case when elapsed/60=1 then ' hora' else ' horas' end
        ||case when elapsed%60=0 then '' when elapsed%60=1 then ' y 1 minuto' else ' y '||(elapsed%60)::text||' minutos' end
      else (elapsed/1440)::text||case when elapsed/1440=1 then ' día' else ' días' end
        ||case when elapsed%1440<60 then '' when elapsed%1440<120 then ' y 1 hora' else ' y '||((elapsed%1440)/60)::text||' horas' end end;
    heading := heading||format(' Lo hiciste el %s (hora de Colombia). Tiempo transcurrido: %s.',
      to_char(sale.sale_date at time zone 'America/Bogota','DD/MM/YYYY, HH24:MI'),elapsed_text);
  end if;

  if sale.payment_mode='transferencia' and sale.proof_status='rejected' then
    return query select heading||' El comprobante figura rechazado. Revisa el motivo y los pasos en el detalle del pedido; no repitas el pago sin verificarlo.', 'answered';
    return;
  end if;

  if sale.status='pending' or (sale.payment_mode='transferencia' and sale.proof_status is distinct from 'approved') then
    if sale.shipping_scope='local' and elapsed>=60 and ap_support_private.cartago_delivery_day(local_now::date)
      and local_now::time >= time '08:00' and local_now::time < time '18:00' then
      return query select heading||' Aún no tengo confirmación de salida, así que no puedo calcular cuánto falta. Toca «Hablar con un asesor» si quieres que el Equipo AP revise por qué sigue pendiente.', 'human';
    elsif sale.shipping_scope='national' then
      return query select heading||' Todavía está pendiente la aprobación del pedido o la verificación del pago. Cuando lo despachemos, podrás ver la guía en Pedidos. El tiempo de transporte depende de la transportadora.', 'answered';
    else
      return query select heading||' Todavía está pendiente la aprobación del pedido o la verificación del pago; no tengo una hora estimada de entrega mientras esté en revisión.', 'answered';
    end if;
    return;
  end if;

  if sale.shipping_scope='national' then
    if sale.status='shipped' then
      return query select heading||' Es un envío nacional. Abre el detalle en Pedidos y usa el número de la guía en la página oficial de la transportadora. No tengo rastreo en tiempo real ni una hora de llegada confirmada.', 'answered';
    else
      return query select heading||' Es un envío nacional y todavía no figura en camino. Una vez despachado, consulta la guía en Pedidos. El tiempo de transporte depende de la ciudad y la transportadora.', 'answered';
    end if;
    return;
  end if;

  if sale.shipping_scope is distinct from 'local' or elapsed is null
    or (sale.payment_mode='transferencia' and sale.proof_reviewed_at is null) then
    return query select heading||' No tengo datos suficientes para estimar cuánto falta. Puedes tocar «Hablar con un asesor» para revisarlo.', 'human';
    return;
  end if;

  eligible_since := greatest(sale.sale_date, case when sale.payment_mode='transferencia' then sale.proof_reviewed_at end);
  local_start := eligible_since at time zone 'America/Bogota';

  if not ap_support_private.cartago_delivery_day(local_now::date)
    or local_now::time < time '08:00' or local_now::time >= time '18:00' then
    return query select heading||' Ahora estamos fuera del horario de domicilios de Cartago (8 a. m. a 6 p. m., excepto domingos y festivos). No tengo una hora de entrega confirmada.', 'answered';
    return;
  end if;

  if local_start::date < local_now::date or p_now >= eligible_since+interval '60 minutes' then
    return query select heading||' Ya pasó la referencia habitual de hasta 60 minutos en Cartago. No tengo un nuevo tiempo confirmado. Toca «Hablar con un asesor» para que el Equipo AP revise la demora.', 'human';
    return;
  end if;

  if eligible_since > p_now or local_start::time < time '08:00'
    or (local_start+interval '60 minutes')::time > time '18:00' then
    return query select heading||' No tengo una hora estimada fiable porque la ventana habitual no cae completa dentro del horario de reparto. Si necesitas confirmarla, toca «Hablar con un asesor».', 'human';
    return;
  end if;

  minutes_left := ceil(extract(epoch from (eligible_since+interval '60 minutes'-p_now))/60)::int;
  return query select heading||format(' Con el plazo habitual de Cartago como referencia, podrían quedar hasta %s %s%s. Es un estimado, no una hora garantizada.',
    minutes_left,case when minutes_left=1 then 'minuto' else 'minutos' end,
    case when sale.payment_mode='transferencia' then ' tomando como inicio la verificación del pago' else '' end), 'answered';
end;
$$;

revoke all on function ap_support_private.cartago_delivery_day(date) from public, anon, authenticated;
revoke all on function ap_support_private.order_wait(uuid,text,timestamptz) from public, anon, authenticated;

do $patch$
declare
  target regprocedure := 'ap_support_private.answer(uuid,text)'::regprocedure;
  source text;
  marker constant text := $marker$  elsif q ~ '(no (me )?sirv|no (se )?resolv|$marker$;
  addition constant text := $addition$  -- Personalized delivery timing. Keep purchase-policy and service exceptions above.
  elsif (
      q ~ '^(?:pedido |orden |envio )?[0-9a-f]{8}$'
      or q ~ '^(?:que (?:pedido )?(?:pedi|solicite)|cual (?:fue|es) mi pedido|tengo (?:algun )?pedido pendiente)$'
      or (
        q !~ '(correo|contrase[nñ]a|notific|codigo|comprobante|pago|cuota|credito|garantia|reembolso|factura|incomplet|danad|cancel|fraude|no reconozco|cobro|guia|horario)'
        and q !~ '(?:si (?:lo )?(?:pido|compro)|si (?:hago|realizo|confirmo) (?:un|el) pedido|todavia no (?:compre|he comprado|he pedido))'
        and (
          (
            q ~ '(?:(?:mi|mis|este|ese|el) (?:pedido|pedidos|orden|envio|domicilio|compra|paquete|entrega)|(?:ya (?:pedi|compre|hice|solicite))|(?:pedido|pedidos) pendientes?)'
            and q ~ '(?:tard|demor|retras|atras|esper|tiempo|lleg|no recib|cuanto falta|donde (?:va|esta)|estado|seguimiento|rastre|despach|pendiente|que (?:paso|pasa))'
          )
          or q ~ '^(?:por que )?(?:se demora (?:tanto|mucho)|se tarda (?:tanto|mucho)|aun no (?:me )?llega|todavia no (?:me )?llega|no (?:me )?llega(?: nada)?|no me llego|hasta cuando (?:hay que|tengo que|debo) esperar|cuanto (?:mas )?(?:hay que|tengo que|debo) esperar|(?:cuanto|que tanto) (?:mas )?(?:falta|se demora|se tarda)|donde (?:va|esta))$'
        )
      )
    ) then
    return query select w.response,w.decision from ap_support_private.order_wait(
      p_user, coalesce(substring(lower(p_input) from '#[[:space:]]*([0-9a-f]{8})\y'),
        substring(q from '^(?:pedido |orden |envio )?([0-9a-f]{8})$'),
        substring(q from '(?:pedido|orden|envio) ([0-9a-f]{8})(?: |$)')), now()
    ) w;
$addition$;
begin
  if (select md5(prosrc) from pg_proc where oid=target) is distinct from '77d824cdc6da1dbe05318f2e3d221755' then
    raise exception 'Cambió Ayuda AP: vuelve a revisar la versión antes de aplicar.';
  end if;
  source := pg_get_functiondef(target);
  if (length(source)-length(replace(source,marker,'')))/length(marker)<>1 then
    raise exception 'No se encontró una única sección de Ayuda AP para actualizar.';
  end if;
  execute replace(source,marker,addition||marker);
end;
$patch$;

