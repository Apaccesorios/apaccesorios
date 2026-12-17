begin;
-- Respect the previous rule for already received proofs, without changing data at deploy.
do $ap_final_quota_migration$
begin
  execute replace($ap_payment_function$
CREATE OR REPLACE FUNCTION public.admin_verificar_comprobante_pago(p_submission_id uuid, p_observaciones text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_submission public.payment_submissions%ROWTYPE;
    v_account public.credit_accounts%ROWTYPE;

    v_installment record;

    v_payment_id uuid;

    v_remaining numeric(12,2);
    v_outstanding numeric(12,2);
    v_last_due_date date;
    v_apply numeric(12,2);

    v_new_total numeric(12,2);

    v_bonus numeric(12,2);

    v_new_limit numeric(12,2);
    v_new_used numeric(12,2);
    v_new_available numeric(12,2);

    v_installments_updated integer := 0;
BEGIN
    -- Solo administrador.
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION
            'No tienes permisos para verificar pagos.';
    END IF;

    -- Bloquear comprobante.
    SELECT *
    INTO v_submission
    FROM public.payment_submissions
    WHERE id = p_submission_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No se encontro el comprobante.';
    END IF;

    IF v_submission.status <> 'pending'
       OR v_submission.payment_id IS NOT NULL THEN
        RAISE EXCEPTION
            'Este comprobante ya fue procesado.';
    END IF;

    -- Bloquear cuenta.
    SELECT *
    INTO v_account
    FROM public.credit_accounts
    WHERE id = v_submission.credit_account_id
      AND customer_id = v_submission.customer_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'La cuenta de credito no corresponde al cliente.';
    END IF;

    IF v_account.account_status <> 'active' THEN
        RAISE EXCEPTION 'La cuenta de credito no esta activa.';
    END IF;

    IF v_submission.amount > v_account.used_balance THEN
        RAISE EXCEPTION
            'El pago supera el saldo utilizado.';
    END IF;

    -- Calcular deuda pendiente en cuotas.
    SELECT COALESCE(
        SUM(GREATEST(i.amount - i.paid_amount, 0)),
        0
    ), max(i.due_date)
    INTO v_outstanding, v_last_due_date
    FROM public.installments i
    INNER JOIN public.credits c
        ON c.id = i.credit_id
    WHERE c.customer_id = v_submission.customer_id
      AND i.paid_amount < i.amount;

    IF v_submission.amount > v_outstanding THEN
        RAISE EXCEPTION
            'El pago supera el total pendiente de las cuotas.';
    END IF;

    IF v_outstanding <= 0 THEN
        RAISE EXCEPTION
            'El cliente no tiene cuotas pendientes para aplicar este pago.';
    END IF;

    -- Acumulado de pagos verificados.
    v_new_total := v_account.total_verified_payments + v_submission.amount;

    -- Only the last due date counts for the extra limit. Compare the server's
    -- receipt timestamp in Colombia, not the day the administrator reviews it.
    -- Previously submitted proofs keep the old rule; no existing limit is reduced.
    v_bonus := CASE
        WHEN v_account.used_balance > 0
          AND v_submission.amount = v_account.used_balance
          AND v_submission.amount = v_outstanding
          AND (
            v_submission.created_at < __AP_FINAL_QUOTA_CUTOVER__::timestamptz
            OR (v_submission.created_at AT TIME ZONE 'America/Bogota')::date <= v_last_due_date
          )
        THEN 50000.00
        ELSE 0.00
    END;

    -- Registrar el pago.
    INSERT INTO public.payments (
        credit_account_id,
        amount,
        payment_method,
        payment_date,
        reference,
        notes
    )
    VALUES (
        v_account.id,
        v_submission.amount,
        v_submission.payment_method,
        now(),
        v_submission.reference,
        'Comprobante verificado: '
        || v_submission.id::text
    )
    RETURNING id INTO v_payment_id;

    -- Aplicar primero a las cuotas mas antiguas.
    v_remaining := v_submission.amount;

    FOR v_installment IN
        SELECT
            i.id AS installment_id,
            i.credit_id,
            i.amount AS installment_amount,
            i.paid_amount AS installment_paid
        FROM public.installments i
        INNER JOIN public.credits c
            ON c.id = i.credit_id
        WHERE c.customer_id = v_submission.customer_id
          AND i.paid_amount < i.amount
        ORDER BY
            i.due_date ASC,
            i.installment_number ASC,
            c.created_at ASC,
            i.id ASC
        FOR UPDATE OF i, c
    LOOP
        EXIT WHEN v_remaining <= 0;

        v_apply := LEAST(
            v_remaining,
            v_installment.installment_amount
                - v_installment.installment_paid
        );

        IF v_apply <= 0 THEN
            CONTINUE;
        END IF;

        -- Actualizar cuota.
        UPDATE public.installments
        SET
            paid_amount = paid_amount + v_apply,
            status = CASE
                WHEN paid_amount + v_apply >= amount
                    THEN 'paid'
                ELSE 'partial'
            END
        WHERE id = v_installment.installment_id;

        -- Actualizar credito.
        UPDATE public.credits
        SET
            paid_amount = paid_amount + v_apply,
            status = CASE
                WHEN paid_amount + v_apply >= total_amount
                    THEN 'paid'
                ELSE 'active'
            END
        WHERE id = v_installment.credit_id;

        -- Registrar exactamente donde se aplico el dinero.
        INSERT INTO public.payment_applications (
            payment_id,
            customer_id,
            credit_account_id,
            credit_id,
            installment_id,
            amount,
            created_by
        )
        VALUES (
            v_payment_id,
            v_submission.customer_id,
            v_account.id,
            v_installment.credit_id,
            v_installment.installment_id,
            v_apply,
            auth.uid()
        );

        v_remaining := v_remaining - v_apply;
        v_installments_updated := v_installments_updated + 1;
    END LOOP;

    -- Seguridad adicional: no permitir dinero sin aplicar.
    IF v_remaining <> 0 THEN
        RAISE EXCEPTION
            'No fue posible distribuir todo el pago.';
    END IF;

    -- Liberar saldo utilizado y aplicar aumento de cupo.
    UPDATE public.credit_accounts
    SET
        used_balance = used_balance - v_submission.amount,
        total_verified_payments = v_new_total,
        approved_limit = approved_limit + v_bonus,
        updated_at = now()
    WHERE id = v_account.id
    RETURNING
        approved_limit,
        used_balance,
        available_balance
    INTO
        v_new_limit,
        v_new_used,
        v_new_available;

    -- Registrar movimiento de pago.
    INSERT INTO public.credit_movements (
        customer_id,
        credit_account_id,
        movement_type,
        amount,
        description,
        created_by
    )
    VALUES (
        v_submission.customer_id,
        v_account.id,
        'payment',
        v_submission.amount,
        'Pago verificado y distribuido entre cuotas. Comprobante: '
        || v_submission.id::text,
        auth.uid()
    );

    -- Registrar beneficio de aumento de cupo.
    IF v_bonus > 0 THEN
        INSERT INTO public.credit_movements (
            customer_id,
            credit_account_id,
            movement_type,
            amount,
            description,
            created_by
        )
        VALUES (
            v_submission.customer_id,
            v_account.id,
            'adjustment',
            v_bonus,
            'Aumento automático por cerrar la deuda de crédito conforme a la regla de la última cuota.',
            auth.uid()
        );
    END IF;

    -- Marcar comprobante como verificado.
    UPDATE public.payment_submissions
    SET
        status = 'verified',
        payment_id = v_payment_id,
        admin_observations = p_observaciones,
        reviewed_by = auth.uid(),
        reviewed_at = now()
    WHERE id = v_submission.id;

    RETURN jsonb_build_object(
        'success', true,
        'payment_id', v_payment_id,
        'verified_amount', v_submission.amount,
        'installments_updated', v_installments_updated,
        'bonus_awarded', v_bonus,
        'total_verified_payments', v_new_total,
        'approved_limit', v_new_limit,
        'used_balance', v_new_used,
        'available_balance', v_new_available
    );
END;
$function$
$ap_payment_function$, '__AP_FINAL_QUOTA_CUTOVER__', quote_literal(transaction_timestamp()::text));
end
$ap_final_quota_migration$;

-- Explain the same bonus rule in Ayuda AP.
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
    return query select 'Sí. Antes de confirmar la compra, en el carrito verás «¿Quién recibirá el pedido?». Puedes indicar que lo reciba cualquier persona en la dirección de entrega o escribir el nombre de quien recibe. Confirma la recepción en tu cuenta solo cuando sepas que el pedido llegó.', 'answered';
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
  elsif q ~ '(no (me )?sirv|no (se )?resolv|pedido.*incompleto|llego (mal|incompleto|danado|equivocado|roto|abierto)|(?:paquete|producto|caja).*(?:llego|vino|esta|quedo) (?:mal|danad[oa]|rot[oa]|abiert[oa]|incomplet[oa])|(?:recibi|llego).*(?:paquete|producto|caja).*(?:danad[oa]|rot[oa]|abiert[oa]|incomplet[oa])|no me llego|cobro duplicado|no reconozco|fraude|reembolso|garantia|devolucion|pago no aparece)' then
    return query select 'Para revisar ese caso hace falta una persona. Si quieres, toca «Hablar con un asesor»; verá el contexto de este chat.', 'human';
  elsif q ~ '(cancel(?:ar|o|arlo|amos)|anul(?:ar|o|arlo)).*(?:pedido|orden|compra)|(?:pedido|orden|compra).*(?:cancelar|anular)' and q !~ '(solicitud|credito)' then
    return query select 'Una vez enviado el pedido, no puedes cancelarlo tú mismo desde la app. Si lo hiciste por error, el equipo de soporte puede revisar el caso aquí, sin prometer la cancelación.', 'human';
  elsif q ~ '(cambi(?:ar|o|arla)|edit(?:ar|o)|corr(?:egir|ijo)|equivoc|actualiz).*(?:direccion|domicilio)|(?:direccion|domicilio).*(?:cambi|correg|error)' and q !~ '(antes de (?:pagar|comprar|confirmar)|horario)' then
    return query select 'Después de hacer el pedido no se puede editar la dirección de entrega desde la app. Revisa los datos antes de confirmar. Si ingresaste una dirección incorrecta, el equipo de soporte puede revisar tu caso. No compartas la dirección aquí.', 'human';
  elsif q ~ '(cambi(?:ar|o)|edit(?:ar|o)|modific(?:ar|o)|aument(?:ar|o)|reduc(?:ir|o)|quit(?:ar|o)|elimin(?:ar|o)|sac(?:ar|o)).*(?:cantidad|producto|articulo|unidad)|(?:cantidad|producto|articulo|unidad).*(?:quitar|eliminar|cambiar)' and q ~ '(carrito|antes|pagar|confirmar)' then
    return query select 'Sí. En el carrito, puedes cambiar las unidades con los controles de cantidad o quitar un producto antes de confirmar el pedido. Revisa tu selección antes de seguir al pago.', 'answered';
  elsif q ~ '((?:como|donde|pasos).*(?:hag[oa]|hacer|realizar|crear|armar|comprar|pido|pedir).*(?:pedido|compra|app)|(?:^| )como (?:puedo )?comprar(?: desde la app)?$|^como (?:hago )?(?:un|mi) pedido$)' and q !~ '(credito|cancelar|direccion|comprobante|fuera de cartago|nacional)' then
    return query select 'En Catálogo, elige tus productos y agrégalos al carrito. Abre el carrito, revisa la cantidad y el destino y selecciona contado o crédito si está habilitado. Sigue las indicaciones de pago antes de confirmar. Para envíos fuera de Cartago, solo está habilitado el contado con comprobante de transferencia o consignación verificado.', 'answered';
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
    return query select 'En Cartago normalmente hacemos la entrega el mismo día, dentro del horario de 8:00 a. m. a 6:00 p. m., excepto domingos y festivos. Una vez listo para salir, el trayecto suele tardar entre 30 y 60 minutos, según disponibilidad y ruta. No es una garantía. Para otras ciudades, el plazo depende de la transportadora y el destino; puedes ver la guía en el detalle de Pedidos cuando esté cargada.', 'answered';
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
    where c.customer_id=cust and i.due_date<=today and i.paid_amount<i.amount;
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
commit;
