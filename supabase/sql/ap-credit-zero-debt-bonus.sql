-- No backfill or balance changes at deploy; applies only on future verified payments.
begin;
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
    )
    INTO v_outstanding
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

    -- Reward the transition from a real outstanding debt to zero, not cumulative volume.
    -- The account and submission are locked above; verification and this increase are atomic.
    v_bonus := CASE
        WHEN v_account.used_balance > 0
          AND v_submission.amount = v_account.used_balance
          AND v_submission.amount = v_outstanding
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
            'Aumento automático por liquidar la deuda de crédito.',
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
$function$;
commit;

