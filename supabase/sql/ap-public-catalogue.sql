begin;
-- Anonymous access is explicit and narrow; never grant anon on products or internal views.
create function public.ap_public_catalogue(p_query text default '', p_category text default '', p_offset integer default 0, p_ids uuid[] default null)
returns table(id uuid,name text,description text,category text,sale_price numeric,image_url text)
language sql stable security definer set search_path='' as $$
  with choices as materialized (
    select p.id,p.name::text,p.description::text,p.category::text,p.sale_price,p.image_url
    from public.products as p
    where p.active is true and p.sale_price is not null and p.sale_price>0
    and (p_ids is null or (pg_catalog.cardinality(p_ids)<=30 and p.id=any(p_ids)))
    and (p_category is null or p_category='' or p.category=pg_catalog.left(p_category,100))
    and (nullif(pg_catalog.btrim(p_query),'') is null or
         pg_catalog.strpos(pg_catalog.lower(p.name),pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(p_query),100)))>0 or
         pg_catalog.strpos(pg_catalog.lower(p.description),pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(p_query),100)))>0)
    order by p.name,p.id
    offset least(greatest(coalesce(p_offset,0),0),10000)
    limit 30
  )
  select p.id,p.name,p.description,p.category,p.sale_price,
    case when p.image_url ~ '^https://edazffbsoslkwprogdiv\.supabase\.co/storage/v1/object/public/productos/[A-Za-z0-9_-]{1,151}\.(jpg|jpeg|png|webp)$' then p.image_url else null end
  from choices p order by p.name,p.id
$$;
create function public.ap_public_catalogue_categories()
returns table(category text)
language sql stable security definer set search_path='' as $$
  select distinct p.category::text as category from public.products p
  where p.active is true and p.sale_price>0 and pg_catalog.length(p.category) between 1 and 100
  order by 1 limit 100
$$;
create function public.ap_public_catalogue_gallery(p_id uuid)
returns text[] language sql stable security definer set search_path='' as $$
  select coalesce((select ap_product_gallery_private.gallery(p.id,p.image_url)
    from public.products p where p.id=p_id and p.active is true and p.sale_price>0),array[]::text[])
$$;
revoke all on function public.ap_public_catalogue(text,text,integer,uuid[]),public.ap_public_catalogue_categories(),public.ap_public_catalogue_gallery(uuid) from public,anon,authenticated;
grant execute on function public.ap_public_catalogue(text,text,integer,uuid[]),public.ap_public_catalogue_categories(),public.ap_public_catalogue_gallery(uuid) to anon,authenticated;
commit;
