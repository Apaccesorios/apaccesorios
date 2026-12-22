begin;
-- Only use before any direct request has been created. If any exists, retain its audit and use a corrective migration.
do $$begin if exists(select 1 from ap_direct_credit_private.requests) then raise exception 'No se puede revertir: existen solicitudes de compra a crédito. Diseña una migración conservadora.'; end if;end$$;
drop trigger ap_direct_credit_guard on public.sales;
drop trigger ap_direct_credit_preserve_history on public.sales;
CREATE OR REPLACE FUNCTION public.confirmar_pedido_cliente_v3(p_productos jsonb, p_payment_type text, p_payment_method_id uuid DEFAULT NULL::uuid, p_repayment_frequency text DEFAULT NULL::text, p_payment_mode text DEFAULT NULL::text, p_proof_path text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_user_id uuid;
    v_customer_id uuid;
    v_sale_id uuid;
    v_total numeric := 0;
    v_item record;
    v_product record;
    v_quantity integer;
    v_product_id uuid;
    v_account record;
    v_method record;
    v_file_exists boolean;
    v_reserved_transfer boolean := false;
BEGIN
    v_user_id := auth.uid();

    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'Debes iniciar sesión para realizar un pedido.';
    END IF;

    IF p_payment_type IS NULL
       OR p_payment_type NOT IN ('contado', 'credito') THEN
        RAISE EXCEPTION 'Selecciona una modalidad de pago válida.';
    END IF;

    IF p_productos IS NULL
       OR jsonb_typeof(p_productos) <> 'array'
       OR jsonb_array_length(p_productos) = 0 THEN
        RAISE EXCEPTION 'El carrito está vacío.';
    END IF;

    IF jsonb_array_length(p_productos) > 100 THEN
        RAISE EXCEPTION 'El pedido supera el máximo de productos permitidos.';
    END IF;

    SELECT id
    INTO v_customer_id
    FROM public.customers
    WHERE user_id = v_user_id;

    IF v_customer_id IS NULL THEN
        RAISE EXCEPTION 'No se encontró tu registro de cliente.';
    END IF;

    v_reserved_transfer := p_payment_type='contado' AND p_payment_mode='transferencia'
        AND ap_transfer_private.reserve_intended(v_user_id);

    -- Validar contado
    IF p_payment_type = 'contado' THEN

        IF p_repayment_frequency IS NOT NULL THEN
            RAISE EXCEPTION 'El pago de contado no debe tener frecuencia de cuotas.';
        END IF;

        IF p_payment_mode IS NULL
           OR p_payment_mode NOT IN ('transferencia', 'contra_entrega') THEN
            RAISE EXCEPTION 'Selecciona transferencia o pago contra entrega.';
        END IF;

        IF p_payment_mode = 'transferencia' THEN

            IF p_payment_method_id IS NULL THEN
                RAISE EXCEPTION 'Selecciona el medio de pago.';
            END IF;

            IF NOT v_reserved_transfer AND (p_proof_path IS NULL
               OR btrim(p_proof_path) = ''
               OR position('..' in p_proof_path) > 0
               OR left(p_proof_path, length(v_user_id::text) + 1)
                    <> v_user_id::text || '/') THEN
                RAISE EXCEPTION 'Debes adjuntar un comprobante de pago válido.';
            END IF;

            SELECT *
            INTO v_method
            FROM public.payment_methods
            WHERE id = p_payment_method_id
              AND is_active = true;

            IF NOT FOUND THEN
                RAISE EXCEPTION 'El medio de pago seleccionado no está disponible.';
            END IF;

            IF NOT v_reserved_transfer THEN
            SELECT EXISTS (
                SELECT 1
                FROM storage.objects
                WHERE bucket_id = 'comprobantes_compras'
                  AND name = p_proof_path
            )
            INTO v_file_exists;

            IF NOT v_file_exists THEN
                RAISE EXCEPTION 'No encontramos el comprobante cargado. Intenta subirlo nuevamente.';
            END IF;
            END IF;

        ELSE
            IF p_payment_method_id IS NOT NULL
               OR p_proof_path IS NOT NULL THEN
                RAISE EXCEPTION 'El pago contra entrega no requiere medio de pago anticipado ni comprobante.';
            END IF;
        END IF;
    END IF;

    -- Validar crédito
    IF p_payment_type = 'credito' THEN

        IF p_payment_method_id IS NOT NULL
           OR p_payment_mode IS NOT NULL
           OR p_proof_path IS NOT NULL THEN
            RAISE EXCEPTION 'El pedido a crédito no debe incluir datos de pago de contado.';
        END IF;

        IF p_repayment_frequency IS NULL
           OR p_repayment_frequency NOT IN ('weekly', 'biweekly') THEN
            RAISE EXCEPTION 'Selecciona frecuencia semanal o quincenal.';
        END IF;

        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_customer_id;

        IF NOT FOUND OR v_account.account_status <> 'active' THEN
            RAISE EXCEPTION 'Necesitas tener un crédito aprobado y activo para comprar a crédito.';
        END IF;
    END IF;

    -- Validar productos
    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_productos)
    LOOP
        IF jsonb_typeof(v_item.value) <> 'object'
           OR NOT (v_item.value ? 'product_id')
           OR NOT (v_item.value ? 'quantity') THEN
            RAISE EXCEPTION 'El formato de un producto no es válido.';
        END IF;

        IF v_item.value->>'product_id' IS NULL
           OR v_item.value->>'product_id' !~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
            RAISE EXCEPTION 'El identificador de un producto no es válido.';
        END IF;

        IF v_item.value->>'quantity' IS NULL
           OR v_item.value->>'quantity' !~ '^[0-9]+$' THEN
            RAISE EXCEPTION 'Una cantidad no es válida.';
        END IF;

        v_quantity := (v_item.value->>'quantity')::integer;

        IF v_quantity <= 0 OR v_quantity > 10000 THEN
            RAISE EXCEPTION 'Las cantidades deben estar entre 1 y 10000.';
        END IF;

        v_product_id := (v_item.value->>'product_id')::uuid;

        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(p_productos) AS x(value)
            WHERE (x.value->>'product_id')::uuid = v_product_id
            GROUP BY (x.value->>'product_id')::uuid
            HAVING COUNT(*) > 1
        ) THEN
            RAISE EXCEPTION 'Hay productos repetidos en el carrito.';
        END IF;
    END LOOP;

    -- Bloquear productos y comprobar inventario
    FOR v_item IN
        SELECT
            (value->>'product_id')::uuid AS product_id,
            (value->>'quantity')::integer AS quantity
        FROM jsonb_array_elements(p_productos)
        ORDER BY (value->>'product_id')::uuid
    LOOP
        SELECT id, name, sale_price, stock, active
        INTO v_product
        FROM public.products
        WHERE id = v_item.product_id
        FOR UPDATE;

        IF NOT FOUND OR v_product.active IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'Uno de los productos ya no está disponible.';
        END IF;

        IF v_product.stock < v_item.quantity THEN
            RAISE EXCEPTION 'Existencias insuficientes para: %', v_product.name;
        END IF;

        IF v_product.sale_price IS NULL OR v_product.sale_price <= 0 THEN
            RAISE EXCEPTION 'El precio de un producto no es válido.';
        END IF;

        v_total := v_total + (v_product.sale_price * v_item.quantity);
    END LOOP;

    v_total := ap_referrals.checkout_net_price(v_user_id, v_total);

    -- Verificar cupo y bloquear cuenta de crédito
    IF p_payment_type = 'credito' THEN

        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_customer_id
        FOR UPDATE;

        IF NOT FOUND OR v_account.account_status <> 'active' THEN
            RAISE EXCEPTION 'La cuenta de crédito no está activa.';
        END IF;

        IF v_account.available_balance < v_total THEN
            RAISE EXCEPTION
                'Cupo insuficiente. Disponible: %, pedido: %.',
                v_account.available_balance,
                v_total;
        END IF;
    END IF;

    -- Crear pedido
    INSERT INTO public.sales (
        customer_id,
        sale_date,
        total,
        payment_type,
        payment_method_id,
        repayment_frequency,
        payment_mode,
        status,
        notes
    )
    VALUES (
        v_customer_id,
        now(),
        v_total,
        p_payment_type,
        p_payment_method_id,
        p_repayment_frequency,
        CASE
            WHEN p_payment_type = 'contado' THEN p_payment_mode
            ELSE NULL
        END,
        'pending',
        'Pedido creado por el cliente desde AP ACCESORIOS.'
    )
    RETURNING id INTO v_sale_id;

    -- Registrar comprobante de transferencia
    IF p_payment_type = 'contado'
       AND p_payment_mode = 'transferencia' AND NOT v_reserved_transfer THEN

        INSERT INTO public.sale_payment_proofs (
            sale_id,
            customer_id,
            payment_method_id,
            proof_path,
            status
        )
        VALUES (
            v_sale_id,
            v_customer_id,
            p_payment_method_id,
            p_proof_path,
            'pending'
        );
    END IF;

    -- Registrar productos y descontar inventario
    FOR v_item IN
        SELECT
            (value->>'product_id')::uuid AS product_id,
            (value->>'quantity')::integer AS quantity
        FROM jsonb_array_elements(p_productos)
        ORDER BY (value->>'product_id')::uuid
    LOOP
        SELECT id, name, sale_price
        INTO v_product
        FROM public.products
        WHERE id = v_item.product_id;

        INSERT INTO public.sale_items (
            sale_id,
            product_id,
            product_name,
            quantity,
            unit_price,
            subtotal
        )
        VALUES (
            v_sale_id,
            v_product.id,
            v_product.name,
            v_item.quantity,
            v_product.sale_price,
            v_product.sale_price * v_item.quantity
        );

        UPDATE public.products
        SET stock = stock - v_item.quantity
        WHERE id = v_product.id;
    END LOOP;

    RETURN v_sale_id;
END;
$function$;
CREATE OR REPLACE FUNCTION ap_credit_private.check_checkout_sale_credit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  account_state text;
  available numeric;
begin
  if new.payment_type is distinct from 'credito' then return new; end if;
  if tg_op='UPDATE' then
    if not (new.status='confirmed' and old.status='pending') then return new; end if;
  end if;
  -- Locks also serialize against proof verification. For approval the existing
  -- admin routine has already checked and may have debited available credit.
  select a.account_status,a.available_balance into account_state,available
    from public.credit_accounts a where a.customer_id=new.customer_id
    for update;
  if ap_credit_private.has_late_checkout_installment(new.customer_id) then
    raise exception 'Tienes cuotas vencidas. Puedes seguir comprando de contado. Para comprar a crédito, ponte al día y espera la verificación del pago.' using errcode='P0001';
  end if;
  if account_state is distinct from 'active' then
    raise exception 'No tienes un cupo de crédito activo. Puedes comprar de contado.' using errcode='P0001';
  end if;
  if tg_op='INSERT' and (new.total is null or new.total<=0 or coalesce(available,0)<new.total) then
    raise exception 'El cupo disponible no alcanza para este pedido. Puedes comprar de contado.' using errcode='P0001';
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_actualizar_estado_pedido(p_sale_id uuid, p_estado text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_sale RECORD;
    v_account RECORD;
    v_credit_id uuid;
    v_credit RECORD;
    v_installment_count integer;
    v_installment_amount numeric;
    v_due_days integer;
    v_number integer;
    v_amount numeric;
BEGIN
    -- Verificar administrador
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'No tienes permisos para administrar pedidos.';
    END IF;

    -- Validar estado: el administrador NO puede marcar entregado
    IF p_estado IS NULL
       OR p_estado NOT IN (
            'pending',
            'confirmed',
            'preparing',
            'shipped',
            'cancelled'
       ) THEN
        RAISE EXCEPTION
            'Estado no válido. La entrega debe ser confirmada por el cliente.';
    END IF;

    -- Verificar identificador
    IF p_sale_id IS NULL THEN
        RAISE EXCEPTION 'Debes indicar un pedido válido.';
    END IF;

    -- Bloquear pedido
    SELECT *
    INTO v_sale
    FROM public.sales
    WHERE id = p_sale_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No se encontró el pedido.';
    END IF;

    IF v_sale.status = 'cancelled' THEN
        RAISE EXCEPTION 'Un pedido cancelado no se puede modificar.';
    END IF;

    IF v_sale.status IN ('shipped', 'delivered')
       AND p_estado = 'cancelled' THEN
        RAISE EXCEPTION 'No se puede cancelar un pedido enviado o entregado.';
    END IF;

    IF v_sale.status = p_estado THEN
        RETURN true;
    END IF;

    -- APROBACIÓN DEL PEDIDO
    IF p_estado = 'confirmed'
       AND v_sale.status = 'pending'
       AND v_sale.payment_type = 'credito' THEN

        IF v_sale.customer_id IS NULL THEN
            RAISE EXCEPTION 'El pedido no tiene un cliente asociado.';
        END IF;

        IF v_sale.repayment_frequency IS NULL
           OR v_sale.repayment_frequency NOT IN ('weekly', 'biweekly') THEN
            RAISE EXCEPTION 'El pedido no tiene una frecuencia de crédito válida.';
        END IF;

        IF v_sale.total IS NULL OR v_sale.total <= 0 THEN
            RAISE EXCEPTION 'El valor del pedido no es válido.';
        END IF;

        -- Bloquear cuenta de crédito
        SELECT *
        INTO v_account
        FROM public.credit_accounts
        WHERE customer_id = v_sale.customer_id
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'El cliente no tiene una cuenta de crédito.';
        END IF;

        IF v_account.account_status IS DISTINCT FROM 'active' THEN
            RAISE EXCEPTION 'La cuenta de crédito del cliente no está activa.';
        END IF;

        IF v_account.available_balance IS NULL
           OR v_account.available_balance < v_sale.total THEN
            RAISE EXCEPTION
                'Cupo insuficiente. Disponible: %, pedido: %.',
                v_account.available_balance,
                v_sale.total;
        END IF;

        -- Evitar crédito duplicado
        IF EXISTS (
            SELECT 1
            FROM public.credits
            WHERE sale_id = p_sale_id
        ) THEN
            RAISE EXCEPTION 'Este pedido ya tiene un crédito registrado.';
        END IF;

        -- Definir número de cuotas
        IF v_sale.repayment_frequency = 'weekly' THEN
            v_installment_count := 4;
        ELSE
            v_installment_count := 2;
        END IF;

        -- Crear crédito sin intereses
        INSERT INTO public.credits (
            customer_id,
            sale_id,
            principal,
            interest_rate,
            interest_amount,
            total_amount,
            paid_amount,
            status,
            repayment_frequency,
            installment_count
        )
        VALUES (
            v_sale.customer_id,
            p_sale_id,
            v_sale.total,
            0,
            0,
            v_sale.total,
            0,
            'active',
            v_sale.repayment_frequency,
            v_installment_count
        )
        RETURNING id INTO v_credit_id;

        -- Crear cuotas
        v_installment_amount :=
            ROUND(v_sale.total / v_installment_count, 2);

        FOR v_number IN 1..v_installment_count LOOP

            IF v_sale.repayment_frequency = 'weekly' THEN
                v_due_days := v_number * 7;
            ELSE
                v_due_days := v_number * 15;
            END IF;

            -- Ajustar última cuota por redondeo
            IF v_number = v_installment_count THEN
                v_amount :=
                    v_sale.total -
                    (v_installment_amount * (v_installment_count - 1));
            ELSE
                v_amount := v_installment_amount;
            END IF;

            INSERT INTO public.installments (
                credit_id,
                installment_number,
                due_date,
                amount,
                paid_amount,
                status
            )
            VALUES (
                v_credit_id,
                v_number,
                CURRENT_DATE + v_due_days,
                v_amount,
                0,
                'pending'
            );
        END LOOP;

        -- Actualizar cupo utilizado
        UPDATE public.credit_accounts
        SET
            used_balance = used_balance + v_sale.total,
            updated_at = now()
        WHERE id = v_account.id;

        -- Registrar movimiento de compra
        INSERT INTO public.credit_movements (
            customer_id,
            credit_account_id,
            credit_id,
            sale_id,
            movement_type,
            amount,
            description,
            created_by
        )
        VALUES (
            v_sale.customer_id,
            v_account.id,
            v_credit_id,
            p_sale_id,
            'purchase',
            v_sale.total,
            'Crédito generado por aprobación del pedido.',
            auth.uid()
        );
    END IF;

    -- CANCELACIÓN
    IF p_estado = 'cancelled' THEN

        SELECT *
        INTO v_credit
        FROM public.credits
        WHERE sale_id = p_sale_id
        FOR UPDATE;

        IF FOUND THEN

            IF v_credit.total_amount IS NULL
               OR v_credit.total_amount <= 0 THEN
                RAISE EXCEPTION 'El valor del crédito no permite realizar la reversión.';
            END IF;

            -- Comprobar pagos directos
            IF EXISTS (
                SELECT 1
                FROM public.payments
                WHERE credit_id = v_credit.id
            ) THEN
                RAISE EXCEPTION
                    'No se puede cancelar: el crédito tiene pagos registrados.';
            END IF;

            -- Comprobar pagos distribuidos
            IF EXISTS (
                SELECT 1
                FROM public.payment_applications
                WHERE credit_id = v_credit.id
            ) THEN
                RAISE EXCEPTION
                    'No se puede cancelar: el crédito tiene aplicaciones de pago.';
            END IF;

            IF v_credit.paid_amount > 0 THEN
                RAISE EXCEPTION
                    'No se puede cancelar: el crédito tiene saldo pagado.';
            END IF;

            -- Bloquear cuenta
            SELECT *
            INTO v_account
            FROM public.credit_accounts
            WHERE customer_id = v_sale.customer_id
            FOR UPDATE;

            IF NOT FOUND THEN
                RAISE EXCEPTION
                    'No se encontró la cuenta de crédito para liberar el cupo.';
            END IF;

            IF v_account.used_balance < v_credit.total_amount THEN
                RAISE EXCEPTION
                    'El saldo utilizado no permite realizar la reversión.';
            END IF;

            -- Liberar cupo
            UPDATE public.credit_accounts
            SET
                used_balance = used_balance - v_credit.total_amount,
                updated_at = now()
            WHERE id = v_account.id;

            -- Cancelar cuotas
            UPDATE public.installments
            SET status = 'cancelled'
            WHERE credit_id = v_credit.id;

            -- Cancelar crédito conservando historial
            UPDATE public.credits
            SET status = 'cancelled'
            WHERE id = v_credit.id;

            -- Registrar reversión
            INSERT INTO public.credit_movements (
                customer_id,
                credit_account_id,
                credit_id,
                sale_id,
                movement_type,
                amount,
                description,
                created_by
            )
            VALUES (
                v_sale.customer_id,
                v_account.id,
                v_credit.id,
                p_sale_id,
                'reversal',
                v_credit.total_amount,
                'Reversión de crédito por cancelación de pedido sin pagos.',
                auth.uid()
            );
        END IF;

        -- Reservas de transferencia devuelven inventario por trigger al cancelar.
        IF NOT EXISTS(select 1 from ap_transfer_private.reservations r where r.sale_id=p_sale_id) THEN
        -- Devolver inventario
        UPDATE public.products AS p
        SET stock = p.stock + cantidades.cantidad
        FROM (
            SELECT
                product_id,
                SUM(quantity)::integer AS cantidad
            FROM public.sale_items
            WHERE sale_id = p_sale_id
              AND product_id IS NOT NULL
            GROUP BY product_id
        ) AS cantidades
        WHERE p.id = cantidades.product_id;
        END IF;
    END IF;

    -- Actualizar estado del pedido
    UPDATE public.sales
    SET status = p_estado
    WHERE id = p_sale_id;

    RETURN true;
END;
$function$;
alter policy "Cliente crea solicitud propia" on public.credit_applications with check (
(status = 'pending'::text) AND (approved_limit IS NULL) AND (reviewed_by IS NULL) AND (reviewed_at IS NULL) AND (requested_limit = ANY (ARRAY[(100000)::numeric, (200000)::numeric])) AND EXISTS(SELECT 1 FROM public.customers c WHERE c.id=credit_applications.customer_id AND c.user_id=auth.uid()));
alter policy "Cliente sube documentos propios" on storage.objects with check ((bucket_id='documentos_credito') AND ((storage.foldername(name))[1] = (auth.uid())::text));
grant execute on function public.ap_cliente_corregir_solicitud(uuid,timestamptz,text,text,text) to authenticated;
drop function public.ap_checkout_direct_credit_status(),public.ap_cotizar_solicitud_credito(jsonb,text,boolean),public.ap_solicitar_compra_credito(jsonb,text,boolean,numeric,numeric,text,text,jsonb,boolean,text,boolean,uuid),public.ap_credit_direct_receipts(uuid[]);
drop schema ap_direct_credit_private cascade;
commit;
