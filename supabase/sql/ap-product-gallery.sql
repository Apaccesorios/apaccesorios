-- Keep products.image_url as the cover for older clients and future snapshots.
-- Only secondary photo references are stored here. No objects or old orders
-- are deleted/rewritten by adding, moving or removing a gallery reference.
create schema ap_product_gallery_private;
revoke all on schema ap_product_gallery_private from public, anon, authenticated;

create table ap_product_gallery_private.photos (
  product_id uuid primary key references public.products(id) on delete cascade,
  object_names text[] not null default array[]::text[],
  check (cardinality(object_names)<=7
    and (cardinality(object_names)=0 or array_ndims(object_names)=1)
    and array_position(object_names,null) is null)
);
alter table ap_product_gallery_private.photos enable row level security;
revoke all on ap_product_gallery_private.photos from public, anon, authenticated;

create function ap_product_gallery_private.url_prefix()
returns text language sql immutable set search_path='' as $$
  select 'https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/'::text
$$;

create function ap_product_gallery_private.gallery(p_id uuid,p_cover text)
returns text[] language sql stable set search_path='' as $$
  select coalesce(array_agg(x.url order by x.position),array[]::text[])
  from (
    select 1::bigint as position,$2 as url
    from storage.objects o
    where o.bucket_id='productos' and length($2)<=300
      and o.name=substr($2,length(ap_product_gallery_private.url_prefix())+1)
      and $2=ap_product_gallery_private.url_prefix()||o.name
      and o.name ~* '^[A-Za-z0-9][A-Za-z0-9_-]{0,150}\.(jpe?g|png|webp)$'
    union all
    select f.position+1,ap_product_gallery_private.url_prefix()||f.object_name
    from ap_product_gallery_private.photos g
    cross join lateral unnest(g.object_names) with ordinality as f(object_name,position)
    join storage.objects o on o.bucket_id='productos' and o.name=f.object_name
    where g.product_id=$1 and (ap_product_gallery_private.url_prefix()||f.object_name) is distinct from $2
  ) x
$$;

create function public.ap_product_galleries(p_product_ids uuid[])
returns table(product_id uuid,image_urls text[]) language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if coalesce(cardinality(p_product_ids),0)>100 then
    raise exception 'Consulta un máximo de 100 productos por vez.' using errcode='22023';
  end if;
  return query
  select p.id,ap_product_gallery_private.gallery(p.id,p.image_url)
  from public.products p
  where p.id=any(p_product_ids) and (p.active or (select public.is_admin()) is true);
end
$$;

create function public.ap_product_gallery(p_product_id uuid)
returns text[] language sql stable security invoker set search_path='' as $$
  select coalesce((select g.image_urls from public.ap_product_galleries(array[$1]) g),array[]::text[])
$$;

create function public.admin_guardar_producto_galeria(
  p_id uuid,p_name text,p_category text,p_description text,
  p_purchase_price numeric,p_sale_price numeric,p_stock int,p_image_urls text[]
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  prefix constant text := ap_product_gallery_private.url_prefix();
  image_url text;
  object_names text[] := array[]::text[];
  cover text;
  product_id_saved uuid := p_id;
  object_name_input text;
  stock_current integer;
begin
  if auth.uid() is null or (select public.is_admin()) is not true then
    raise exception 'No tienes permisos de administrador.' using errcode='42501';
  end if;
  if p_image_urls is null or cardinality(p_image_urls)>8
     or (cardinality(p_image_urls)>0 and array_ndims(p_image_urls)<>1) then
    raise exception 'Selecciona hasta 8 fotos.' using errcode='22023';
  end if;
  if p_id is not null then
    select p.stock into stock_current from public.products p where p.id=p_id for update;
    if not found then raise exception 'Producto no encontrado.' using errcode='P0002'; end if;
  end if;

  foreach image_url in array p_image_urls loop
    if image_url is null or length(image_url)>300 or left(image_url,length(prefix))<>prefix then
      raise exception 'Usa una foto subida al catálogo.' using errcode='22023';
    end if;
    object_name_input := substr(image_url,length(prefix)+1);
    if object_name_input !~* '^[A-Za-z0-9][A-Za-z0-9_-]{0,150}\.(jpe?g|png|webp)$'
       or object_name_input=any(object_names) then
      raise exception 'La lista de fotos contiene una imagen inválida o repetida.' using errcode='22023';
    end if;
    if not exists(
      select 1 from storage.objects o where o.bucket_id='productos' and o.name=object_name_input
      and case
        when (o.metadata->>'size') ~ '^[0-9]{1,10}$' then (o.metadata->>'size')::bigint between 1 and 5242880
        else false end
      and lower(o.metadata->>'mimetype') in ('image/jpeg','image/png','image/webp')
    ) then
      raise exception 'Cada foto debe existir en el catálogo y ser JPG, PNG o WebP de hasta 5 MB.' using errcode='22023';
    end if;
    object_names:=array_append(object_names,object_name_input);
  end loop;
  if cardinality(object_names)>0 then cover:=prefix||object_names[1]; end if;

  -- Delegate inventory form semantics to the already deployed admin routines,
  -- in the same transaction; no partially saved product or gallery on errors.
  if p_id is null then
    product_id_saved:=public.admin_crear_producto(p_name,p_category,p_description,p_purchase_price,p_sale_price,p_stock,cover);
  elsif public.admin_editar_producto(p_id,p_name,p_category,p_description,p_purchase_price,p_sale_price,coalesce(p_stock,stock_current),cover) is not true then
    raise exception 'No se pudo actualizar el producto.' using errcode='P0002';
  end if;

  insert into ap_product_gallery_private.photos(product_id,object_names)
    values(product_id_saved,object_names[2:cardinality(object_names)])
    on conflict(product_id) do update set object_names=excluded.object_names;
  return product_id_saved;
end
$$;

revoke execute on all functions in schema ap_product_gallery_private from public,anon,authenticated;
revoke all on function public.ap_product_gallery(uuid),public.ap_product_galleries(uuid[]),
  public.admin_guardar_producto_galeria(uuid,text,text,text,numeric,numeric,int,text[]) from public,anon,authenticated;
grant execute on function public.ap_product_gallery(uuid),public.ap_product_galleries(uuid[]),
  public.admin_guardar_producto_galeria(uuid,text,text,text,numeric,numeric,int,text[]) to authenticated;
