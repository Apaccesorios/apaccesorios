CREATE OR REPLACE FUNCTION ap_support_private.answer(p_user uuid, p_input text)
 RETURNS TABLE(response text, decision text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
  if q ~ '^(?:(?:ok|okey|bueno|listo) )?(?:ya (?:me )?quedo claro|ya entendi todo|(?:si )?(?:ya )?quedo resuelt[ao]|era lo unico|con eso (?:quedo bien|es suficiente)|por (?:el momento|ahora) no|no (?:por (?:el momento|ahora)|ya no)|no tengo mas (?:dudas|preguntas)|muchas gracias ya (?:me )?quedo claro)(?: (?:muchas )?gracias)?$'
    or q ~ '^(?:(?:ok|okey|okay|vale|dale|list[oa]|perfecto|entendid[oa]|de acuerdo|todo claro|ya entendi|ya quedo claro|ya quedo|ya quedo resuelt[ao]|duda resuelta|me quedo claro|me sirvio|eso era todo|eso es todo|nada mas)(?: (?:(?:ya )?(?:muchas )?gracias|listo|perfecto|ya entendi|(?:no )?asi esta bien))*|(?:no )?(?:ya )?(?:muchas )?gracias(?: por (?:tu|la|su) ayuda| por todo| igualmente)?|(?:no )?(?:ya )?(?:asi (?:esta|quedo) bien|con eso esta bien|por ahora no|solo eso)(?: gracias)?|no (?:necesito (?:mas ayuda|nada mas)|hace falta)(?: gracias)?)$' then
    return query select '¡Perfecto! Gracias por escribirnos. Si te surge otra duda, aquí estoy para ayudarte.', 'closed';
  elsif q ~ '^(no|si|bueno|si (?:claro|perfecto)|no (?:quedo|esta) resuelt[ao]|todavia tengo (?:una )?duda|necesito mas ayuda|tengo otra pregunta)$' then
    return query select 'Claro, cuéntame qué te falta por resolver y lo revisamos.', 'continue';
  elsif q ~ '(no (me )?sirv|no (se )?resolv|pedido.*incompleto|llego (mal|incompleto|danado|equivocado|roto|abierto)|(?:paquete|producto|caja).*(?:llego|vino|esta|quedo) (?:mal|danad[oa]|rot[oa]|abiert[oa]|incomplet[oa])|(?:recibi|llego).*(?:paquete|producto|caja).*(?:danad[oa]|rot[oa]|abiert[oa]|incomplet[oa])|no me llego|cobro duplicado|no reconozco|fraude|reembolso|garantia|devolucion|pago no aparece)' then
    return query select 'Para revisar ese caso hace falta una persona. Si quieres, toca «Hablar con un asesor»; verá el contexto de este chat.', 'human';
  elsif q ~ '(mismo dia|hoy mismo|(?:lleg|entreg|recib)[a-z]*.*(?:^| )hoy(?: |$)|(?:^| )hoy .*(?:lleg|entreg|recib))'
    and q ~ '(domicilio|envio|entrega|pedido|paquete|cartago|si pido)'
    and q !~ '(cuota|credito|comprobante|flete|precio|(?:mi|mis|este|ese) (?:pedido|pedidos|envio|envios|domicilio|compra|paquete)|ya (?:pedi|compre|hice el pedido)|(?:estado|rastre|seguimiento) (?:de|del))' then
    return query select 'Sí, los domicilios dentro de Cartago se entregan el mismo día. Para otras ciudades, el plazo depende de la transportadora y del destino. Una vez despachado el pedido, puedes consultar la guía en el detalle de Pedidos para seguir el envío.', 'answered';
  elsif q ~ '(envio|envia|envie|mandan|despach|entreg|domicilio)'
    and q ~ '(nacional|fuera (?:de|del municipio de) cartago|otras ciudades|otra ciudad|otros municipios|otro municipio|toda colombia|todo (?:el pais|colombia)|resto del pais)'
    and q !~ '(?:mi|mis|este|ese) (?:pedido|pedidos|envio|envios|guia)|(?:estado|rastre|seguimiento) (?:de|del) (?:mi )?(?:pedido|envio)' then
    return query select
      (case when q ~ '(cuanto(?: tiempo)? (?:puede )?(?:tard|demor)|tiempo de (?:entrega|domicilio)|plazo de entrega)' and q ~ 'domicilio'
        then 'En Cartago, el domicilio suele tardar entre 30 y 60 minutos una vez que el pedido esté listo para salir. Es un estimado y puede variar según la ruta y la disponibilidad de reparto. ' else '' end)
      || 'Para envíos nacionales fuera de Cartago, los productos se pagan de contado y por adelantado mediante transferencia o consignación. AP despacha después de verificar el comprobante. El flete no está incluido: lo pagas aparte, directamente a la transportadora al recibir el paquete, no a AP ni en la app. El plazo depende de la ciudad y la transportadora. Cuando la foto de la guía esté cargada, podrás verla en el detalle del pedido, en Pedidos.',
      'answered';
  elsif q ~ '(marc(?:ar|o|arlo|amos).*(?:entregad|recibid)|confirm(?:ar|o|arlo).*(?:recib|entrega)|(?:sub(?:ir|o)|adjunt(?:ar|o)|agreg(?:ar|o)|envi(?:ar|o)).*fotos?.*(?:paquete|recepcion|entrega)|fotos?.*(?:estado|condicion).*(?:paquete|producto)|cuantas fotos.*(?:recib|entreg|paquete))'
    and q !~ '(credito|comprobante|cedula)' then
    return query select 'Cuando recibas el paquete, abre Pedidos, entra al detalle y marca el pedido como entregado. Si quieres, puedes adjuntar hasta 4 fotos para mostrar cómo llegó. Las fotos son opcionales.', 'answered';
  elsif q ~ '(flete|(?:costo|valor|precio|cuanto cuesta|cuanto vale|cuanto (?:me )?cobra).*(?:transporte|envio)|quien (?:paga|cobra).*(?:envio|transporte)|(?:donde|a quien|como).*(?:pagar|pago).*(?:envio|transporte)|se paga.*(?:transportadora|el envio))'
    and q !~ '(mora|cuota|deuda|saldo|cartago local|dentro de cartago)' then
    return query select 'Para envíos nacionales fuera de Cartago, el flete se paga aparte y directamente a la transportadora al recibir el paquete. No lo pagas a AP ni en la app. Los productos sí se pagan antes del despacho, por transferencia o consignación, y AP verifica el comprobante. No puedo confirmar un valor de flete desde este chat.', 'answered';
  elsif q ~ '(guia (?:de (?:envio|transporte|seguimiento)|del (?:envio|pedido))|(?:mi|la) guia|numero de guia|foto de (?:la )?guia|ver (?:la )?guia)'
    and q !~ '(cuota|deuda|credito|garantia)' then
    return query select 'Para un envío fuera de Cartago, abre Pedidos y entra al detalle de tu pedido. Cuando se haya despachado y esté cargada la foto de la guía, podrás verla allí. Si aún no aparece, revisa el estado del pedido.', 'answered';
  elsif q ~ '(cuanto(?: tiempo)? (?:puede |se )?(?:tard|demor|dura|toma)|(?:tiempo|plazo|horario) (?:estimado )?(?:de|del) (?:entrega|domicilio)|(?:en cuanto|cuantas horas).*(?:lleg|tard|demor))'
    and q ~ '(domicilio|entrega|cartago)'
    and q !~ '(nacional|fuera (?:de|del municipio de) cartago|otra ciudad|otras ciudades|(?:mi|mis|este|ese) (?:pedido|pedidos|envio|envios|domicilio)|me llega|mi compra)' then
    return query select 'En Cartago, el domicilio suele tardar entre 30 y 60 minutos una vez que el pedido esté listo para salir. Es un estimado y puede variar según la ruta y la disponibilidad de reparto. Si ya hiciste el pedido, abre Pedidos para ver su estado.', 'answered';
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
  elsif q ~ '(donde.*pedido|estado.*pedido|rastre|pedido.*(estado|envio|llega)|cuando.*llega|despach|(?:cuanto|en cuanto).*(?:tard|demor|lleg).*(?:mi|este|ese) (?:pedido|envio|domicilio)|(?:mi|este|ese) (?:pedido|envio|domicilio|paquete).*(?:hoy|mismo dia)|(?:ya pedi|compre|hice el pedido).*(?:lleg|entreg|recib).*(?:hoy|mismo dia))' then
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
  elsif q ~ '^(muy )?bien( gracias)?( y tu)?$|^(todo (muy )?bien|bien gracias) ?$' then
    return query select '¡Me alegra! Cuéntame qué necesitas o elige una de las opciones de abajo.', 'greeting';
  elsif q ~ '^(hol+a+|(hol+a+ )?(muy )?(buen dia|buenos dias|buenas tardes|buenas noches|buenas)|(hol+a+ )?(que tal|como estas|como estan|como va todo|saludos))( (que tal|como estas|como estan|como va todo))?( (equipo( (ap|de ap))?|ap|asistente( ap)?|a todos))?$' then
    return query select '¡Hola! ¿Cómo estás? Espero que estés muy bien. ¿En qué te puedo ayudar hoy? Puedes escribirme o elegir una opción de abajo.', 'greeting';
  else
    return query select 'Quiero ayudarte, pero todavía no entendí bien la consulta. ¿Me cuentas un poquito más? Por ejemplo, si es sobre un pedido, un producto, una cuota o un comprobante.', 'unknown';
  end if;
end
$function$;
