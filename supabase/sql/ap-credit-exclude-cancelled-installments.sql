-- Exact deployed bodies, with matched non-cancelled predicates only.
-- No historical ledger, order, quota, or account updates.
begin;

do $$ begin

  if md5(replace(pg_get_functiondef('public.admin_verificar_comprobante_pago(uuid,text)'::regprocedure),chr(13),'')) <> '54200b7f39f94c467cfdef816fdfb476' then
    raise exception 'Definition drift: public.admin_verificar_comprobante_pago(uuid,text); re-audit before applying.';
  end if;

  if md5(replace(pg_get_functiondef('ap_credit_private.payment_window(uuid)'::regprocedure),chr(13),'')) <> '36f87f689314321d4191072c4789d3e5' then
    raise exception 'Definition drift: ap_credit_private.payment_window(uuid); re-audit before applying.';
  end if;

  if md5(replace(pg_get_functiondef('ap_push_private.credit_due_reminders()'::regprocedure),chr(13),'')) <> '5f89b5157c9f674c667648128824d457' then
    raise exception 'Definition drift: ap_push_private.credit_due_reminders(); re-audit before applying.';
  end if;
  if md5(replace(pg_get_functiondef('ap_support_private.answer(uuid,text)'::regprocedure),chr(13),'')) <> '65c89c970150d22715c5d331d8e88de6' then
    raise exception 'Definition drift: ap_support_private.answer(uuid,text); re-audit before applying.';
  end if;
end $$;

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
      AND i.paid_amount < i.amount
      AND coalesce(c.status,'') not in ('cancelled','canceled')
      AND coalesce(i.status,'') not in ('cancelled','canceled');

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
            v_submission.created_at < '2026-12-17 15:14:00.457498+00'::timestamptz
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
          AND coalesce(c.status,'') not in ('cancelled','canceled')
          AND coalesce(i.status,'') not in ('cancelled','canceled')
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
$function$;

CREATE OR REPLACE FUNCTION ap_credit_private.payment_window(p_customer uuid)
 RETURNS TABLE(first_installment uuid, minimum_amount numeric, total_debt numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select due.id,due.remaining,due.debt
  from (
    select i.id,i.due_date,i.installment_number,c.created_at,
      i.amount-i.paid_amount as remaining,
      sum(i.amount-i.paid_amount) over () as debt
    from public.installments i join public.credits c on c.id=i.credit_id
    where c.customer_id=$1 and i.paid_amount<i.amount
      and coalesce(c.status,'') not in ('cancelled','canceled')
      and coalesce(i.status,'') not in ('cancelled','canceled')
  ) as due
  order by due.due_date,due.installment_number,due.created_at,due.id limit 1
$function$;

CREATE OR REPLACE FUNCTION ap_push_private.credit_due_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_date date:=(now() at time zone 'America/Bogota')::date+2; v_due record;
begin
  if not coalesce((select credit_payments_enabled from ap_push_private.settings where singleton),false) then return; end if;
  for v_due in
    select c.customer_id,i.due_date,count(*) as due_count
      from public.installments i join public.credits c on c.id=i.credit_id
      join public.credit_accounts a on a.customer_id=c.customer_id
      where i.due_date=v_date and i.paid_amount<i.amount and i.status in ('pending','partial','overdue') and coalesce(c.status,'') not in ('cancelled','canceled')
        and a.account_status='active'
        and not exists(select 1 from public.payment_submissions s where s.customer_id=c.customer_id and s.target_installment_id=i.id and s.status='pending')
      group by c.customer_id,i.due_date
  loop
    perform ap_push_private.emit_credit_payment('creditdue:'||v_due.customer_id||':'||v_due.due_date,v_due.customer_id,
      case when v_due.due_count=1 then 'Una cuota vence el ' else 'Tienes cuotas que vencen el ' end
       ||to_char(v_due.due_date,'DD/MM/YYYY')||'. Consulta cómo pagar en Mis créditos.');
  end loop;
  perform ap_push_private.nudge();
end
$function$;

do $$
declare body text:=pg_get_functiondef('ap_support_private.answer(uuid,text)'::regprocedure);
begin
  body := replace(body,$old$and i.due_date<=today and i.paid_amount<i.amount$old$,$new$and i.due_date<=today and i.paid_amount<i.amount and coalesce(c.status,'') not in ('cancelled','canceled') and coalesce(i.status,'') not in ('cancelled','canceled')$new$);
  body := replace(body,$old$where c.customer_id=cust and i.paid_amount<i.amount$old$,$new$where c.customer_id=cust and i.paid_amount<i.amount and coalesce(c.status,'') not in ('cancelled','canceled') and coalesce(i.status,'') not in ('cancelled','canceled')$new$);
  execute body;
end $$;

commit;
