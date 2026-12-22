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
  elsif q ~ '(?:cupo|credito)' and q ~ '(?:transfer.*(?:cuenta banc|otra tienda|efectivo)|retir.*(?:cupo|dinero|efectivo)|(?:cupo|credito).*(?:sacar en efectivo|comprar(?:le)? a otra tienda|otro comercio)|(?:prestamo|desembolso).*(?:cuenta banc|efectivo))' then
    return query select 'Por ahora el cupo solo se usa para compras elegibles a crédito en AP Accesorios. No puedes transferirlo a una cuenta bancaria, retirarlo en efectivo ni usarlo en otra tienda. Si se habilita una modalidad nueva, sus condiciones se informarán en la app.', 'answered';
  elsif q ~ '(?:solicitud|pedido) de credito|solicitud de cupo' and q ~ '(?:no (?:la )?(?:hice|solicite|reconozco|pedi|envie)|no fui yo|sin (?:pedir|solicitar|autoriz))' then
    return query select 'Si ves una solicitud de crédito que no reconoces, no la confirmes ni compartas información. Toca «Hablar con un asesor» para que AP la investigue. Si sospechas que alguien entró en tu cuenta, cambia tu contraseña desde un dispositivo seguro.', 'human';
  elsif q ~ '(?:saldo|cupo|deuda)' and q ~ '(?:diferente|distinto|no coincide|no cuadra).*(?:chat|creditos)|(?:chat|creditos).*(?:diferente|distinto|no coincide|no cuadra)' then
    return query select 'Abre Créditos y actualiza la pantalla para revisar el saldo y el estado de tus comprobantes. Si la cifra sigue sin coincidir con lo que te dije, no pagues con base en una cifra dudosa. Toca «Hablar con un asesor» para que el Equipo AP concilie los valores.', 'human';
  elsif q ~ '(?:recordatorio|aviso|notificacion)' and q ~ '(?:despues de pagar|ya pague|comprobante.*(?:pendiente|revision)|pago otra vez|volver a pagar)' then
    return query select 'No pagues otra vez. Si tu comprobante aparece «Pendiente» en Créditos, ya está enviado y falta que lo revise el Equipo AP. El saldo se actualiza solo cuando lo verifican. Si no aparece el comprobante o ya te lo rechazaron, revisa el detalle antes de intentar de nuevo.', 'answered';
  elsif q ~ '(?:whatsapp|whats app|wasap|wpp)' and q ~ '(?:reclama|codigo|pidio|pide|escrib|pasar|suplant|contact|mensaje|pagar|transfer)' then
    return query select 'AP no atiende ni pide códigos o pagos por WhatsApp. No respondas, no abras enlaces y no compartas códigos ni hagas transferencias. Usa «Hablar con un asesor» desde la app oficial. Si ya compartiste datos, cambia tu contraseña y, si hay un pago en riesgo, contacta de inmediato a tu entidad financiera.', 'human';
  elsif q ~ '(?:^| )(?:perdi|perdido|robaron|robo|extravi[a-z]*).*(?:celular|telefono|movil)|(?:celular|telefono|movil).*(?:perdi|robad|extravi)' and q ~ '.*' then
    return query select 'En un dispositivo seguro, abre la app oficial y usa «¿Olvidaste tu contraseña?» para cambiarla. Una vez que entres, usa «Cerrar sesión» para revocar las demás sesiones; el acceso que ya estaba abierto puede tardar en caducar. Activa también el bloqueo remoto del teléfono si lo tienes disponible. Si ves movimientos que no reconoces, toca «Hablar con un asesor».', 'human';
  elsif q ~ '(?:comprobante|recibo)' and q ~ '(?:no sube|no carga|no se subio|no envia|no se envio|datos moviles|wifi|error al (?:subir|adjuntar|cargar))' then
    return query select 'Revisa si el comprobante aparece en Créditos si era una cuota, o en Pedidos si era la compra. Si figura «Pendiente», ya lo recibimos: no lo envíes otra vez. Si no aparece y la app mostró un error, conéctate a una red estable y vuelve a adjuntar el mismo comprobante. No repitas el pago.', 'answered';
  elsif q ~ '(?:\ycae (?:hoy|ya)\y|\ysi cae\y|\ypaila\y|(?:eso|esa cosa) (?:si )?(?:llega|llegaria) hoy)' and q ~ '.*' then
    return query select '¿Te refieres a un pedido que ya hiciste o quieres saber cuánto tardaría una compra nueva? Si ya compraste, puedes consultar su estado en Pedidos. Si aún no compras, dime si la entrega sería en Cartago o en otra ciudad. Así te oriento sin inventar una fecha.', 'continue';
  elsif q ~ '(?:apeople|ap people|coment(?:a|e|o)[a-z]*)' and q ~ '(?:nombre.*coment|coment.*nombre|(?:edit|borr|elimin).*(?:comentario)|(?:comentario).*(?:edit|borr|elimin))' then
    return query select 'Tu nombre aparece junto a tus comentarios nuevos de APeople. Para retirar uno tuyo, abre la publicación, entra a Comentarios, toca «Eliminar» y confirma. No puedes editar un comentario ya publicado ni eliminar los de otras personas.', 'answered';
  elsif q ~ '(?:resena|opinion|valoracion)' and q ~ '(?:todavia no|aun no|no he|antes de|sin (?:recib|confirm)).*(?:recib|entreg)|(?:resena|opinion).*(?:sin entrega|antes de recibir)' then
    return query select 'La reseña de tu compra se habilita cuando confirmas en Pedidos que recibiste el producto. Antes de eso, sí puedes preguntar o comentar en las reseñas publicadas en APeople.', 'answered';
  elsif q ~ '(?:audifon|televisor|tv)' and q ~ '(?:salida optica|audio optico|toslink)' then
    return query select 'Los audífonos Bluetooth no se conectan directamente a una salida óptica. Si tu televisor solo tiene esa salida, revisa si admite un transmisor compatible. Puedo orientarte mejor si me dices la referencia exacta de los audífonos y el modelo del televisor.', 'answered';
  elsif q ~ '(?:peso|medidas|dimensiones|tamano|precio)' and q ~ '(?:empacad|embalaj|peso del paquete|medidas del paquete|dimensiones del paquete)' then
    return query select 'El precio del producto está en Catálogo. No tengo un peso ni unas medidas confirmadas del paquete: se determinan al prepararlo para despacho. El costo definitivo del envío lo informa la transportadora en la guía.', 'answered';
  elsif q ~ '(?:color|tono)' and q ~ '(?:luz natural|luz del dia|se ve distint|no coincid|motivo de cambio|cambio.*foto|diferente.*foto)' then
    return query select 'El tono puede verse distinto según la luz o la pantalla. Si el color recibido no corresponde a la referencia que pediste o quieres consultar un cambio, toca «Hablar con un asesor». El Equipo AP revisará qué recibiste y qué opciones tienes.', 'human';
  elsif q ~ '(?:cobraron dos veces|cobraron doble|cobro duplicado|doble cobro|(?:dos pedidos|varios pedidos).*(?:mismo comprobante)|mismo comprobante.*(?:dos pedidos|varios pedidos)|(?:transferi|consigne|pague) (?:de mas|mas (?:del|de lo|de la)).*(?:pedido|compra|monto|valor))' and q ~ '.*' then
    return query select 'Cada pedido se cobra una sola vez. Si ves dos cobros, pagaste de más o usaste el mismo comprobante en dos pedidos, no vuelvas a pagar. Toca «Hablar con un asesor» para que el Equipo AP revise los pedidos y los pagos. No adjuntes comprobantes en el chat.', 'human';
  elsif q ~ '(?:otra cuenta|cuenta equivocada|destinatario equivocado|cuenta incorrecta)' and q ~ '(?:pague|pagar|transfer|consigna|pago|gire)' then
    return query select 'Si transferiste a una cuenta distinta de la que muestra la app, contacta cuanto antes a tu entidad de pago para verificar si puede gestionar el error. Toca «Hablar con un asesor» para que AP compruebe si recibió algo. No puedo prometer recuperar el dinero ni te recomiendo repetir el pago antes de aclararlo.', 'human';
  elsif q ~ '(?:comprobante|transferencia|consignacion)' and q ~ '(?:nombre de otra persona|nombre de un tercero|(?:otra persona|tercero|familiar|amigo) (?:pago|hizo el pago|transfirio)|(?:pago|transfirio) (?:mi )?(?:mama|papa|pareja|hermano))' then
    return query select 'Sí, puedes adjuntar en el pedido un comprobante a nombre de otra persona. El Equipo AP verificará que el pago haya llegado a la cuenta indicada, coincida con el importe y no se haya usado en otro pedido. No subas el comprobante al chat.', 'answered';
  elsif q ~ '(?:pedido|compra).*(?:cancel|anul)|(?:cancel|anul).*(?:pedido|compra)' and q ~ '(?:transfer|consign|ya pague|despues de pagar|devolucion|plata)' then
    return query select 'Si tu pedido aparece cancelado y ya transferiste, no repitas el pago. Toca «Hablar con un asesor» para que el Equipo AP verifique qué pasó y te confirme cómo procede el pago. No puedo prometer un reintegro sin revisar el caso.', 'human';
  elsif q ~ '(?:transportadora|flete|envio|mensajeria)' and q ~ '(?:cobr[ao].*(?:mas|de mas|diferente|esperaba)|cobro.*(?:incorrecto|excesivo)|costo.*no coincide)' then
    return query select 'Compara lo que te cobraron con el valor de la guía en Pedidos. Si no coincide, solicita el detalle a la transportadora por sus canales oficiales. También puedes tocar «Hablar con un asesor» si necesitas ayuda para revisar la diferencia.', 'human';
  elsif q ~ '(?:guia|rastreo|seguimiento|transportadora).*(?:entregad|recibid)|(?:entregad|recibid).*(?:guia|rastreo|seguimiento|transportadora)' and q ~ '(?:no (?:lo )?(?:recibi|recibio|recibo)|no (?:me )?(?:llego|ha llegado)|nunca (?:llego|recibi)|no tengo)' then
    return query select 'El rastreo de la transportadora y la confirmación en AP son distintos. Si la guía dice «entregado» y no tienes el paquete, no confirmes la recepción en la app. Consulta el número de guía con la transportadora y toca «Hablar con un asesor» para que AP también haga seguimiento.', 'human';
  elsif q ~ '(?:direccion|nomenclatura|mapa|maps)' and q ~ '(?:no (?:aparece|sale|tiene numero|tengo numero)|sin numero|sin nomenclatura|referencia de ubicacion|ubicacion por)' then
    return query select 'Si no puedes indicar la dirección con la nomenclatura habitual, toca «Hablar con un asesor» antes de comprar. El Equipo AP te dirá cómo dar una referencia de ubicación de forma segura. No publiques tu dirección completa ni tu ubicación exacta en este chat.', 'human';
  elsif q ~ '(?:porter[oa]|porteria|recepcion(?:ista)?|conserje)' and q ~ '(?:paquete|pedido|recibir|entreg|dejar|marcar)' then
    return query select 'Sí. Antes de confirmar, en «¿Quién recibirá el pedido?» puedes identificar al portero o elegir que lo reciba cualquier persona en la dirección. En la app confirma la recepción solo cuando tú tengas el paquete.', 'answered';
  elsif q ~ '(?:no quiero pagar|no voy a pagar|no acepto pagar|rechaz|no recibir).*(?:flete|envio|paquete)|(?:flete|envio|paquete).*(?:rechazar|no quiero pagar|me niego a pagar)' and q ~ '.*' then
    return query select 'Fuera de Cartago, normalmente el flete se paga a la transportadora al recibir. Si el cobro es distinto al de la guía o estás pensando en rechazar el paquete, toca «Hablar con un asesor» para revisar tu compra y qué opciones tienes. Rechazarlo no genera un reembolso automático.', 'human';
  elsif q ~ '(?:caja|paquete|empaque|embalaje|producto)' and q ~ '(?:mojad[oa]|humed|empapad[oa]|huele a humedad)' then
    return query select 'Toma fotos del empaque y guarda la guía. Si el producto electrónico se mojó, no lo enciendas ni lo cargues. Si es un envío nacional y aún no confirmaste la recepción, puedes reportar la novedad y adjuntar fotos en Pedidos. Reporta también a la transportadora y toca «Hablar con un asesor» para que AP revise el caso.', 'human';
  elsif q ~ '(?:guia|rastreo|transportadora)' and q ~ '(?:otra ciudad|ciudad distinta|ciudad incorrecta|ciudad equivocada|destino (?:incorrecto|equivocado|distinto)|no coincide.*(?:ciudad|destino))' then
    return query select 'Si la ciudad que figura en la guía es distinta a la de tu pedido, no confirmes la recepción. Consulta el número de guía en Pedidos y toca «Hablar con un asesor» para que AP revise el destino con la transportadora.', 'human';
  elsif q ~ '(?:falt[a-z]* (?:una|un|la|el|alguna) (?:pieza|parte|accesorio|cable)|(?:pieza|accesorio).*(?:falt|no (?:vino|llego|estaba))|(?:pedido|paquete).*(?:falt|incomplet))' and q ~ '(?:dias despues|despues de|ya (?:abri|confirme|recibi)|varios dias)' then
    return query select 'Sí, repórtalo en cuanto lo notes. Conserva el empaque y las fotos si las tienes, y toca «Hablar con un asesor» para que el Equipo AP revise qué faltó y te diga qué opciones hay. Si fue un envío nacional, también puedes reportarlo a la transportadora.', 'human';
  elsif q ~ '(?:junt|unir|agrupar|consolid|combinar)' and q ~ '(?:dos pedidos|pedidos separados|varios pedidos|una sola guia|mismo paquete)' then
    return query select 'Podemos revisar si es posible juntar pedidos para enviarlos con una sola guía. Toca «Hablar con un asesor» antes de que salgan: el Equipo AP debe confirmar que coincidan el destino y las condiciones de despacho. La app no los une automáticamente.', 'human';
  elsif q ~ '(pedido.*incompleto|llego (?:mal|incompleto|danado|equivocado|roto|abierto)|(?:paquete|producto|caja).*(?:llego|vino|esta|quedo) (?:mal|danad[oa]|rot[oa]|abiert[oa]|incomplet[oa])|(?:recibi|llego).*(?:paquete|producto|caja|pedido).*(?:danad[oa]|rot[oa]|abiert[oa]|incomplet[oa]))' then
    select s.status,s.shipping_scope into sale from public.sales s where s.customer_id=cust order by s.sale_date desc,s.id desc limit 1;
    if sale.shipping_scope='national' and sale.status='shipped'
      and q !~ '(?:ya (?:confirm|marc)|(?:estado|figura|aparece).*(?:entregado|recibido)|(?:domicilio|pedido) (?:local|en cartago)|(?:dentro de|aqui en) cartago|(?:pedido|envio) anterior|otro (?:pedido|envio))' then
      return query select 'Si te refieres a tu envío nacional más reciente, que figura en camino, y ya recibiste el paquete: abre Pedidos → Confirmar que recibí mi pedido y marca «El producto llegó dañado o incompleto». Escribe una observación y un teléfono de contacto en ese formulario. Puedes adjuntar hasta 4 fotos opcionales. El equipo podrá revisar el reporte. Para otro pedido o si ya confirmaste la entrega, dime y lo revisamos con un asesor.', 'answered';
    else
      return query select 'Siento que haya llegado así. Toca «Hablar con un asesor» para que el equipo revise el caso. No envíes datos de contacto ni documentos por este chat.', 'human';
    end if;
  elsif q ~ '(?:recib[aeir]|entreg).*(?:otra persona|cualquier persona|alguien mas)|(?:otra persona|cualquier persona|alguien mas).*(?:recib|entreg)|no (?:voy a estar|estare) en casa' then
    if q ~ '(?:ya (?:confirme|hice|pedi|envie)|pedido (?:confirmado|ya enviado))' then
      return query select 'Si ya confirmaste el pedido y quieres cambiar quién recibe, toca «Hablar con un asesor» para revisarlo. Confirma la recepción solo cuando sepas que el pedido llegó.', 'human';
    end if;
    return query select 'Sí. En Carrito → Datos de entrega, puedes indicar que lo reciba cualquier persona en la dirección o escribir el nombre de quien recibe. También puedes dejar instrucciones para ese pedido. Confirma la recepción en tu cuenta solo cuando sepas que el pedido llegó.', 'answered';
  elsif q ~ '(?:transportadora|transportador|repartidor|mensajero).*(?:no.*(?:encuentr|ubica)|direccion.*(?:incorrect|error))|(?:no (?:encuentran|ubican)|direccion no (?:encontrada|ubicada)).*(?:direccion|transportadora)' then
    return query select 'Si la transportadora no encuentra tu dirección, comunícate con ella por sus canales oficiales usando el número que aparece en la guía de Pedidos. Evita publicar la dirección o la guía completa en el chat.', 'answered';
  elsif q ~ '(?:marqu|confirm|puse|seleccion).*(?:entregad|recib).*(?:error|accident|equivoc|sin recibir)|(?:error|accident|equivoc).*(?:marqu|confirm).*(?:entregad|recib)' then
    return query select 'Si marcaste el pedido como entregado por error, toca «Hablar con un asesor». El Equipo AP puede revisar el pedido contigo desde este chat. No intentes confirmar una segunda vez.', 'human';
  elsif q ~ '(?:fotos?|imagen(?:es)?).*(?:despues de|ya (?:confirme|recibi|marque)).*(?:entreg|recepcion|recib)|(?:ya (?:confirme|marque)|despues de confirmar).*(?:entreg|recepcion|recib).*(?:fotos?|imagen)' then
    return query select 'En un envío nacional puedes adjuntar hasta cuatro fotos opcionales al confirmar que recibiste el pedido. Si ya confirmaste y necesitas agregar evidencia, toca «Hablar con un asesor» para revisar cómo enviarla.', 'human';
  elsif q ~ '(?:correg|correccion|reemplaz|reenvi|volver a enviar).*(?:foto|selfie|cedula|document).*(?:solicitud|credito)|(?:solicitud|credito).*(?:correg|correccion|reemplaz|reenvi).*(?:foto|selfie|cedula|document)' then
    return query select 'En Créditos, abre la solicitud que aparece con «Requiere correcciones». Revisa qué foto te pidieron corregir, toca el campo para adjuntar esa foto o tomarla de nuevo y vuelve a enviar la solicitud. Sube las fotos solo en ese formulario, no en el chat.', 'answered';
  elsif q ~ '(?:cancel|rechaz|retir).*(?:solicitud|credito).*(?:volver|nueva|otra vez|de nuevo)|(?:volver|nueva|otra vez|de nuevo).*(?:solicitud|credito).*(?:cancel|rechaz|retir)' then
    return query select 'Si cancelaste una solicitud o fue rechazada, puedes volver a solicitar crédito desde Créditos cuando la opción esté disponible. Revisa el motivo anterior y corrige lo que corresponda. Una nueva solicitud no garantiza aprobación.', 'answered';
  elsif q ~ '(?:pague|cancele|liquide|verific).*(?:deuda|todo|credito).*(?:cupo|limite)|(?:cupo|limite).*(?:despues de pagar|pague todo|deuda en cero)' then
    return query select 'El cupo se actualiza cuando el administrador verifica el comprobante, no al subirlo. El aumento de $50.000 COP se aplica si ese pago deja toda la deuda en cero y enviaste el comprobante a más tardar el día de vencimiento de la última cuota. Un atraso anterior no impide el aumento. Consulta el resultado en Créditos.', 'answered';
  elsif q ~ '(?:abon|pagu|pagar).*(?:dinero de mas|mas de (?:la|mi) cuota|excedente).*(?:cuotas?|recalcul|aplic)|(?:cuotas?|excedente).*(?:abono extra|dinero de mas|excedente)' then
    return query select 'Cuando el administrador verifica un abono mayor a la cuota, el excedente cubre las siguientes cuotas en orden. Si alcanza para cubrir una completa, queda pagada; si cubre solo una parte, baja lo que falta de esa cuota. Consulta los importes actualizados en Créditos.', 'answered';
  elsif q ~ '(?:abon|pag).*(?:menos (?:de|que)|menor (?:a|que|de)).*(?:cuota|minimo)|(?:cuota|minimo).*(?:abon|pag).*(?:menos|menor)' then
    return query select 'No. En Créditos puedes hacer un pago desde el saldo pendiente de la cuota hasta el total de la deuda. Revisa el monto mínimo que muestra la app antes de transferir.', 'answered';
  elsif q ~ '(?:no (?:me )?(?:llega|llego|recibo)|sin recibir|no veo).*(?:correo|email|mail).*(?:confirm|verific)|(?:correo|email|mail).*(?:confirm|verific).*(?:no (?:llega|llego|recibo|aparece))' then
    return query select 'Revisa correo no deseado y verifica que escribiste bien el correo al registrarte. Si puedes entrar a Ayuda AP desde una sesión abierta y el mensaje aún no llega, toca «Hablar con un asesor». Si todavía no puedes iniciar sesión, el chat interno no está disponible. Nunca compartas tu contraseña ni códigos.', 'human';
  elsif q ~ '(?:cuotas? vencid|credito vencid|cupo vencid|cupo agotad|no tengo cupo|me qued[eé] sin cupo|sin cupo disponible|no me alcanza el cupo|en mora|cuotas? atrasad|cupo.*(?:vencio|agot|no alcanza)|(?:venci[o]?|agote|agoto|agotar).*(?:cupo|credito))'
    and q ~ '(?:compr|pedid|pago de contado|contra ?entrega|financiar|solicit.*credito)' and q !~ '(?:pagar hoy|ponerme al dia|cuanto.*deuda|cuanto.*debo|saldo total)' then
    return query select 'Sí puedes hacer pedidos de contado aunque tengas cuotas vencidas o no tengas cupo suficiente. En Cartago puedes elegir transferencia o pago contra entrega, según el pedido. Fuera de Cartago el producto se paga por adelantado por transferencia o consignación; el flete se paga a la transportadora al recibir. Si tienes cuotas vencidas, el crédito vuelve a estar disponible cuando el pago que te pone al día se verifica y tienes cupo suficiente.', 'answered';
  elsif (q ~ '(?:direccion|domicilio|ubicacion|quien recibe|telefono de entrega)' and q ~ '(?:otra|distinta|diferente|no estoy en casa|no sea mi casa|para este pedido|en el carrito|datos de entrega|en donde estoy|escoger|indicar|antes de (?:pagar|comprar|confirmar))')
     and q !~ '(?:ya (?:pedi|confirme|hice|compre|pague)|pedido (?:en camino|confirmado|despachado)|guia|transportadora)' then
    return query select 'Sí. En Carrito → Datos de entrega, escribe la ciudad, dirección, barrio y teléfono para ese pedido. Puedes indicar quién recibe o permitir que lo reciba cualquier persona en la dirección y añadir una instrucción para la entrega. No cambia la dirección de tu perfil. Revisa todo antes de continuar al pago.', 'answered';
  elsif q ~ '(?:cambi|edit|actualiz|modific|correg).*(?:mi (?:telefono|correo|email|direccion|perfil|informacion)|mis datos).*(?:app|cuenta|perfil|telefono|correo|direccion)|(?:cambi|edit|actualiz|modific).*(?:mi telefono|mi (?:correo|email)|mis datos|mi perfil)$' then
    return query select 'En la parte superior de Catálogo, toca «Editar mi perfil». Puedes guardar un teléfono, dirección, barrio o ciudad nuevos para pedidos futuros. Para cambiar tu correo de ingreso, solicita el cambio en esa misma pantalla y confirma los enlaces que recibas. Tus pedidos ya confirmados no cambian.', 'answered';
  elsif q ~ '(?:elimin|borr|cerrar definitivamente|suprim).*(?:cuenta|datos personales)|(?:revis|consult|acced).*(?:mis datos|datos personales)|(?:mis datos|datos personales).*(?:revis|elimin|borr)' then
    return query select 'Para solicitar la eliminación de tu cuenta o revisar tus datos personales, toca «Hablar con un asesor». El Equipo AP te indicará cómo tramitarlo de forma segura. No envíes cédula, contraseñas ni códigos aquí.', 'human';
  elsif q ~ '(?:^| )(?:original(?:es)?|autentic[oa]s?|replicas?|1 1)(?: |$)' and q !~ '(comprobante|cedula|factura|garantia|devolucion|reembolso|no me llego|llego danad|llego rot|diferencia|comparar|estuche)' then
    return query select 'Algunas referencias de AP no son originales. Si una ficha indica «1.1», no es un producto original de la marca. Le pasé tu consulta al Equipo AP para que te confirme si tiene la referencia original que buscas. Te responderán aquí mismo.', 'handoff';
  elsif q ~ '(?:^| )(?:garantias?|garantizado)(?: |$)' then
    return query select 'Si tienes una falla o dudas sobre la garantía aplicable a tu compra, toca «Hablar con un asesor» para revisar tu caso con el Equipo AP. Esto no limita tus derechos como consumidor.', 'human';
  elsif q ~ '(?:avis|notific|alert|reserv|reposici|reponen|vuelv[ea]).*(?:agotad|stock|disponib|inventario|haber|producto)|(?:agotad|stock|reposici).*(?:avis|notific|alert|reserv)' then
    return query select 'No tengo un aviso automático de reposición para activar desde aquí. Si quieres consultar una referencia agotada, toca «Hablar con un asesor». No te puedo confirmar una fecha de reposición ni reservarla automáticamente.', 'human';
  elsif q ~ '(?:descuent|rebaj|precio por mayor|mayorista).*(?:unidades|cantidad|varios|varias|volumen|mayor)|(?:varias unidades|varios productos|comprar (?:dos|tres|muchos)).*(?:descuent|rebaj)|^precio por mayor$' then
    return query select 'No aplicamos descuentos por comprar varias unidades. El precio base de cada unidad es el que ves en Catálogo.', 'answered';
  elsif q ~ '(?:precio|vale|cuesta).*(?:apeople|publicacion|feed)|(?:apeople|publicacion|feed).*(?:precio|vale|cuesta)' then
    return query select 'El precio base es el mismo en APeople y en Catálogo. Antes de comprar, confirma en la ficha de Catálogo el precio vigente de esa referencia y, si eliges crédito, revisa el total.', 'answered';
  elsif q ~ '(?:imagen|foto).*(?:igual|exact|coincid|mostrar|muestr|correspond).*(?:modelo|color|producto|referencia)|(?:modelo|color|producto|referencia).*(?:igual|coincid|correspond).*(?:imagen|foto)|(?:lo que (?:veo|se ve)|tal cual).*(?:foto|imagen)|(?:foto|imagen).*(?:color|variante).*(?:recib|lleg|entreg)' then
    return query select 'La foto del Catálogo corresponde a la referencia publicada. Revisa el color y el modelo en la ficha antes de confirmar; el tono puede verse distinto según la iluminación o la pantalla.', 'answered';
  elsif q ~ '(?:diferencia|comparar|compara|que cambia|cual conviene|cual es mejor).*(?:referencia|modelo|version|opcion)|(?:modelo|referencia|version).*(?:diferencia|comparar)' then
    return query select 'Dime los nombres de las dos referencias tal como aparecen en Catálogo y qué te interesa comparar. Revisa en sus fichas el precio, la descripción y si incluyen estuche. Un precio más alto no confirma que el producto o el estuche sea original.', 'continue';
  elsif q ~ '(?:contado.*credito|credito.*contado).*(?:mismo pedido|misma compra)|(?:parte.*contado.*parte.*credito|parte.*credito.*parte.*contado)|(?:combinar|mezclar|mixto).*(?:contado|credito)' then
    return query select 'No se puede dividir un mismo pedido entre contado y crédito. Escoge una sola modalidad para todo el pedido. El crédito está disponible solamente en Cartago y si tienes un cupo aprobado y habilitado.', 'answered';
  elsif q ~ '(?:^| )(?:factura|facturacion|facturan|factur[ae]n)(?: |$)' then
    return query select 'Por ahora no puedo generar ni enviar una factura automática desde Ayuda AP. Si necesitas la factura de una compra, toca «Hablar con un asesor» para que el Equipo AP revise tu pedido. No compartas documentos ni datos bancarios por aquí.', 'human';
  elsif q ~ '(?:dos|2|varias|multiples|distintas|diferentes).*(?:transferencias|consignaciones)|(?:divid|separ).*(?:transferencia|consignacion)|(?:transferencias|consignaciones).*(?:distintas|diferentes)' then
    if q ~ '(?:ya (?:hice|pague|transferi|consigne)|(?:mande|envie) dos transferencias)' then
      return query select 'Si ya hiciste dos transferencias, no vuelvas a pagar. Toca «Hablar con un asesor» para que revise tu pedido sin que subas comprobantes al chat.', 'human';
    end if;
    return query select 'Para un pedido de contado, el pago se hace en una sola transferencia o consignación. Adjunta el comprobante al confirmar el pedido. Si ya hiciste dos transferencias, dime para orientarte sin que tengas que volver a pagar.', 'answered';
  elsif q ~ '(?:domingo|festivo|feriado|dias de fiesta).*(?:domicilio|repart|entreg|envio)|(?:domicilio|repart|entreg|envio).*(?:domingo|festivo|feriado)|^(?:abren|trabajan) (?:los )?(?:domingos?|festivos?)' then
    return query select 'Los domicilios de AP en Cartago se hacen entre las 8:00 a. m. y las 6:00 p. m., excepto domingos y festivos. Para envíos nacionales, los tiempos de entrega dependen de la transportadora.', 'answered';
  elsif q ~ '(?:fincas?|veredas?|corregimientos?|zona rural|area rural).*(?:domicilio|entreg|envio|cartago|lleg)|(?:domicilio|entreg|envio|lleg).*(?:fincas?|veredas?|corregimientos?|zona rural|area rural)' then
    return query select 'Podemos revisar entregas a fincas, veredas y corregimientos. El domicilio rural tiene costo. Toca «Hablar con un asesor» para confirmar cobertura y tarifa antes de comprar. No envíes tu dirección completa por este chat.', 'human';
  elsif q ~ '(?:agendar|programar|reservar|coordinar|franja horaria|horario especifico|hora exacta).*(?:domicilio|entrega)|(?:domicilio|entrega).*(?:agendar|programar|franja horaria|hora exacta|horario especifico)' then
    return query select 'Para un domicilio en Cartago puedes pedir una franja entre las 8:00 a. m. y las 6:00 p. m., excepto domingos y festivos. Toca «Hablar con un asesor» para coordinarla. La franja queda confirmada cuando el Equipo AP te responda.', 'human';
  elsif q ~ '(?:recoger|recojo|retirar|retiro|pasar por).*(?:pedido|producto|tienda|local)|(?:tienda|local|punto).*(?:fisic|recoger|retiro)|^puedo ir a la tienda$' then
    return query select 'AP Accesorios es una tienda virtual. No tenemos recogida en tienda ni punto de retiro propio. Recibes tu compra a domicilio.', 'answered';
  elsif q ~ '(?:regalo|regalar|obsequio).*(?:flete|transporte|cobren|sin cobrar|envio pagado)|(?:flete|transporte|envio).*(?:regalo|regalar|obsequio)' then
    return query select 'Sí, puedes enviar un regalo. Normalmente quien recibe paga el flete a la transportadora. Si prefieres que no le cobren, toca «Hablar con un asesor» para acordar por aquí si se puede pagar antes. No hagas una transferencia adicional hasta que el Equipo AP te confirme el valor y cómo hacerlo.', 'human';
  elsif q ~ '(?:guia|rastreo|seguimiento|tracking).*(?:no.*(?:mueve|movimiento|actualiza|aparece|registra|muestras? movimientos?)|sin (?:movimiento|actualizar|actualizacion|registro))|(?:no.*(?:mueve|actualiza|movimiento)|sin movimiento).*(?:guia|rastreo|seguimiento)|(?:como|donde).*(?:rastre|seguir).*(?:guia|transportadora)' then
    return query select 'Abre Pedidos, entra al detalle y consulta el número en la foto de la guía. Usa ese número en la página oficial de la transportadora que figura en ella. AP no muestra los movimientos de la transportadora en tiempo real. La primera actualización puede tardar.', 'answered';
  elsif q ~ '(?:que|cual|con quien).*(?:transportadora|empresa de envio)|(?:interrapidisim|servientrega)|(?:transportadora|empresa de envio).*(?:usan|utilizan|envian|manejan|despachan)' then
    return query select 'Normalmente despachamos con Inter Rapidísimo. Si no cubre el destino, el Equipo AP puede revisar si Servientrega o Envía lo cubren. La transportadora y el número de rastreo aparecen en la guía de tu pedido.', 'answered';
  elsif q ~ '(?:cuanto|costo|valor|precio|tarifa|cotiz|estimar|me cobra).*(?:transportadora|flete|envio).*(?:antes|comprar|pedir|estimad|aproxima)|(?:antes de (?:comprar|pedir)).*(?:flete|envio|transportadora)|(?:cuanto|costo|precio|tarifa|cotiz).*(?:flete|transportadora)|(?:flete|transportadora).*(?:cuanto|estimad|aproxima|cuesta)' then
    return query select 'En envíos nacionales, el flete suele estar entre $10.000 y $20.000 COP, pero no es una tarifa fija ni un máximo garantizado. La transportadora cobra según el destino y el paquete; el valor se confirma en la guía una vez se despacha. Normalmente lo pagas a la transportadora al recibir.', 'answered';
  elsif q ~ '(?:que significa|que quiere decir|diferencia).*(?:proceso de envio|en camino)|^(?:en proceso de envio|en camino)$' then
    return query select '«En proceso de envío» quiere decir que el equipo está coordinando el despacho. «En camino» significa que el pedido ya salió. Si fue un envío nacional, puedes consultar la guía en el detalle de Pedidos.', 'answered';
  elsif q ~ '(?:regalo|regalar|obsequio).*(?:100(?:000| mil)|presupuesto|econ[oó]mic|recomien)|(?:100(?:000| mil)|presupuesto|econ[oó]mic|recomien).*(?:regalo|regalar|obsequio)' then
    return query select 'Si buscas un regalo de hasta $100.000 COP, empieza por Catálogo y compara accesorios, audífonos o bolsos que entren en tu presupuesto. Los precios y la disponibilidad cambian según la referencia. Ese presupuesto no es un tope del catálogo: también hay productos de mayor valor.', 'answered';
  -- Personalized delivery timing. Keep purchase-policy and service exceptions above.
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
  elsif q ~ '(no (me )?sirv|no (se )?resolv|pedido.*incompleto|llego (mal|incompleto|danado|equivocado|roto|abierto)|(?:paquete|producto|caja).*(?:llego|vino|esta|quedo) (?:mal|danad[oa]|rot[oa]|abiert[oa]|incomplet[oa])|(?:recibi|llego).*(?:paquete|producto|caja).*(?:danad[oa]|rot[oa]|abiert[oa]|incomplet[oa])|no me llego|cobro duplicado|no reconozco|fraude|reembolso|garantia|devolucion|pago no aparece)' then
    return query select 'Para revisar ese caso hace falta una persona. Si quieres, toca «Hablar con un asesor»; verá el contexto de este chat.', 'human';
  elsif q ~ '(cancel(?:ar|o|arlo|amos)|anul(?:ar|o|arlo)).*(?:pedido|orden|compra)|(?:pedido|orden|compra).*(?:cancelar|anular)' and q !~ '(solicitud|credito)' then
    return query select 'Una vez enviado el pedido, no puedes cancelarlo tú mismo desde la app. Si lo hiciste por error, el equipo de soporte puede revisar el caso aquí, sin prometer la cancelación.', 'human';
  elsif q ~ '(cambi(?:ar|o|arla)|edit(?:ar|o)|corr(?:egir|ijo)|equivoc|equivoqu|actualiz).*(?:direccion|domicilio)|(?:direccion|domicilio).*(?:cambi|correg|error)' and q !~ '(antes de (?:pagar|comprar|confirmar)|horario)' then
    return query select 'Después de hacer el pedido no se puede editar la dirección de entrega desde la app. Revisa los datos antes de confirmar. Si ingresaste una dirección incorrecta, el equipo de soporte puede revisar tu caso. No compartas la dirección aquí.', 'human';
  elsif q ~ '(cambi(?:ar|o)|edit(?:ar|o)|modific(?:ar|o)|aument(?:ar|o)|reduc(?:ir|o)|quit(?:ar|o)|elimin(?:ar|o)|sac(?:ar|o)).*(?:cantidad|producto|articulo|unidad)|(?:cantidad|producto|articulo|unidad).*(?:quitar|eliminar|cambiar)' and q ~ '(carrito|antes|pagar|confirmar)' then
    return query select 'Sí. En el carrito, puedes cambiar las unidades con los controles de cantidad o quitar un producto antes de confirmar el pedido. Revisa tu selección antes de seguir al pago.', 'answered';
  elsif q ~ '((?:como|donde|pasos).*(?:hag[oa]|hacer|realizar|crear|armar|comprar|pido|pedir).*(?:pedido|compra|app)|(?:^| )como (?:puedo )?comprar(?: desde la app)?$|^como (?:hago )?(?:un|mi) pedido$)' and q !~ '(credito|cancelar|direccion|comprobante|fuera de cartago|nacional)' then
    return query select 'En Catálogo, elige tus productos y agrégalos al carrito. Abre el carrito, revisa la cantidad y confirma los datos de entrega para este pedido. Luego selecciona contado o crédito si está habilitado. Sigue las indicaciones de pago antes de confirmar. Para envíos fuera de Cartago, solo está habilitado el contado con comprobante de transferencia o consignación verificado.', 'answered';
  elsif q ~ '(?:horarios?|que hora|a que horas|desde que hora|hasta que hora).*(?:hacen|repart|entreg|domicilio)|(?:domicili|entreg).*(?:horarios?|hasta que hora)' and q !~ '(otra ciudad|otras ciudades|nacional|mi pedido|fuera de cartago)' then
    return query select 'En Cartago, hacemos domicilios de 8:00 a. m. a 6:00 p. m., excepto domingos y festivos. Normalmente llegan el mismo día y el trayecto suele tomar entre 30 y 60 minutos cuando el pedido ya está listo para salir. Es un estimado, sujeto a la ruta y la disponibilidad.', 'answered';
  elsif q ~ '(?:domicilio|envio|reparto|entrega)' and q ~ 'cartago' and q ~ '(?:gratis|cost[oa]|cobr[ao]|flete|valor|cuanto vale|precio)' and q !~ '(fuera de cartago|nacional|otra ciudad|otras ciudades|de cartago a|desde cartago (?:a|para))' then
    return query select 'El domicilio dentro de Cartago es gratis. Para envíos nacionales fuera de Cartago, el cliente paga el flete directamente a la transportadora al recibir el paquete.', 'answered';
  elsif q ~ '(?:contra ?entrega|en efectivo|al recibir).*(?:cartago|domicilio)|(?:cartago|domicilio).*(?:contra ?entrega|en efectivo|al recibir)' and q !~ '(fuera de cartago|nacional|otra ciudad|otras ciudades)' then
    return query select 'Sí, dentro de Cartago puedes escoger pago contra entrega, si aparece al confirmar tu pedido. También puedes pagar por transferencia o consignación, o usar tu crédito si está aprobado y habilitado.', 'answered';
  elsif q ~ '(?:formas?|metodos?|opciones?|medios?).*(?:pago|pagar)|(?:como|con que).*(?:pagar|pago).*(?:compra|pedido)' and q !~ '(cuota|comprobante|flete|envio|transporte|nacional|fuera de cartago|saldo)' then
    return query select 'Dentro de Cartago puedes pagar de contado por transferencia o consignación, contra entrega, o usar tu crédito si está aprobado y habilitado. En envíos nacionales fuera de Cartago, los productos se pagan por adelantado por transferencia o consignación y AP verifica el comprobante; el flete se paga aparte a la transportadora al recibir.', 'answered';
  elsif q ~ '(transferencia|consignacion).*comprobante|comprobante.*(?:transferencia|consignacion)' and q !~ '(cuota|estado|rechaz|verific|aprobaron|cuando.*actualiza|revision|flete|nacional|fuera de cartago)' then
    return query select 'Al confirmar tu compra, selecciona contado y luego transferencia o consignación. Revisa los datos del medio elegido y adjunta el comprobante en la sección de pago del pedido. No envíes comprobantes por el chat.', 'answered';
  elsif q ~ '(?:aument|increment|sum|sube|subir|mejorar).*(?:cupo|limite)|(?:cupo|limite).*(?:aument|increment|sube|subir)|(?:liquid|pago todo|pago toda|pago completo|pago mi deuda).*(?:limite|cupo)' and q !~ '(disponible|saldo pendiente|cuanto debo hoy)' then
    return query select 'El cupo sube $50.000 COP cuando se verifica el pago que deja toda la deuda en cero y el comprobante se envió a más tardar el día de vencimiento de la última cuota. Un atraso en una cuota anterior no impide el aumento. Los abonos parciales no lo generan. Puedes consultar el cupo y el saldo en Créditos.', 'answered';
  elsif q ~ '(?:cuanto(?: cupo| credito)?|cupo inicial|limite inicial).*(?:solicit|aprob|prest|pedir)|(?:cuanto|cuando|tiempo|tard|demor).*(?:aprobacion|aprueban|aprobar|revisan).*(?:solicitud|credito|cupo)' and q !~ '(?:mi|esta|esa|ultima) solicitud|estado.*solicitud|pedido' then
    return query select 'Puedes solicitar un cupo inicial de hasta $100.000 COP. El administrador revisa la solicitud; suele tomar unos minutos cuando está disponible, pero no es automático ni hay un tiempo fijo o garantía de aprobación. Ve a Créditos para ver el estado.', 'answered';
  elsif q ~ '(mismo dia|hoy mismo|(?:lleg|entreg|recib)[a-z]*.*(?:^| )hoy(?: |$)|(?:^| )hoy .*(?:lleg|entreg|recib))'
    and q ~ '(domicilio|envio|entrega|pedido|paquete|cartago|si pido)'
    and q !~ '(cuota|credito|comprobante|flete|precio|(?:mi|mis|este|ese) (?:pedido|pedidos|envio|envios|domicilio|compra|paquete)|ya (?:pedi|compre|hice el pedido)|(?:estado|rastre|seguimiento) (?:de|del))' then
    return query select 'En Cartago, los pedidos que se confirman dentro del horario de domicilios se programan para el mismo día. Hacemos domicilios de 8:00 a. m. a 6:00 p. m., excepto domingos y festivos. Una vez listo para salir, el trayecto suele tomar de 30 a 60 minutos; no puedo confirmar una hora exacta. Para otras ciudades, el plazo depende de la transportadora y el destino; puedes ver la guía en el detalle de Pedidos cuando esté cargada.', 'answered';
  elsif q ~ '(envio|envia|envie|mandan|despach|entreg|domicilio)'
    and q ~ '(nacional|fuera (?:de|del municipio de) cartago|otras ciudades|otra ciudad|otros municipios|otro municipio|toda colombia|todo (?:el pais|colombia)|resto del pais)'
    and q !~ '(?:mi|mis|este|ese) (?:pedido|pedidos|envio|envios|guia)|fotos?.*(?:adjuntar|confirmar|recepcion)|(?:adjuntar|confirmar).*fotos?|(?:estado|rastre|seguimiento) (?:de|del) (?:mi )?(?:pedido|envio)' then
    return query select
      (case when q ~ '(cuanto(?: tiempo)? (?:puede )?(?:tard|demor)|tiempo de (?:entrega|domicilio)|plazo de entrega)' and q ~ 'domicilio'
        then 'En Cartago, el domicilio suele tardar entre 30 y 60 minutos una vez que el pedido esté listo para salir. Es un estimado y puede variar según la ruta y la disponibilidad de reparto. ' else '' end)
      || 'Para envíos nacionales fuera de Cartago, los productos se pagan de contado y por adelantado mediante transferencia o consignación. AP despacha después de verificar el comprobante. El flete no está incluido: lo pagas aparte, directamente a la transportadora al recibir el paquete, no a AP ni en la app. El plazo depende de la ciudad y la transportadora. Cuando la foto de la guía esté cargada, podrás verla en el detalle del pedido, en Pedidos.',
      'answered';
  elsif q ~ '(marc(?:ar|o|arlo|amos).*(?:entregad|recibid)|confirm(?:ar|o|arlo).*(?:recib|entrega)|(?:sub(?:ir|o)|adjunt(?:ar|o)|agreg(?:ar|o)|envi(?:ar|o)).*fotos?.*(?:paquete|recepcion|entrega)|fotos?.*(?:estado|condicion).*(?:paquete|producto)|cuantas fotos.*(?:recib|entreg|paquete))'
    and q !~ '(credito|comprobante|cedula)' then
    return query select 'Cuando hayas recibido físicamente el pedido, abre Pedidos, entra al detalle y marca el pedido como entregado. Si fue un envío nacional, puedes adjuntar hasta 4 fotos para mostrar cómo llegó. Son opcionales.', 'answered';
  elsif q ~ '(flete|(?:costo|valor|precio|cuanto cuesta|cuanto vale|cuanto (?:me )?cobra).*(?:transporte|envio)|quien (?:paga|cobra).*(?:envio|transporte)|(?:donde|a quien|como).*(?:pagar|pago).*(?:envio|transporte)|se paga.*(?:transportadora|el envio))'
    and q !~ '(mora|cuota|deuda|saldo|cartago local|dentro de cartago)' then
    return query select 'Para envíos nacionales fuera de Cartago, el flete se paga aparte y directamente a la transportadora al recibir el paquete. No lo pagas a AP ni en la app. Los productos sí se pagan antes del despacho, por transferencia o consignación, y AP verifica el comprobante. No puedo confirmar un valor de flete desde este chat.', 'answered';
  elsif q ~ '(guia (?:de (?:envio|transporte|seguimiento)|del (?:envio|pedido))|(?:mi|la) guia|numero de guia|foto de (?:la )?guia|ver (?:la )?guia)'
    and q !~ '(cuota|deuda|credito|garantia)' then
    return query select 'Para un envío fuera de Cartago, abre Pedidos y entra al detalle de tu pedido. Cuando se haya despachado y esté cargada la foto de la guía, podrás verla allí. Si aún no aparece, revisa el estado del pedido.', 'answered';
  elsif q ~ '(cuanto(?: tiempo)? (?:puede |se )?(?:tard|demor|dura|toma)|(?:tiempo|plazo|horario) (?:estimado )?(?:de|del) (?:entrega|domicilio)|(?:en cuanto|cuantas horas).*(?:lleg|tard|demor))'
    and q ~ '(domicilio|entrega|cartago)'
    and q !~ '(nacional|fuera (?:de|del municipio de) cartago|otra ciudad|otras ciudades|(?:mi|mis|este|ese) (?:pedido|pedidos|envio|envios|domicilio)|me llega|mi compra)' then
    return query select 'En Cartago, el domicilio suele tardar entre 30 y 60 minutos una vez que el pedido esté listo para salir. Es un estimado y puede variar según la ruta y la disponibilidad de reparto. Hacemos domicilios de 8:00 a. m. a 6:00 p. m., excepto domingos y festivos. Si ya hiciste el pedido, abre Pedidos para ver su estado.', 'answered';
  elsif q ~ '(cupo (?:disponible|libre)|cupo (?:me )?queda|cuanto (?:credito|cupo) (?:tengo|puedo (?:usar|gastar)))' and q !~ '(aprobacion|aument|increment|sube|subir|solicit)' then
    return query select 'El cupo disponible aparece en Inicio en la barra de crédito. Abre Créditos para ver el cupo aprobado, lo que ya estás usando y el detalle de tu cuenta.', 'answered';
  elsif q ~ '(semanal|quincenal|cada (?:semana|quincena|15 dias))' and q ~ '(escog|eleg|pago|pagar|cuota|credito|frecuencia)' and q !~ '(venc|pendiente|atrasad|mora|cuando me toca|mi proxima cuota)' then
    return query select 'Si vas a comprar con crédito habilitado en Cartago, puedes elegir cuotas semanales o quincenales al confirmar en el carrito. Revisa el valor, las fechas y el total antes de aceptar. Fuera de Cartago, por ahora el envío nacional solo está habilitado con productos pagados de contado por anticipado.', 'answered';
  elsif q ~ '(pagar mas de la cuota|abonar mas|pago anticipado|adelantar (?:un pago|cuotas)|pagar toda (?:mi|la) deuda|pagar (?:todo|la deuda) de una vez|pagar(?: la)? deuda completa)' and q !~ '(cupo.*(?:aument|sube|increment)|ponerme al dia|quedar al dia|hoy para|cuanto.*(?:saldo|debo))' then
    return query select 'Sí. En Créditos, abre la sección de pago. Puedes abonar al menos lo que falta de la cuota pendiente o pagar toda la deuda. Para pagar, haz la transferencia o consignación y adjunta el comprobante en la app. Si abonas más que la cuota, al verificar el pago el excedente se aplica a las cuotas siguientes.', 'answered';
  elsif q ~ '(?:comprobante|subi.*pago|ya pague).*(?:actualiza|refleja|aplica|saldo)|(?:actualiza|refleja).*(?:saldo|abono|pago).*comprobante'
    and q !~ '(rechaz|devolucion|duplicad|no aparece)' then
    return query select 'Si se trata de una cuota, el saldo de Créditos se actualiza cuando el administrador verifica el comprobante, no al subirlo. Si aparece pendiente de revisión, no repitas el pago. Para un comprobante de una compra de contado, revisa el estado del pedido en Pedidos.', 'answered';
  elsif q ~ '(rechaz.*comprobante|comprobante.*rechaz)' and q ~ '(motivo|donde|volver|vuelv|subir|correg|reenvi|que hago)' then
    return query select case
      when q ~ '(cuota|abono|credito)' then 'Si es un comprobante de una cuota, revisa el motivo en Créditos. Corrige lo que te indiquen y, cuando corresponda, adjunta el comprobante correcto en la sección de pago, no en el chat.'
      when q ~ '(compra|pedido|contado)' then 'Si es un comprobante de compra de contado, abre el pedido en Pedidos para ver el motivo. Revisa qué falló y sigue las indicaciones de ese pedido. No vuelvas a pagar ni compartas comprobantes por el chat antes de revisar.'
      else 'Si era para una compra de contado, el motivo aparece en el detalle de Pedidos. Si era para una cuota, revísalo en Créditos y adjunta allí el comprobante corregido cuando corresponda. No compartas comprobantes por el chat.' end, 'answered';
  elsif q ~ '(?:olvid|recuper|restablec|cambi).*(?:contrasena|clave)|(?:contrasena|clave).*(?:olvid|recuper|restablec)' then
    return query select 'En la pantalla de inicio de sesión, toca «¿Olvidaste tu contraseña?» y escribe el correo con el que te registraste. Abre el enlace que recibas para crear una nueva. Si no ves el mensaje, revisa correo no deseado. No compartas tu contraseña ni códigos por el chat.', 'answered';
  elsif q ~ '(?:cre(?:o|ar|acion)|registr(?:o|ar|arme)|abro|abrir).*(?:cuenta|usuario)|confirm(?:ar|o).*(?:correo|email)' and q !~ '(credito|cupo)' then
    return query select 'En la pantalla de inicio de sesión, elige la opción de registro e ingresa tus datos y tu correo. Abre el enlace de confirmación que te llegue antes de iniciar sesión. Si no ves el mensaje, revisa correo no deseado.', 'answered';
  elsif q ~ '(?:activ|permit|habilit|no (?:me )?lleg).*(?:notificaciones|avisos)|(?:notificaciones|avisos).*(?:activ|permit|habilit|celular)' then
    return query select 'La app puede mostrarte la opción de activar notificaciones al entrar desde un dispositivo compatible. Cuando te pregunte, toca «Activar» y permite las notificaciones en el celular. En iPhone, abre la app desde su ícono agregado a la pantalla de inicio. Si ya las bloqueaste, revisa los ajustes de notificaciones del dispositivo.', 'answered';
  elsif q ~ '(?:public|pon|escrib|dejar|hacer).*(?:opinion|resena|valoracion)|(?:opinion|resena|valoracion).*apeople' and q !~ '(cancel|borrar|elimin)' then
    return query select 'Para publicar una opinión verificada en APeople, el pedido debe estar entregado. Abre el pedido en Pedidos, confirma que lo recibiste si aún no lo has hecho y entra a la opción de opinar sobre el producto.', 'answered';
  elsif q ~ '(quedar al dia|ponerme al dia|poner (la )?cuenta al dia|al corriente|cuotas vencidas|en mora|(?:se me paso|me atrase|me retrase).*(?:fecha de pago|cuota)|ponerme al corriente|cuanto.*pagar.*hoy|cuanto.*pago.*hoy|cuanto.*debo.*hoy|cuanto.*abonar.*hoy)' then
    select * into pay from ap_credit_private.payment_window(cust);
    select coalesce(sum(i.amount-i.paid_amount),0) into past_due
    from public.installments i join public.credits c on c.id=i.credit_id
    where c.customer_id=cust and i.due_date<=today and i.paid_amount<i.amount and coalesce(c.status,'') not in ('cancelled','canceled') and coalesce(i.status,'') not in ('cancelled','canceled');
    select exists(select 1 from public.payment_submissions p where p.customer_id=cust and p.status='pending') into payment_pending;
    return query select
      (case when past_due>0 then 'El importe pendiente para cubrir las cuotas vencidas o que vencen hoy es '||ap_support_private.cop(greatest(past_due,coalesce(pay.minimum_amount,0)))||'. No es necesariamente tu deuda total. Abre Créditos para consultar el importe actual y adjuntar el comprobante.'
      when coalesce(pay.total_debt,0)>0 then 'No tienes cuotas vencidas ni que debas pagar hoy. Si quieres adelantar un pago, revisa en Créditos el importe mínimo de '||ap_support_private.cop(pay.minimum_amount)||'.'
      else 'No tienes cuotas pendientes registradas para pagar hoy.' end)
      ||case when payment_pending then ' Hay un comprobante en revisión; espera su validación antes de volver a pagar.' else '' end
      ||case when q ~ '(?:se me paso|me atrase|me retrase|pague tarde|en mora|que pasa)' then
        ' Para el aumento de cupo solo importa que el pago deje la deuda en cero y envíes el comprobante a más tardar el día de vencimiento de la última cuota.'
        else '' end, 'answered';
  elsif q ~ '(cuanto (dinero )?(me falta|debo|adeudo)|valor.*(que debo|adeudado)|cuanto.*(deuda|saldo pendiente|saldo total)|deuda( total)?|saldo pendiente|saldo total|pagar todo|liquidar)'
    and (q !~ '(proxima cuota|siguiente cuota|venc(?:e|imiento).*cuota|cuando.*cuota)' or q ~ '(en total|deuda total|saldo total|pagar todo|liquidar)') then
    select * into pay from ap_credit_private.payment_window(cust);
    return query select case when coalesce(pay.total_debt,0)=0 then 'No tienes deuda pendiente registrada en tus cuotas.'
    else 'El saldo pendiente de todas tus cuotas es '||ap_support_private.cop(pay.total_debt)||'. Este valor incluye cuotas futuras. Los comprobantes pendientes se aplican después de verificarse.' end,'answered';
  elsif q ~ '(proxima cuota|siguiente cuota|vencimiento|cuando.*(cuota|pagar|pago)|que dia.*(cuota|pagar|pago)|fecha.*(cuota|pago)|vence.*(cuota|credito))' then
    select i.due_date,i.amount-i.paid_amount remaining into due
    from public.installments i join public.credits c on c.id=i.credit_id
    where c.customer_id=cust and i.paid_amount<i.amount and coalesce(c.status,'') not in ('cancelled','canceled') and coalesce(i.status,'') not in ('cancelled','canceled') order by (i.due_date < today),i.due_date,i.installment_number,c.created_at,i.id limit 1;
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
  elsif q ~ '(estado.*solicitud|solicitud.*(estado|aprobad|pendiente|rechazad)|aprobaron.*credito|(?:aprobaron|rechazaron).*(?:mi|la) solicitud)' then
    select a.status into application_state from public.credit_applications a where a.customer_id=cust order by a.created_at desc,a.id desc limit 1;
    return query select case application_state
      when 'pending' then 'Tu última solicitud de crédito está pendiente de revisión.'
      when 'approved' then 'Tu última solicitud de crédito figura como aprobada. Consulta tu cupo en Créditos.'
      when 'correction_required' then 'Tu última solicitud requiere correcciones. Consulta el detalle en Créditos para reenviar los documentos desde allí.'
      when 'rejected' then 'Tu última solicitud figura como rechazada. Consulta el detalle en Créditos.'
      when 'cancelled' then 'Tu última solicitud figura como cancelada.'
      else 'No encontré una solicitud de crédito con un estado disponible en tu cuenta.' end,'answered';
  elsif q ~ '((solicitar|solicito|pedir|aplicar|obtener).*(credito|cupo)|como.*credito|(?:documentos|requisitos).*(?:credito|cupo))' and q !~ '(precio|cuesta|valor del producto|pedido nacional|envio)' then
    return query select 'En Créditos, inicia una solicitud de cupo. El formulario te pide una foto del frente de tu cédula, otra del reverso y una selfie. Súbelas únicamente en el formulario, nunca en el chat. La solicitud se revisa antes de aprobarse.', 'answered';
  elsif q ~ '(fotos? reales|(?:enviar|manda|ver|mostrar).*fotos?|(?:foto|imagen|video).*(?:producto|modelo|referencia))' and q !~ '(comprobante|entreg|cedula|guia|paquete)' then
    return query select 'En Catálogo, abre la ficha del producto para ver las fotos publicadas de esa referencia. El chat no puede confirmar ni enviar fotos o videos que no estén en la ficha.', 'answered';
  elsif q ~ '(otro color|otra talla|que colores|que tallas|(?:colores?|tallas?).*(?:hay|modelo|tienen|disponible|disponibilidad))' and q !~ '(pedido|entrega|cuota)' then
    return query select 'Revisa en Catálogo si el otro color o talla aparece como una referencia disponible. Si no aparece en la ficha ni en el catálogo, no puedo confirmar que esté disponible.', 'answered';
  elsif (q ~ '(producto|catalogo|precio|cuesta|tienen|disponib|referencia|compatib|sirve para|funciona con|que incluye|en la caja|iphone|android|unidades en stock)'
         and q !~ '(cuota|pedido|envio|cupo|deuda|flete|direccion|comprobante)')
    or (length(q) between 4 and 255 and exists (select 1 from public.products p where p.active and length(trim(p.name))>=4 and
          strpos(' '||q||' ',' '||btrim(regexp_replace(translate(lower(p.name),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'))||' ')>0)) then
    select count(*) into match_count from public.products p
    where p.active and length(trim(p.name))>=4 and
      strpos(' '||q||' ',' '||btrim(regexp_replace(translate(lower(p.name),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'))||' ')>0;
    if match_count=1 then
      select p.name,p.sale_price,p.stock,p.description into item from public.products p where p.active and length(trim(p.name))>=4 and
        strpos(' '||q||' ',' '||btrim(regexp_replace(translate(lower(p.name),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'))||' ')>0 limit 1;
      if q ~ '(compatib|sirve para|funciona con|iphone|android|celular)' then
        if coalesce(item.description,'') ~* '(compatib|funciona con|iphone|android)' then
          return query select 'Para '||left(item.name,120)||', la ficha dice: «'||left(item.description,480)||'». Revisa tu modelo exacto y no des por hecha la compatibilidad con todos los teléfonos.', 'answered';
        else
          return query select 'La ficha de '||left(item.name,120)||' no me permite confirmar la compatibilidad. Revisa en Catálogo la referencia y el modelo exacto de tu teléfono antes de comprar.', 'answered';
        end if;
      elsif q ~ '(incluy|caja|contiene|viene con|que trae)' then
        return query select left(item.name,120)||case when item.sale_price is not null then ': '||ap_support_private.cop(item.sale_price)||' de precio base según Catálogo. Revisa las condiciones y el total si eliges crédito. ' else '. ' end
          ||case when coalesce(item.description,'') ~* '(incluy|contenido|viene con|contien|trae)' then 'La ficha indica: «'||left(item.description,480)||'».'
            else 'La ficha no especifica qué viene en la caja. Puedes revisar los detalles y las fotos en Catálogo.' end, 'answered';
      else
        return query select left(item.name,120)||case when item.sale_price is not null then ': '||ap_support_private.cop(item.sale_price)||' de precio base tanto de contado como a crédito. Si eliges crédito, revisa las condiciones y el total antes de confirmar.' else ' figura en el catálogo.' end
          ||case when coalesce(item.stock,0)>0 then ' Aparece disponible.' else ' No aparece disponible para compra ahora.' end||' Revisa la ficha en Catálogo.', 'answered';
      end if;
    elsif q ~ '(compatib|sirve para|funciona con|iphone|android|celular)' then
      return query select 'Dime el nombre exacto del producto y el modelo de tu celular para orientarte con la ficha del catálogo.', 'continue';
    elsif q ~ '(precio|cuesta|valor).*(?:credito|contado)|(?:credito|contado).*(?:precio|cuesta|valor)' and q !~ '(incluy|caja|contiene|viene con|que trae)' then
      return query select 'El precio del catálogo es el precio base de contado y a crédito. Si eliges crédito, revisa las condiciones, las cuotas y el total antes de confirmar. Si quieres el precio base de un producto, dime el nombre exacto.', 'answered';
    else
      return query select 'Dime el nombre exacto del producto tal como aparece en Catálogo. Así puedo revisar su disponibilidad, precio y lo que indica la ficha.', 'continue';
    end if;
  elsif q ~ '^(muy )?bien( gracias)?( y tu)?$|^(todo (muy )?bien|bien gracias) ?$' then
    return query select '¡Me alegra! Cuéntame qué necesitas o elige una de las opciones de abajo.', 'greeting';
  elsif q ~ '^(hol+a+|(hol+a+ )?(muy )?(buen dia|buenos dias|buenas tardes|buenas noches|buenas)|(hol+a+ )?(que tal|como estas|como estan|como va todo|saludos))( (que tal|como estas|como estan|como va todo))?( (equipo( (ap|de ap))?|ap|asistente( ap)?|a todos))?$' then
    return query select '¡Hola! ¿Cómo estás? Espero que estés muy bien. ¿En qué te puedo ayudar hoy? Puedes escribirme o elegir una opción de abajo.', 'greeting';
  else
    return query select 'Quiero ayudarte, pero todavía no entendí bien la consulta. ¿Me cuentas un poquito más? Por ejemplo, si es sobre un pedido, un producto, una cuota o un comprobante.', 'unknown';
  end if;
end
$function$;

