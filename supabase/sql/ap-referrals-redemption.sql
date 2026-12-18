begin;
create table ap_referrals.redemptions (
  sale_id uuid primary key references public.sales(id),
  inviter_id uuid not null references ap_referrals.wallets(inviter_id),
  merchandise numeric not null check(merchandise>0),
  discount numeric not null check(discount>0 and discount=round(merchandise/10,2)),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  state text not null default 'reserved' check(state in ('reserved','spent','released')),
  check((state='reserved') = (settled_at is null))
);
create index ap_referrals_redemption_reserved on ap_referrals.redemptions(inviter_id) where state='reserved';
create table ap_referrals.checkout_intent (
  xact_id xid8 not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  expected_merchandise numeric not null check(expected_merchandise>0),
  discount numeric check(discount>0),
  primary key(xact_id,user_id)
);
alter table ap_referrals.redemptions enable row level security;
alter table ap_referrals.checkout_intent enable row level security;
revoke all on ap_referrals.redemptions, ap_referrals.checkout_intent from public, anon, authenticated;

-- Read only your own usable coupon balance. Reserved coupons count against the holding cap.
create function public.ap_referrals_checkout_balance()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'coupons',coalesce(w.coupons,0),
    'reserved',(select count(*) from ap_referrals.redemptions r where r.inviter_id=auth.uid() and state='reserved')
  ) from (values(1)) as one(n) left join ap_referrals.wallets w on w.inviter_id=auth.uid()
  where auth.uid() is not null
$$;
revoke all on function public.ap_referrals_checkout_balance() from public,anon,authenticated;
grant execute on function public.ap_referrals_checkout_balance() to authenticated;

create function ap_referrals.checkout_net_price(p_user uuid,p_merchandise numeric)
returns numeric language plpgsql set search_path='' as $$
declare
  quoted numeric; held int; stored int; reduction numeric;
begin
  select expected_merchandise into quoted from ap_referrals.checkout_intent
  where xact_id=pg_current_xact_id() and user_id=p_user and discount is null;
  if not found then return p_merchandise; end if;
  if quoted is distinct from p_merchandise then
    raise exception 'Cambió el precio de tu carrito. Vuelve a revisarlo antes de confirmar.' using errcode='22023';
  end if;
  -- Touch the row so repeatable-read callers cannot reserve against a stale snapshot.
  update ap_referrals.wallets set coupons=coupons where inviter_id=p_user returning coupons into stored;
  if not found then raise exception 'No tienes un bono disponible.' using errcode='22023'; end if;
  select count(*) into held from ap_referrals.redemptions where inviter_id=p_user and state='reserved';
  if stored<=held then raise exception 'No tienes un bono disponible.' using errcode='22023'; end if;
  reduction:=round(p_merchandise/10,2);
  if reduction<=0 or p_merchandise-reduction<=0 then
    raise exception 'No se puede aplicar el bono a este importe.' using errcode='22023';
  end if;
  update ap_referrals.checkout_intent set discount=reduction
  where xact_id=pg_current_xact_id() and user_id=p_user;
  return p_merchandise-reduction;
end $$;

-- Core checkout is still responsible for permissions, proof, destination,
-- products, credit balance, inventory, and all order side effects.
create function public.confirmar_pedido_cliente_v6(
  p_productos jsonb, p_payment_type text, p_recipient_mode text,
  p_delivery jsonb, p_confirm_delivery boolean, p_expected_merchandise numeric,
  p_recipient_name text default null, p_payment_method_id uuid default null,
  p_repayment_frequency text default null, p_payment_mode text default null,
  p_proof_path text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); pedido uuid; reduction numeric;
begin
  if actor is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if not (
    (p_payment_type='contado' and p_payment_mode='contra_entrega') is true
    or (p_payment_type='credito' and p_payment_mode is null) is true
  ) then
    raise exception 'El bono está disponible para pago contra entrega o a crédito, no para transferencias.' using errcode='22023';
  end if;
  if p_expected_merchandise is null or p_expected_merchandise<=0
     or p_expected_merchandise::text in ('NaN','Infinity','-Infinity') then
    raise exception 'Revisa el precio del carrito antes de usar tu bono.' using errcode='22023';
  end if;
  insert into ap_referrals.checkout_intent values(pg_current_xact_id(),actor,p_expected_merchandise,null);
  pedido:=public.confirmar_pedido_cliente_v5(p_productos,p_payment_type,p_recipient_mode,p_delivery,
    p_confirm_delivery,p_recipient_name,p_payment_method_id,p_repayment_frequency,p_payment_mode,p_proof_path);
  delete from ap_referrals.checkout_intent
    where xact_id=pg_current_xact_id() and user_id=actor returning discount into reduction;
  if pedido is null or reduction is null then
    raise exception 'El pedido no pudo aplicar el bono. No se registró ningún cargo.' using errcode='22023';
  end if;
  insert into ap_referrals.redemptions(sale_id,inviter_id,merchandise,discount)
    values(pedido,actor,p_expected_merchandise,reduction);
  return pedido;
end $$;
revoke all on function public.confirmar_pedido_cliente_v6(jsonb,text,text,jsonb,boolean,numeric,text,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.confirmar_pedido_cliente_v6(jsonb,text,text,jsonb,boolean,numeric,text,uuid,text,text,text) to authenticated;

-- A safe, scoping read for receipts (numeric only; no wallet or invitee data).
create function public.ap_referrals_order_discounts(p_sales uuid[])
returns table(sale_id uuid, merchandise numeric, discount numeric)
language sql stable security definer set search_path='' as $$
  select r.sale_id,r.merchandise,r.discount
  from unnest(p_sales[1:100]) id
  join ap_referrals.redemptions r on r.sale_id=id
  where auth.uid() is not null and (r.inviter_id=auth.uid() or public.is_admin())
$$;
revoke all on function public.ap_referrals_order_discounts(uuid[]) from public,anon,authenticated;
grant execute on function public.ap_referrals_order_discounts(uuid[]) to authenticated;

create function ap_referrals.settle_order_coupon()
returns trigger language plpgsql security definer set search_path='' as $$
declare redeemer uuid;
begin
  if new.status='delivered' then
    update ap_referrals.redemptions set state='spent',settled_at=now()
      where sale_id=new.id and state='reserved' returning inviter_id into redeemer;
    if redeemer is not null then
      update ap_referrals.wallets set coupons=coupons-1 where inviter_id=redeemer;
    end if;
  elsif new.status='cancelled' then
    update ap_referrals.redemptions set state='released',settled_at=now()
      where sale_id=new.id and state='reserved';
  end if;
  return new;
end $$;
create trigger ap_referrals_checkout_settled after update of status on public.sales
for each row when (old.status is distinct from new.status and new.status in ('cancelled','delivered'))
execute function ap_referrals.settle_order_coupon();
revoke all on function ap_referrals.checkout_net_price(uuid,numeric), ap_referrals.settle_order_coupon() from public,anon,authenticated;

do $guard$
declare v3 text;
begin
  select p.prosrc into v3 from pg_proc p
  where p.oid='public.confirmar_pedido_cliente_v3(jsonb,text,uuid,text,text,text)'::regprocedure;
  if replace(v3,chr(13),'') is distinct from $baseline$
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

            IF p_proof_path IS NULL
               OR btrim(p_proof_path) = ''
               OR position('..' in p_proof_path) > 0
               OR left(p_proof_path, length(v_user_id::text) + 1)
                    <> v_user_id::text || '/' THEN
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
       AND p_payment_mode = 'transferencia' THEN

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
$baseline$ then
    raise exception 'Checkout v3 cambió; revisa el punto de integración antes de publicar.';
  end if;
end $guard$;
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

            IF p_proof_path IS NULL
               OR btrim(p_proof_path) = ''
               OR position('..' in p_proof_path) > 0
               OR left(p_proof_path, length(v_user_id::text) + 1)
                    <> v_user_id::text || '/' THEN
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
       AND p_payment_mode = 'transferencia' THEN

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
commit;
