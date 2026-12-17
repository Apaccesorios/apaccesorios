-- Keep delivery instructions independent of order acceptance and private to the
-- purchasing account and authorized store administrators.
begin;
create schema ap_recipient_private;
revoke all on schema ap_recipient_private from public,anon,authenticated;
create table ap_recipient_private.instructions (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  recipient_mode text not null check(recipient_mode in ('anyone','named')),
  recipient_name text,
  constraint recipient_name_matches_mode check (
    (recipient_mode='anyone' and recipient_name is null)
    or (recipient_mode='named' and recipient_name is not null and length(recipient_name) between 2 and 100)
  )
);
alter table ap_recipient_private.instructions enable row level security;
revoke all on ap_recipient_private.instructions from public,anon,authenticated;

create function public.confirmar_pedido_cliente_v4(
  p_productos jsonb, p_payment_type text, p_recipient_mode text,
  p_recipient_name text default null,
  p_payment_method_id uuid default null,
  p_repayment_frequency text default null,
  p_payment_mode text default null, p_proof_path text default null
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  pedido uuid;
  nombre text:=nullif(btrim(regexp_replace(normalize(p_recipient_name), '[[:space:]]+', ' ', 'g')), '');
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión para realizar un pedido.' using errcode='42501'; end if;
  if p_recipient_mode is null or p_recipient_mode not in ('anyone','named') then
    raise exception 'Indica quién puede recibir el pedido.' using errcode='22023';
  end if;
  if p_recipient_mode='named' and (nombre is null or length(nombre) not between 2 and 100
     or nombre !~ '[[:alpha:]]'
     or translate(nombre, chr(39)||'’.-', '') ~ '[^[:alpha:] ]') then
    raise exception 'Escribe un nombre válido de 2 a 100 caracteres para la persona que recibe.' using errcode='22023';
  end if;
  if p_recipient_mode='anyone' then nombre:=null; end if;

  pedido:=public.confirmar_pedido_cliente_v3(p_productos,p_payment_type,p_payment_method_id,
    p_repayment_frequency,p_payment_mode,p_proof_path);
  insert into ap_recipient_private.instructions(sale_id,recipient_mode,recipient_name)
  values(pedido,p_recipient_mode,nombre);
  return pedido;
end
$$;

create function public.ap_order_recipients(p_sale_ids uuid[])
returns table(sale_id uuid, recipient_mode text, recipient_name text)
language sql stable security definer set search_path='' as $$
  select i.sale_id,i.recipient_mode,i.recipient_name
  from ap_recipient_private.instructions i
  join public.sales s on s.id=i.sale_id
  where auth.uid() is not null
    and coalesce(cardinality($1),0) between 1 and 100
    and i.sale_id=any($1)
    and ((select public.is_admin()) or exists (
      select 1 from public.customers c where c.id=s.customer_id and c.user_id=(select auth.uid())
    ))
$$;

revoke all on function public.confirmar_pedido_cliente_v4(jsonb,text,text,text,uuid,text,text,text),public.ap_order_recipients(uuid[]) from public,anon,authenticated;
grant execute on function public.confirmar_pedido_cliente_v4(jsonb,text,text,text,uuid,text,text,text),public.ap_order_recipients(uuid[]) to authenticated;
commit;
