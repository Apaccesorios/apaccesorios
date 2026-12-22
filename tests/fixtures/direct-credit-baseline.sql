create schema auth; create schema storage; create schema ap_transfer_private; create schema ap_referrals; create schema ap_credit_private;
create role anon; create role authenticated; create role ap_guest;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
create table auth.users(id uuid primary key,is_anonymous boolean,email_confirmed_at timestamptz);
create table public.profiles(id uuid primary key,role text);
create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select from public.profiles where id=auth.uid() and role='admin')$$;
create table customers(id uuid primary key,user_id uuid unique);
create table credit_accounts(id uuid primary key default gen_random_uuid(),customer_id uuid unique,approved_limit numeric(12,2) check(approved_limit>=0),used_balance numeric(12,2) check(used_balance>=0 and used_balance<=approved_limit),available_balance numeric generated always as (approved_limit-used_balance) stored,total_verified_payments numeric(12,2),account_status text,updated_at timestamptz default now());
create table products(id uuid primary key,name text,sale_price numeric,stock int,active bool);
create table payment_methods(id uuid primary key,is_active bool);
create table sales(id uuid primary key default gen_random_uuid(),customer_id uuid,sale_date timestamptz,total numeric,payment_type text,payment_method_id uuid,repayment_frequency text,payment_mode text,status text,notes text,shipping_scope text,shipping_city text,shipping_address text,shipping_barrio text);
create table sale_items(id uuid default gen_random_uuid(),sale_id uuid,product_id uuid,product_name text,quantity int,unit_price numeric,subtotal numeric);
create table sale_payment_proofs(sale_id uuid,customer_id uuid,payment_method_id uuid,proof_path text,status text);
create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
create table storage.objects(bucket_id text,name text); alter table storage.objects enable row level security; create policy "Cliente sube documentos propios" on storage.objects for insert to authenticated with check(true);
create table credit_applications(id uuid primary key default gen_random_uuid(),customer_id uuid,status text,approved_limit numeric,reviewed_by uuid,reviewed_at timestamptz,requested_limit numeric); alter table credit_applications enable row level security;create policy "Cliente crea solicitud propia" on credit_applications for insert to authenticated with check(true);grant insert on credit_applications to authenticated;grant usage on schema storage to authenticated;grant insert on storage.objects to authenticated;
create function public.ap_cliente_corregir_solicitud(uuid,timestamptz,text,text,text) returns boolean language sql as $$select true$$;
revoke all on function public.ap_cliente_corregir_solicitud(uuid,timestamptz,text,text,text) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_cliente_corregir_solicitud(uuid,timestamptz,text,text,text) to authenticated;
create table credits(id uuid primary key default gen_random_uuid(),customer_id uuid,sale_id uuid,principal numeric,interest_rate numeric,interest_amount numeric,total_amount numeric,paid_amount numeric,status text,repayment_frequency text,installment_count int,created_at timestamptz default now());
create table installments(id uuid primary key default gen_random_uuid(),credit_id uuid,installment_number int,due_date date,amount numeric,paid_amount numeric,status text);
create table credit_movements(id uuid primary key default gen_random_uuid(),customer_id uuid,credit_account_id uuid,credit_id uuid,sale_id uuid,movement_type text,amount numeric check(amount>0),description text,created_by uuid);
create table payments(id uuid primary key default gen_random_uuid(),credit_id uuid,credit_account_id uuid,amount numeric,payment_method text,payment_date timestamptz,reference text,notes text);
create table payment_applications(payment_id uuid,customer_id uuid,credit_account_id uuid,credit_id uuid,installment_id uuid,amount numeric,created_by uuid);
create table payment_submissions(id uuid primary key default gen_random_uuid(),customer_id uuid,credit_account_id uuid,amount numeric,status text,payment_id uuid,payment_method text,reference text,admin_observations text,reviewed_by uuid,reviewed_at timestamptz,created_at timestamptz default now());
create table ap_transfer_private.reservations(sale_id uuid);create function ap_transfer_private.reserve_intended(uuid) returns boolean language sql as $$select false$$;
create table ap_referrals.wallets(inviter_id uuid primary key,coupons int);
create function public.ap_shipping_destination_context(p_city text) returns jsonb language sql stable as $$select jsonb_build_object('shipping_scope',case when lower(trim(p_city))='cartago' then 'local' else 'national' end)$$;
create function public.confirmar_pedido_cliente_v5(p_productos jsonb,p_payment_type text,p_recipient_mode text,p_delivery jsonb,p_confirm_delivery boolean,p_recipient_name text,p_payment_method_id uuid,p_repayment_frequency text,p_payment_mode text,p_proof_path text) returns uuid language plpgsql security definer set search_path='' as $$declare sale uuid;begin
 if p_confirm_delivery is not true or p_delivery->>'address' is null then raise exception 'Datos de entrega';end if;
 if p_payment_type='credito' and public.ap_shipping_destination_context(p_delivery->>'city')->>'shipping_scope'<>'local' then raise exception 'Solo Cartago';end if;
 sale:=public.confirmar_pedido_cliente_v3(p_productos,p_payment_type,p_payment_method_id,p_repayment_frequency,p_payment_mode,p_proof_path);
 update public.sales set shipping_scope=public.ap_shipping_destination_context(p_delivery->>'city')->>'shipping_scope',shipping_city=p_delivery->>'city',shipping_address=p_delivery->>'address',shipping_barrio=p_delivery->>'barrio' where id=sale;return sale;end $$;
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

CREATE OR REPLACE FUNCTION public.admin_verificar_comprobante_pago(p_submission_id uuid,p_observaciones text DEFAULT NULL::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public' AS $function$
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
