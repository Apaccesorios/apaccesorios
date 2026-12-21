CREATE OR REPLACE FUNCTION public.admin_revisar_solicitud_credito(p_application_id uuid, p_decision text, p_approved_limit numeric DEFAULT NULL::numeric, p_observations text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_application public.credit_applications%ROWTYPE;
    v_account public.credit_accounts%ROWTYPE;
    v_account_id uuid;
BEGIN

    -- Solo administrador.
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION
            'No tienes permisos para revisar solicitudes.';
    END IF;

    -- Validar decisión.
    IF p_decision NOT IN (
        'approved',
        'rejected',
        'correction_required'
    ) THEN
        RAISE EXCEPTION
            'La decisión no es válida.';
    END IF;

    -- Bloquear solicitud.
    SELECT *
    INTO v_application
    FROM public.credit_applications
    WHERE id = p_application_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION
            'No se encontró la solicitud.';
    END IF;

    IF v_application.status NOT IN (
        'pending',
        'correction_required'
    ) THEN
        RAISE EXCEPTION
            'Esta solicitud ya fue resuelta.';
    END IF;

    -- Si se aprueba, validar el cupo.
    IF p_decision = 'approved' THEN

        IF p_approved_limit IS NULL
           OR p_approved_limit <= 0 THEN
            RAISE EXCEPTION
                'Debes establecer un cupo aprobado válido.';
        END IF;

        -- No aprobar sin los tres documentos.
        IF v_application.document_front_path IS NULL
           OR v_application.document_back_path IS NULL
           OR v_application.selfie_path IS NULL THEN
            RAISE EXCEPTION
                'La solicitud no tiene todos los documentos.';
        END IF;

        -- Buscar cuenta existente.
        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_application.customer_id
        FOR UPDATE;

        IF FOUND THEN

            IF v_account.account_status = 'active' THEN
                RAISE EXCEPTION
                    'El cliente ya tiene una cuenta de crédito activa.';
            END IF;

            IF v_account.used_balance > p_approved_limit THEN
                RAISE EXCEPTION
                    'El cupo no puede ser inferior al saldo utilizado.';
            END IF;

            UPDATE public.credit_accounts
            SET
                approved_limit = p_approved_limit,
                account_status = 'active',
                updated_at = now()
            WHERE id = v_account.id
            RETURNING id INTO v_account_id;

        ELSE

            INSERT INTO public.credit_accounts (
                customer_id,
                approved_limit,
                used_balance,
                total_verified_payments,
                account_status
            )
            VALUES (
                v_application.customer_id,
                p_approved_limit,
                0,
                0,
                'active'
            )
            RETURNING id INTO v_account_id;

        END IF;

        -- Registrar aprobación inicial.
        INSERT INTO public.credit_movements (
            customer_id,
            credit_account_id,
            movement_type,
            amount,
            description,
            created_by
        )
        VALUES (
            v_application.customer_id,
            v_account_id,
            'adjustment',
            p_approved_limit,
            'Cupo inicial aprobado para el cliente.',
            auth.uid()
        );

    END IF;

    -- Actualizar solicitud.
    UPDATE public.credit_applications
    SET
        status = p_decision,
        approved_limit = CASE
            WHEN p_decision = 'approved'
            THEN p_approved_limit
            ELSE NULL
        END,
        admin_observations = p_observations,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        updated_at = now()
    WHERE id = p_application_id;

    RETURN jsonb_build_object(
        'success', true,
        'decision', p_decision,
        'account_id', v_account_id,
        'approved_limit', p_approved_limit,
        'message',
            CASE
                WHEN p_decision = 'approved'
                THEN 'Solicitud aprobada y cuenta de crédito creada.'
                WHEN p_decision = 'rejected'
                THEN 'Solicitud rechazada.'
                ELSE 'Se solicitaron correcciones al cliente.'
            END
    );

END;
$function$

