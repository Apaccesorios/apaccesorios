begin;
-- Narrow wrappers only: do not grant the registered user's review routines or
-- access to sales, customers, review tables, or Storage to the guest role.
create function public.ap_guest_review_items(p_sale_id uuid)
returns table(sale_item_id uuid, product_name text, published boolean)
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=ap_guest_private.actor();
begin
  return query
  select i.id,coalesce(nullif(btrim(i.product_name::text),''),'Producto'),
    exists(select 1 from public.product_reviews r where r.sale_item_id=i.id)
  from ap_guest_private.orders g
  join public.sales s on s.id=g.sale_id
  join public.customers c on c.id=s.customer_id and c.user_id=actor
  join public.sale_items i on i.sale_id=s.id
  where g.user_id=actor and g.sale_id=p_sale_id and s.status='delivered'
    and i.product_id is not null
  order by i.id
  limit 100;
end $$;

create function public.ap_guest_publish_review(
  p_sale_id uuid,p_sale_item_id uuid,p_rating integer,p_delivery_speed text,
  p_product_condition text,p_met_expectations boolean,p_review_text text,p_public_consent boolean
)
returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=ap_guest_private.actor(); review_id uuid; body text:=btrim(coalesce(p_review_text,''));
begin
  if p_public_consent is distinct from true then
    raise exception 'Confirma que deseas hacer pública tu opinión.' using errcode='22023';
  end if;
  if char_length(body)>1000 then
    raise exception 'La opinión no puede superar los 1000 caracteres.' using errcode='22023';
  end if;
  if body ~* '[^[:space:]@]+@[^[:space:]@]+\.[[:alpha:]]{2,}' or body ~ '([[:digit:]][[:space:]()+.-]*){7}' then
    raise exception 'Quita direcciones de correo y números de contacto de la opinión.' using errcode='22023';
  end if;
  if p_rating is null or p_rating not between 1 and 5
    or p_delivery_speed is null or p_delivery_speed not in ('Muy rápida','Normal','Demorada')
    or p_product_condition is null or p_product_condition not in ('Excelente','Bueno','Regular','Malo')
    or p_met_expectations is null then
    raise exception 'Completa la calificación y las preguntas del pedido.' using errcode='22023';
  end if;

  -- Serialize attempts against one sold line; reusable Auth identity alone
  -- isn't enough: the guest order mapping and owner must both match.
  perform 1 from ap_guest_private.orders g
  join public.sales s on s.id=g.sale_id
  join public.customers c on c.id=s.customer_id and c.user_id=actor
  join public.sale_items i on i.sale_id=s.id
  where g.user_id=actor and g.sale_id=p_sale_id and s.status='delivered'
    and i.id=p_sale_item_id and i.product_id is not null
  for update of s,i;
  if not found then
    raise exception 'Este producto no está disponible para opinar.' using errcode='42501';
  end if;
  if exists(select 1 from public.product_reviews r where r.sale_item_id=p_sale_item_id) then
    raise exception 'Este producto ya tiene una opinión.' using errcode='23505';
  end if;

  review_id:=public.cliente_guardar_encuesta(
    p_sale_item_id,p_rating,p_delivery_speed,p_product_condition,p_met_expectations,nullif(body,''),true
  );
  -- The signed-in public feed renders display_name only if is_anonymous is
  -- false. This literal alias never contains any guest/contact information.
  update public.product_reviews r
  set display_name='Compra de invitado',is_anonymous=false
  where r.id=review_id and r.sale_id=p_sale_id and r.sale_item_id=p_sale_item_id
    and r.publication_status='draft';
  if not found or public.cliente_publicar_resena(review_id) is distinct from true then
    raise exception 'No se pudo publicar tu opinión.' using errcode='P0001';
  end if;
  return review_id;
end $$;

revoke all on function public.ap_guest_review_items(uuid),
  public.ap_guest_publish_review(uuid,uuid,integer,text,text,boolean,text,boolean)
from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_review_items(uuid),
  public.ap_guest_publish_review(uuid,uuid,integer,text,text,boolean,text,boolean)
to ap_guest;
commit;
