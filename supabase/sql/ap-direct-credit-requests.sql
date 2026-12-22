begin;
-- AP: solicitudes de compra a crédito, sin alta de cupo ni fotografías antes de revisión.
-- Existing sales, applications, debt, documentation, and balances are not changed at migration.
create schema ap_direct_credit_private;
revoke all on schema ap_direct_credit_private from public,anon,authenticated,ap_guest;
create table ap_direct_credit_private.intent (
  xact_id xid8 not null, actor uuid not null, customer_id uuid not null,
  primary key (xact_id,actor)
);
create table ap_direct_credit_private.requests (
  sale_id uuid primary key references public.sales(id) on delete restrict,
  actor uuid not null, customer_id uuid not null,
  client_request_id uuid not null,
  fingerprint jsonb not null, terms_quote jsonb not null, accepted_at timestamptz not null default now(),
  approved_at timestamptz, approved_by uuid, approved_limit_before numeric(12,2),
  approved_delta numeric(12,2) not null default 0 check (approved_delta>=0),
  cancelled_at timestamptz, cancelled_by uuid, reversed_at timestamptz,
  unique(actor,client_request_id)
);
create table ap_direct_credit_private.status_intent (
  xact_id xid8 not null, sale_id uuid not null, target text not null,
  primary key (xact_id,sale_id)
);
alter table ap_direct_credit_private.intent enable row level security;
alter table ap_direct_credit_private.requests enable row level security;
alter table ap_direct_credit_private.status_intent enable row level security;
revoke all on all tables in schema ap_direct_credit_private from public,anon,authenticated,ap_guest;

create function ap_direct_credit_private.registered_customer(p_actor uuid)
returns uuid language sql stable security definer set search_path='' as $$
  select c.id from public.customers c join public.profiles p on p.id=c.user_id
    join auth.users u on u.id=c.user_id
    where c.user_id=$1 and p.role='customer' and u.email_confirmed_at is not null
      and u.is_anonymous is not true
    limit 1
$$;
create function ap_direct_credit_private.eligibility(p_customer uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record; reason text;
begin
  select account_status,available_balance into a from public.credit_accounts where customer_id=p_customer;
  reason:=case
    when p_customer is null then 'unavailable'
    when ap_credit_private.has_late_checkout_installment(p_customer) then 'overdue'
    when a.account_status is not null and a.account_status is distinct from 'active' then 'inactive'
    else 'ok'
  end;
  return jsonb_build_object('eligible',reason='ok','reason',reason,'available_balance',coalesce(a.available_balance,0),
    'has_account',a.account_status is not null,'requires_manual_review',true);
end $$;
create function ap_direct_credit_private.assert_eligible(p_actor uuid)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare customer uuid; result jsonb;
begin
 customer:=ap_direct_credit_private.registered_customer(p_actor);
 if customer is null then raise exception 'Inicia sesión con una cuenta de cliente y correo confirmado.' using errcode='42501'; end if;
 result:=ap_direct_credit_private.eligibility(customer);
 if result->>'reason'='overdue' then raise exception 'Tienes cuotas vencidas. Puedes comprar de contado y ponerte al día.' using errcode='P0001'; end if;
 if result->>'reason'<>'ok' then raise exception 'Tu cuenta de crédito no está activa. Consulta Ayuda AP.' using errcode='P0001'; end if;
 return customer;
end $$;
create function ap_direct_credit_private.request_intended(p_actor uuid,p_customer uuid)
returns boolean language sql volatile security definer set search_path='' as $$
  select exists(select 1 from ap_direct_credit_private.intent
    where xact_id=pg_current_xact_id() and actor=$1 and customer_id=$2)
$$;
create function ap_direct_credit_private.terms_text()
returns text language sql immutable set search_path='' as $$
 select 'Solicitud sujeta a aprobación manual de AP Accesorios. La solicitud no genera deuda ni cupo nuevo. Si se aprueba, las cuotas de la compra comienzan a contarse desde la fecha de aprobación, sin intereses ni cargos de financiación (0% E.A.). El valor de las cuotas y el total se informan en este resumen. Puedes pagar anticipadamente sin penalidad. Si quedan cuotas vencidas, no podrás realizar nuevas compras a crédito hasta ponerte al día. Consulta Créditos, Pedidos o Ayuda AP para gestionar pagos, aclaraciones y tus derechos como consumidor.'
$$;

-- Copy the current legacy core, changing only the checks for trusted requests from this new RPC.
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
        -- Serialize both legacy and direct credit paths for the same customer.
        PERFORM 1 FROM public.customers WHERE id=v_customer_id FOR NO KEY UPDATE;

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

        IF NOT ap_direct_credit_private.request_intended(v_user_id,v_customer_id) AND (NOT FOUND OR v_account.account_status <> 'active') THEN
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

        IF NOT ap_direct_credit_private.request_intended(v_user_id,v_customer_id) AND (NOT FOUND OR v_account.account_status <> 'active') THEN
            RAISE EXCEPTION 'La cuenta de crédito no está activa.';
        END IF;

        IF NOT ap_direct_credit_private.request_intended(v_user_id,v_customer_id) AND v_account.available_balance < v_total THEN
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
  if tg_op='INSERT' and ap_direct_credit_private.request_intended(auth.uid(),new.customer_id) then
    if account_state is not null and account_state is distinct from 'active' then
      raise exception 'Tu cuenta de crédito no está activa. Consulta Ayuda AP.' using errcode='P0001';
    end if;
    if new.status is distinct from 'pending' or new.total is null or new.total<=0 then
      raise exception 'La solicitud de compra es inválida.' using errcode='22023';
    end if;
    return new;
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

CREATE OR REPLACE FUNCTION ap_direct_credit_private.quote_direct(p_productos jsonb, p_frequency text, p_coupon boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=auth.uid(); gross numeric; off numeric; principal numeric;
  available numeric; item_count int; matched int; quantity_ok boolean; stock_ok boolean;
  n int; days_delta int; portion numeric; reference_date date:=(now() at time zone 'America/Bogota')::date; schedule jsonb;
begin
  perform ap_direct_credit_private.assert_eligible(actor);
  if p_frequency is null or p_frequency not in ('weekly','biweekly') or p_coupon is null then
    raise exception 'Selecciona la frecuencia de tus cuotas.' using errcode='22023';
  end if;
  if jsonb_typeof(p_productos) is distinct from 'array' then raise exception 'Revisa el carrito.' using errcode='22023'; end if;
  item_count:=jsonb_array_length(p_productos);
  if item_count not between 1 and 100 then raise exception 'Revisa el carrito.' using errcode='22023'; end if;
  if exists(select 1 from jsonb_array_elements(p_productos) x
    where jsonb_typeof(x) is distinct from 'object'
      or coalesce(x->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(x->>'quantity','') !~ '^[0-9]{1,5}$') then
    raise exception 'Revisa los productos y cantidades del carrito.' using errcode='22023';
  end if;
  with products as (
    select (x->>'product_id')::uuid id, (x->>'quantity')::int quantity from jsonb_array_elements(p_productos) x
  )
  select count(distinct x.id),bool_and(x.quantity between 1 and 10000),
         bool_and(coalesce(p.stock>=x.quantity and p.active and p.sale_price>0,false)),
         sum(p.sale_price*x.quantity)
    into matched,quantity_ok,stock_ok,gross
    from products x left join public.products p on p.id=x.id;
  if matched<>item_count or quantity_ok is distinct from true or stock_ok is distinct from true
     or gross is null or gross<=0 then
    raise exception 'Hay productos repetidos o sin existencias. Revisa el carrito.' using errcode='22023';
  end if;
  off:=0;
  if p_coupon then
    if (select coalesce((select coupons from ap_referrals.wallets where inviter_id=actor),0)
       <= (select count(*) from ap_referrals.redemptions where inviter_id=actor and state='reserved')) then
      raise exception 'No tienes un bono disponible.' using errcode='22023';
    end if;
    off:=round(gross/10,2);
    if off<=0 or gross-off<=0 then raise exception 'No se puede aplicar el bono a este importe.' using errcode='22023'; end if;
  end if;
  principal:=gross-off;
  if principal>9999999999.99 then raise exception 'El valor supera el máximo admitido.' using errcode='22023'; end if;
  n:=case p_frequency when 'weekly' then 4 else 2 end;
  days_delta:=case p_frequency when 'weekly' then 7 else 15 end;
  portion:=round(principal/n,2);
  select jsonb_agg(jsonb_build_object('number',i,'days_after_approval',i*days_delta,
     'example_due_date',reference_date+i*days_delta,
     'amount',case when i=n then principal-portion*(n-1) else portion end) order by i)
    into schedule from generate_series(1,n) i;
  return jsonb_build_object('gross',gross,'discount',off,'principal',principal,'charges',0,
    'interest_rate',0,'total',principal,'currency','COP','reference_date',reference_date,'installments',schedule,
    'terms_version','AP-CREDITO-DIRECTO-1',
    'terms_text',ap_direct_credit_private.terms_text());
end $function$;

create function public.ap_checkout_direct_credit_status()
returns jsonb language sql stable security definer set search_path='' as $$
 select ap_direct_credit_private.eligibility(ap_direct_credit_private.registered_customer(auth.uid()))
$$;
create function public.ap_cotizar_solicitud_credito(p_productos jsonb,p_frequency text,p_coupon boolean)
returns jsonb language sql stable security definer set search_path='' as $$
 select ap_direct_credit_private.quote_direct($1,$2,$3)
$$;

create function public.ap_solicitar_compra_credito(
  p_products jsonb,p_frequency text,p_coupon boolean,p_expected_gross numeric,p_expected_total numeric,
  p_recipient_mode text,p_recipient_name text,p_delivery jsonb,p_confirm_delivery boolean,
  p_terms_version text,p_accept_terms boolean,p_request_id uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); customer uuid; existing ap_direct_credit_private.requests%rowtype;
  request_fingerprint jsonb; live_quote jsonb; sale_id uuid; actual record;
begin
 customer:=ap_direct_credit_private.registered_customer(v_actor);
 if customer is null then raise exception 'Inicia sesión con una cuenta de cliente y correo confirmado.' using errcode='42501'; end if;
 if p_request_id is null or p_accept_terms is distinct from true or p_terms_version is distinct from 'AP-CREDITO-DIRECTO-1'
    or p_confirm_delivery is distinct from true then
   raise exception 'Revisa y acepta la cotización y los datos de entrega antes de solicitar.' using errcode='22023';
 end if;
 -- Customer lock serializes requests, account creation and administrative limit increases.
 perform 1 from public.customers where id=customer for no key update;
 request_fingerprint:=jsonb_build_object('products',p_products,'frequency',p_frequency,'coupon',p_coupon,
   'gross',p_expected_gross,'total',p_expected_total,'recipient_mode',p_recipient_mode,
   'recipient_name',p_recipient_name,'delivery',p_delivery,'terms',p_terms_version);
 select * into existing from ap_direct_credit_private.requests r where r.actor=v_actor and r.client_request_id=p_request_id;
 if found then
   if existing.fingerprint is distinct from request_fingerprint then
     raise exception 'Los datos de esta solicitud cambiaron. Revisa Mis pedidos antes de volver a intentar.' using errcode='22023';
   end if;
   return existing.sale_id;
 end if;
 perform ap_direct_credit_private.assert_eligible(v_actor);
 if public.ap_shipping_destination_context(p_delivery->>'city')->>'shipping_scope' is distinct from 'local' then
   raise exception 'Las compras a crédito solo están disponibles para entregas en Cartago.' using errcode='22023';
 end if;
 live_quote:=ap_direct_credit_private.quote_direct(p_products,p_frequency,p_coupon);
 if (live_quote->>'gross')::numeric is distinct from p_expected_gross
    or (live_quote->>'total')::numeric is distinct from p_expected_total then
   raise exception 'El precio cambió. Revisa la nueva cotización antes de confirmar.' using errcode='22023';
 end if;
 insert into ap_direct_credit_private.intent values(pg_current_xact_id(),v_actor,customer);
 if p_coupon then
   sale_id:=public.confirmar_pedido_cliente_v6(p_products,'credito',p_recipient_mode,p_delivery,
     true,p_expected_gross,p_recipient_name,null,p_frequency,null,null);
 else
   sale_id:=public.confirmar_pedido_cliente_v5(p_products,'credito',p_recipient_mode,p_delivery,
     true,p_recipient_name,null,p_frequency,null,null);
 end if;
 select s.total,s.customer_id,s.status,s.shipping_scope,s.payment_type into actual from public.sales s where s.id=sale_id;
 if actual.total is distinct from p_expected_total or actual.customer_id is distinct from customer
   or actual.status is distinct from 'pending' or actual.shipping_scope is distinct from 'local'
   or actual.payment_type is distinct from 'credito' then
   raise exception 'No se confirmó correctamente la solicitud; revisa el carrito.' using errcode='22023';
 end if;
 insert into ap_direct_credit_private.requests(sale_id,actor,customer_id,client_request_id,fingerprint,terms_quote)
 values(sale_id,v_actor,customer,p_request_id,request_fingerprint,live_quote);
 delete from ap_direct_credit_private.intent where xact_id=pg_current_xact_id() and actor=auth.uid();
 return sale_id;
end $$;

-- Preserve the existing issuance, cancellation, stock, payment and coupon paths.
CREATE OR REPLACE FUNCTION ap_direct_credit_private.admin_update_existing(p_sale_id uuid, p_estado text)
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
                (case when exists(select 1 from ap_direct_credit_private.requests where sale_id=p_sale_id) then (now() at time zone 'America/Bogota')::date else CURRENT_DATE end) + v_due_days,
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

create or replace function public.admin_actualizar_estado_pedido(p_sale_id uuid,p_estado text)
returns boolean language plpgsql security definer set search_path='' as $$
declare s public.sales%rowtype; r ap_direct_credit_private.requests%rowtype;
 a public.credit_accounts%rowtype; before_limit numeric; delta numeric;
begin
 if auth.uid() is null or not coalesce(public.is_admin(),false) then raise exception 'No tienes permisos para administrar pedidos.' using errcode='42501'; end if;
 select * into s from public.sales where id=p_sale_id for update;
 if not found then raise exception 'No se encontró el pedido.'; end if;
 select * into r from ap_direct_credit_private.requests where sale_id=p_sale_id for update;
 if not found then
   if s.payment_type='credito' then perform 1 from public.customers where id=s.customer_id for no key update; end if;
   return ap_direct_credit_private.admin_update_existing(p_sale_id,p_estado);
 end if;
 if s.status=p_estado then return true; end if;
 if not (coalesce((s.status='pending' and p_estado in ('confirmed','cancelled')) or
   (s.status='confirmed' and p_estado in ('preparing','cancelled')) or
   (s.status='preparing' and p_estado in ('shipped','cancelled')),false)) then
   raise exception 'El pedido a crédito debe aprobarse y seguir su orden de estados.' using errcode='22023';
 end if;
 perform 1 from public.customers where id=s.customer_id for no key update;
 insert into ap_direct_credit_private.status_intent values(pg_current_xact_id(),s.id,p_estado);
 if p_estado='confirmed' then
   if ap_direct_credit_private.assert_eligible(r.actor) is distinct from s.customer_id or s.shipping_scope is distinct from 'local'
      or s.total is distinct from (r.terms_quote->>'total')::numeric or
      s.repayment_frequency is distinct from r.fingerprint->>'frequency' or s.payment_type is distinct from 'credito' then
      raise exception 'La solicitud no coincide con la cotización aceptada.' using errcode='22023';
   end if;
   select * into a from public.credit_accounts where customer_id=s.customer_id for update;
   before_limit:=coalesce(a.approved_limit,0);
   delta:=0;
   if coalesce(a.available_balance,0)<s.total then
     perform public.ap_admin_establecer_cupo_manual(s.customer_id,s.total,'Aprobación manual de la compra a crédito '||s.id::text);
     select * into a from public.credit_accounts where customer_id=s.customer_id for update;
     delta:=a.approved_limit-before_limit;
     if delta<0 then raise exception 'No se confirmó el ajuste del cupo.'; end if;
   end if;
   update ap_direct_credit_private.requests set approved_at=now(),approved_by=auth.uid(),
       approved_limit_before=before_limit,approved_delta=delta where sale_id=s.id;
 end if;
 if not ap_direct_credit_private.admin_update_existing(p_sale_id,p_estado) then
   raise exception 'No se pudo guardar el estado del pedido.';
 end if;
 if p_estado='cancelled' then
   -- An unpaid cancellation must not leave credit which was granted exclusively for this order.
   if r.approved_delta>0 then
      select * into a from public.credit_accounts where customer_id=s.customer_id for update;
      if a.id is null or a.approved_limit-r.approved_delta<a.used_balance then
        raise exception 'El saldo actual requiere revisión manual antes de cancelar.' using errcode='P0001';
      end if;
      update public.credit_accounts set approved_limit=approved_limit-r.approved_delta,updated_at=now() where id=a.id;
      insert into public.credit_movements(customer_id,credit_account_id,sale_id,movement_type,amount,description,created_by)
      values(s.customer_id,a.id,s.id,'reversal',r.approved_delta,'Reversión del aumento de cupo por compra cancelada.',auth.uid());
   end if;
   update ap_direct_credit_private.requests set cancelled_at=now(),cancelled_by=auth.uid(),
     reversed_at=case when r.approved_delta>0 then now() else null end where sale_id=s.id;
 end if;
 delete from ap_direct_credit_private.status_intent where xact_id=pg_current_xact_id() and sale_id=s.id;
 return true;
end $$;

-- Defend the accepted terms against direct sales-table updates, and require trusted owner
-- transitions for new purchases. Customer delivery confirmation still uses its existing RPC.
create function ap_direct_credit_private.guard_sale()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
   if exists(select 1 from ap_direct_credit_private.requests where sale_id=old.id) then
     raise exception 'Conservamos este pedido a crédito y su historial. Cancela o archiva el pedido según su estado; no lo elimines.' using errcode='P0001';
   end if;
   return old;
 end if;
 if not exists(select 1 from ap_direct_credit_private.requests where sale_id=old.id) then return new; end if;
 if (new.id,new.customer_id,new.total,new.payment_type,new.payment_mode,new.payment_method_id,new.repayment_frequency,
    new.shipping_scope,new.shipping_city,new.shipping_address,new.shipping_barrio)
      is distinct from
    (old.id,old.customer_id,old.total,old.payment_type,old.payment_mode,old.payment_method_id,old.repayment_frequency,
    old.shipping_scope,old.shipping_city,old.shipping_address,old.shipping_barrio) then
   raise exception 'No puedes cambiar la compra a crédito ya solicitada.' using errcode='22023';
 end if;
 if new.status is distinct from old.status and not (old.status='shipped' and new.status='delivered') and
    not exists(select 1 from ap_direct_credit_private.status_intent
      where xact_id=pg_current_xact_id() and sale_id=old.id and target=new.status) then
   raise exception 'La compra a crédito requiere la aprobación administrativa de AP.' using errcode='42501';
 end if;
 return new;
end $$;
create trigger ap_direct_credit_guard before update on public.sales
for each row execute function ap_direct_credit_private.guard_sale();
create trigger ap_direct_credit_preserve_history before delete on public.sales
for each row execute function ap_direct_credit_private.guard_sale();

create function public.ap_credit_direct_receipts(p_sale_ids uuid[])
returns table(sale_id uuid, terms_quote jsonb, accepted_at timestamptz, approved_at timestamptz)
language sql stable security definer set search_path='' as $$
 select r.sale_id,r.terms_quote,r.accepted_at,r.approved_at from ap_direct_credit_private.requests r
 where coalesce(cardinality($1),0) between 1 and 100 and r.sale_id=any($1)
 and auth.uid() is not null and (r.actor=auth.uid() or coalesce(public.is_admin(),false))
$$;
-- Close legacy applications to new customer submissions and photograph uploads. Keep owner
-- access to existing records and allow customers to read/withdraw previously filed requests.
alter policy "Cliente crea solicitud propia" on public.credit_applications with check (false);
alter policy "Cliente sube documentos propios" on storage.objects with check (false);
revoke execute on function public.ap_cliente_corregir_solicitud(uuid,timestamptz,text,text,text) from public,anon,authenticated,ap_guest;
revoke all on all functions in schema ap_direct_credit_private from public,anon,authenticated,ap_guest;
revoke all on function public.ap_checkout_direct_credit_status(),public.ap_cotizar_solicitud_credito(jsonb,text,boolean),
 public.ap_solicitar_compra_credito(jsonb,text,boolean,numeric,numeric,text,text,jsonb,boolean,text,boolean,uuid),
 public.ap_credit_direct_receipts(uuid[]) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_checkout_direct_credit_status(),public.ap_cotizar_solicitud_credito(jsonb,text,boolean),
 public.ap_solicitar_compra_credito(jsonb,text,boolean,numeric,numeric,text,text,jsonb,boolean,text,boolean,uuid),
 public.ap_credit_direct_receipts(uuid[]) to authenticated;
commit;

