begin;
-- Independent, additive exact lookup for a public product detail. Keep both
-- existing catalogue RPC signatures/results unchanged for older deployed apps.
-- The public boolean is equivalent to ap_public_catalogue_v2. No inventory
-- quantity, internal purchase price or customer data is returned.
create function public.ap_public_catalogue_detail(p_id uuid)
returns table(id uuid,name text,description text,category text,sale_price numeric,image_url text,available boolean)
language sql stable security definer set search_path='' as $$
  select p.id,p.name::text,p.description::text,p.category::text,p.sale_price,
    case when p.image_url ~ '^https://edazffbsoslkwprogdiv\.supabase\.co/storage/v1/object/public/productos/[A-Za-z0-9_-]{1,151}\.(jpg|jpeg|png|webp)$' then p.image_url else null end,
    coalesce(p.stock>0,false)
  from public.products p
  where p_id is not null and p.id=p_id and p.active is true and p.sale_price>0
  limit 1
$$;
revoke all on function public.ap_public_catalogue_detail(uuid) from public,anon,authenticated;
grant execute on function public.ap_public_catalogue_detail(uuid) to anon,authenticated;
commit;
