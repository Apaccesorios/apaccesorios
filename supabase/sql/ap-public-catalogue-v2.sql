begin;
-- Additive: old catalogue RPC and private table/view grants remain unchanged.
create or replace function public.ap_public_catalogue_v2(
  p_query text default '', p_category text default '', p_offset integer default 0,
  p_sort text default 'name_asc', p_available_only boolean default false, p_limit integer default 30
)
returns table(id uuid,name text,description text,category text,sale_price numeric,image_url text,available boolean)
language sql stable security definer set search_path='' as $$
  with search as (
    select pg_catalog.regexp_split_to_array(
      pg_catalog.regexp_replace(pg_catalog.translate(pg_catalog.lower(pg_catalog.left(pg_catalog.btrim(coalesce(p_query,'')),100)), 'áéíóúü', 'aeiouu'), '\m(([0-9]+)[[:space:]]*-?[[:space:]]*)?([ap])[[:space:]]*\.?[[:space:]]*m\M\.?', '\2\3m', 'g'),
      '[[:space:]]+') as words
  ), products as (
    select p.id,p.name::text,p.description::text,p.category::text,p.sale_price,p.image_url,
      coalesce(p.stock>0,false) as available,
      pg_catalog.translate(pg_catalog.lower(p.name),'áéíóúü','aeiouu') as sort_name
    from public.products p cross join search
    cross join lateral (select
      pg_catalog.translate(pg_catalog.lower(pg_catalog.concat_ws(' ',p.name,p.description,p.category)),'áéíóúü','aeiouu') as body,
      pg_catalog.translate(pg_catalog.lower(p.name),'áéíóúü','aeiouu') as title
    ) haystack
    cross join lateral (select
      pg_catalog.regexp_replace(haystack.title, '\m(([0-9]+)[[:space:]]*-?[[:space:]]*)?([ap])[[:space:]]*\.?[[:space:]]*m\M\.?', '\2\3m', 'g') as title,
      pg_catalog.regexp_replace(haystack.body, '\m(([0-9]+)[[:space:]]*-?[[:space:]]*)?([ap])[[:space:]]*\.?[[:space:]]*m\M\.?', '\2\3m', 'g') as body
    ) markers
    where p.active is true and p.sale_price>0
      and (nullif(p_category,'') is null or p.category=pg_catalog.left(p_category,100))
      and (not coalesce(p_available_only,false) or p.stock>0)
      and not exists (
        select 1 from pg_catalog.unnest(search.words) as words(word)
        where words.word<>'' and not (
          case when words.word ~ '^([0-9]+)?(am|pm)$' then
            case when markers.title ~ '\m[0-9]+(am|pm)\M'
              then markers.title else markers.body end ~
            ('\m' || case when words.word in ('am','pm') then '[0-9]*' else '' end || words.word || '\M')
          else pg_catalog.strpos(haystack.body, words.word)>0 end
        ))
  )
  select p.id,p.name,p.description,p.category,p.sale_price,
    case when p.image_url ~ '^https://edazffbsoslkwprogdiv\.supabase\.co/storage/v1/object/public/productos/[A-Za-z0-9_-]{1,151}\.(jpg|jpeg|png|webp)$' then p.image_url else null end,
    p.available
  from products p
  order by
    case when p_sort='price_asc' then p.sale_price end asc,
    case when p_sort='price_desc' then p.sale_price end desc,
    case when p_sort='name_desc' then p.sort_name end desc,
    p.sort_name asc,p.id asc
  offset least(greatest(coalesce(p_offset,0),0),10000)
  limit least(greatest(coalesce(p_limit,30),1),250)
$$;
revoke all on function public.ap_public_catalogue_v2(text,text,integer,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.ap_public_catalogue_v2(text,text,integer,text,boolean,integer) to anon,authenticated;
commit;
