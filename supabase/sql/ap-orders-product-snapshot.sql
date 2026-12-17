-- Additive only: historical rows do not pretend to have an original photo.
begin;
alter table public.sale_items
  add column product_image_snapshot text,
  add column product_snapshot_captured boolean not null default false;
create schema ap_order_private;
revoke all on schema ap_order_private from public,anon,authenticated;
create function ap_order_private.capture_product_image()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.product_image_snapshot := (
    select p.image_url from public.products p where p.id=new.product_id
  );
  new.product_snapshot_captured := true;
  return new;
end
$$;
revoke all on function ap_order_private.capture_product_image() from public,anon,authenticated;
create trigger ap_orders_capture_product_image before insert on public.sale_items
for each row execute function ap_order_private.capture_product_image();

-- The products table stays private. Only signed-in administrators may resolve
-- current photos for old orders, and the result exposes no prices or stock.
grant usage on schema ap_order_private to authenticated;
create function ap_order_private.admin_pedido_fotos(p_product_ids uuid[])
returns table(product_id uuid,image_url text)
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(),false) then
    raise exception 'Solo administradores pueden consultar fotos de pedidos.' using errcode='42501';
  end if;
  if coalesce(cardinality(p_product_ids),0)>100 then
    raise exception 'Solicita como máximo 100 fotos.' using errcode='22023';
  end if;
  return query select p.id,p.image_url from public.products p
    where p.id=any(p_product_ids);
end
$$;
revoke all on function ap_order_private.admin_pedido_fotos(uuid[]) from public,anon,authenticated;
grant execute on function ap_order_private.admin_pedido_fotos(uuid[]) to authenticated;
create function public.admin_pedido_fotos(p_product_ids uuid[])
returns table(product_id uuid,image_url text)
language sql set search_path = '' as $$
  select * from ap_order_private.admin_pedido_fotos(p_product_ids)
$$;
revoke all on function public.admin_pedido_fotos(uuid[]) from public,anon,authenticated;
grant execute on function public.admin_pedido_fotos(uuid[]) to authenticated;

-- Keep existing notification behavior; only rename the visible preparing label.
create or replace function ap_push_private.events()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s text; audience text; msg text; customer uuid; k text;
begin
  if not (select business_enabled or owner_enabled from ap_push_private.settings where singleton) then return new; end if;
  if tg_table_schema='auth' and tg_table_name='users' then
    if new.email_confirmed_at is not null then
      if tg_op='UPDATE' then
        if old.email_confirmed_at is not null then return new; end if;
      end if;
      perform ap_push_private.emit('account:'||new.id,'admin',null,'Se confirmó una cuenta nueva.');
    end if;
    return new;
  end if;
  s := new.status; customer := new.customer_id;
  if tg_op='UPDATE' then
    if old.status is not distinct from s then return new; end if;
  end if;
  k := tg_table_name||':'||new.id||':'||s;
  if tg_table_name='sales' then
    if tg_op='INSERT' and s='pending' then
      perform ap_push_private.emit(k,'admin',null,'Hay un pedido nuevo pendiente de aprobación.');
    elsif tg_op='UPDATE' then
      case s
        when 'confirmed' then msg := 'Tu pedido fue confirmado.';
        when 'preparing' then msg := 'Tu pedido está en proceso de envío.';
        when 'shipped' then msg := 'Tu pedido fue despachado.';
        when 'cancelled' then
          msg := 'Tu pedido fue cancelado.';
          perform ap_push_private.emit(k,'admin',null,'Se canceló un pedido. Revisa el panel.');
        when 'delivered' then
          perform ap_push_private.emit(k,'admin',null,'Un cliente confirmó la entrega de un pedido.');
        else null;
      end case;
      if s='preparing' then
        perform ap_push_private.emit(k,'admin',null,'Tienes un pedido en proceso de envío pendiente de despacho.');
      end if;
      if msg is not null then perform ap_push_private.emit(k,'customer',customer,msg); end if;
    end if;
  elsif tg_table_name='credit_applications' then
    if s='pending' then
      perform ap_push_private.emit(k,'admin',null,'Hay una solicitud de crédito por revisar.');
    elsif tg_op='UPDATE' and s in ('approved','rejected','correction_required') then
      perform ap_push_private.emit(k,'customer',customer,'Hay una actualización en tu solicitud de crédito.');
    end if;
  elsif tg_table_name in ('sale_payment_proofs','payment_submissions') then
    -- Sales proof pending is covered by the new-order notice; only pending
    -- credit installment proofs need a separate reminder.
    if s='pending' and tg_table_name='payment_submissions' then
      perform ap_push_private.emit(k,'admin',null,'Hay un comprobante de pago por revisar.');
    elsif tg_op='UPDATE' and s in ('approved','rejected','verified') then
      perform ap_push_private.emit(k,'customer',customer,'Hay una actualización en tu comprobante de pago.');
    end if;
  end if;
  return new;
exception when others then
  -- The delivery subsystem must not interrupt purchases or signups.
  raise warning 'No se pudo crear un aviso AP (%).', sqlstate;
  return new;
end
$$;
commit;
