-- Catalog import staging. Nothing in this migration creates an active product.
begin;
create schema if not exists ap_catalog_private;
revoke all on schema ap_catalog_private from public, anon, authenticated;

create table if not exists ap_catalog_private.drafts (
  id uuid primary key,
  source_key text not null unique check (length(source_key) between 1 and 220),
  name text not null check (length(name) between 1 and 220),
  reference text check (length(reference) <= 120),
  category text check (length(category) <= 120),
  description text check (length(description) <= 4000),
  cost numeric(12,2) check (cost > 0),
  source_retail numeric(12,2) check (source_retail > 0 and (cost is null or source_retail >= cost)),
  photo_paths text[] not null default '{}'::text[] check (cardinality(photo_paths) <= 8),
  product_id uuid unique references public.products(id) on delete restrict,
  published_at timestamptz,
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  check ((product_id is null) = (published_at is null))
);
alter table ap_catalog_private.drafts enable row level security;
revoke all on table ap_catalog_private.drafts from public, anon, authenticated;
create index if not exists ap_catalog_pending_order
on ap_catalog_private.drafts (lower(name), source_key, id) where product_id is null;
create index if not exists ap_catalog_draft_photo_paths
on ap_catalog_private.drafts using gin(photo_paths) where product_id is null;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('catalogo_borradores','catalogo_borradores',false,5242880,
  array['image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;
do $$
begin
  if not exists(
    select 1 from storage.buckets b where b.id='catalogo_borradores'
    and b.public is false and b.file_size_limit=5242880
    and b.allowed_mime_types @> array['image/jpeg','image/png','image/webp']
    and b.allowed_mime_types <@ array['image/jpeg','image/png','image/webp']
  ) then raise exception 'Configuración inesperada del almacén privado de borradores.'; end if;
end $$;
drop policy if exists "ap_catalog_drafts_read_admin" on storage.objects;
create policy "ap_catalog_drafts_read_admin" on storage.objects
for select to authenticated
using (bucket_id='catalogo_borradores' and (select public.is_admin()));
drop policy if exists "ap_catalog_drafts_guard_read" on storage.objects;
create policy "ap_catalog_drafts_guard_read" on storage.objects as restrictive
for select to anon,authenticated
using (bucket_id<>'catalogo_borradores' or (select public.is_admin()));
drop policy if exists "ap_catalog_drafts_guard_client_insert" on storage.objects;
create policy "ap_catalog_drafts_guard_client_insert" on storage.objects as restrictive
for insert to anon,authenticated with check(bucket_id<>'catalogo_borradores');
drop policy if exists "ap_catalog_drafts_guard_client_update" on storage.objects;
create policy "ap_catalog_drafts_guard_client_update" on storage.objects as restrictive
for update to anon,authenticated using(bucket_id<>'catalogo_borradores')
with check(bucket_id<>'catalogo_borradores');
drop policy if exists "ap_catalog_drafts_guard_client_delete" on storage.objects;
create policy "ap_catalog_drafts_guard_client_delete" on storage.objects as restrictive
for delete to anon,authenticated using(bucket_id<>'catalogo_borradores');

create or replace function ap_catalog_private.require_admin()
returns void language plpgsql stable set search_path to '' as $$
begin
  if auth.uid() is null or (select public.is_admin()) is not true then
    raise exception 'No tienes permisos de administrador.' using errcode='42501';
  end if;
end $$;

create or replace function ap_catalog_private.ready_photos(p_paths text[])
returns text[] language sql stable set search_path to '' as $$
  select coalesce(array_agg(p.path order by p.position),'{}'::text[])
  from unnest(p_paths) with ordinality p(path,position)
  join storage.objects o on o.bucket_id='catalogo_borradores' and o.name=p.path
  where lower(o.metadata->>'mimetype') in ('image/jpeg','image/png','image/webp')
    and case when (o.metadata->>'size') ~ '^[0-9]{1,10}$'
          then (o.metadata->>'size')::bigint between 1 and 5242880 else false end
$$;

-- Only a trusted operator through SQL may stage the matched source manifests.
-- p_rows entries: {id, source_key, name, reference?, category?, description?,
--                  cost?, source_retail?, images?: ["draft-<id>-01.jpg", ...]}.
-- id and source_key stable for retries. Existing published products are not touched.
create or replace function ap_catalog_private.stage_import(p_rows jsonb)
returns jsonb language plpgsql volatile set search_path to '' as $$
declare
  x jsonb;
  v_id uuid;
  v_source text;
  v_name text;
  v_reference text;
  v_category text;
  v_description text;
  v_cost numeric;
  v_retail numeric;
  v_paths text[];
  v_path text;
  v_position integer;
  existing ap_catalog_private.drafts%rowtype;
  item_count integer:=0;
  skipped_published integer:=0;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Entrega un lote de borradores en formato arreglo.' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 50 then
    raise exception 'Usa lotes de 1 a 50 borradores.' using errcode='22023';
  end if;
  for x in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(x) is distinct from 'object'
       or jsonb_typeof(x->'id') is distinct from 'string'
       or jsonb_typeof(x->'source_key') is distinct from 'string'
       or jsonb_typeof(x->'name') is distinct from 'string'
       or exists (select 1 from jsonb_each(x) kv where kv.key not in
                          ('id','source_key','name','reference','category','description','cost','source_retail','images'))
       or exists (select 1 from jsonb_each(x) kv where
          (kv.key in ('reference','category','description') and jsonb_typeof(kv.value) not in ('null','string'))
          or (kv.key in ('cost','source_retail') and jsonb_typeof(kv.value) not in ('null','number'))) then
      raise exception 'Un borrador contiene campos inválidos.' using errcode='22023';
    end if;
    v_id:=(x->>'id')::uuid;
    v_source:=btrim(x->>'source_key'); v_name:=btrim(x->>'name');
    v_reference:=nullif(btrim(x->>'reference'),'');
    v_category:=nullif(btrim(x->>'category'),'');
    v_description:=nullif(btrim(x->>'description'),'');
    v_cost:=(x->>'cost')::numeric; v_retail:=(x->>'source_retail')::numeric;
    if (v_cost is not null and (v_cost<=0 or v_cost>9999999999.99 or round(v_cost,2)<>v_cost))
      or (v_retail is not null and (v_retail<=0 or v_retail>9999999999.99 or round(v_retail,2)<>v_retail)) then
      raise exception 'El precio de origen debe ser positivo, con máximo dos decimales.' using errcode='22023';
    end if;
    select * into existing from ap_catalog_private.drafts d where d.source_key=v_source for update;
    if found and existing.id is distinct from v_id then
      raise exception 'La clave original ya está ligada a otro borrador.' using errcode='22023';
    end if;
    if existing.product_id is not null then
      skipped_published:=skipped_published+1;
      continue;
    end if;
    v_paths:='{}'::text[];
    if x ? 'images' then
      if jsonb_typeof(x->'images') is distinct from 'array' then
        raise exception 'Las fotos del borrador deben ser un arreglo.' using errcode='22023';
      end if;
      if jsonb_array_length(x->'images')>8 then
        raise exception 'Cada borrador admite hasta 8 fotos.' using errcode='22023';
      end if;
      v_position:=0;
      for v_path in select jsonb_array_elements_text(x->'images') loop
        v_position:=v_position+1;
        if v_path is null or v_path !~ ('^draft-'||v_id::text||'-'||lpad(v_position::text,2,'0')||'\.(jpg|jpeg|png|webp)$') then
          raise exception 'Una foto no tiene la ruta determinista aprobada del borrador.' using errcode='22023';
        end if;
        v_paths:=array_append(v_paths,v_path);
      end loop;
    end if;
    insert into ap_catalog_private.drafts(id,source_key,name,reference,category,description,cost,source_retail,photo_paths)
    values(v_id,v_source,v_name,v_reference,v_category,v_description,v_cost,v_retail,v_paths)
    on conflict(source_key) do update
    set name=excluded.name,reference=excluded.reference,category=excluded.category,
      description=excluded.description,cost=excluded.cost,source_retail=excluded.source_retail,
      photo_paths=case when x ? 'images' then excluded.photo_paths else drafts.photo_paths end,
      updated_at=statement_timestamp()
    where drafts.product_id is null and drafts.id=excluded.id;
    if not found then
      -- Handles a publication or conflicting id made concurrently with import.
      select * into existing from ap_catalog_private.drafts d where d.source_key=v_source;
      if existing.id is distinct from v_id then
        raise exception 'La clave original ya está ligada a otro borrador.' using errcode='22023';
      end if;
      skipped_published:=skipped_published+1;
    else
      item_count:=item_count+1;
    end if;
  end loop;
  return jsonb_build_object('staged',item_count,'skipped_published',skipped_published);
end $$;

create or replace function public.ap_catalog_draft_list(
  p_query text default null,p_offset integer default 0,p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare term text:=lower(left(btrim(coalesce(p_query,'')),140));
begin
  perform ap_catalog_private.require_admin();
  if p_offset is null or p_offset not between 0 and 100000 or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Paginación no válida.' using errcode='22023';
  end if;
  return (
    with matched as materialized (
      select d.id,d.name,d.category,d.reference,d.cost,d.photo_paths,d.updated_at,d.source_key
      from ap_catalog_private.drafts d
      where d.product_id is null and (term='' or strpos(lower(concat_ws(' ',d.name,d.reference,d.category)),term)>0)
    ), page as (
      select m.*, cardinality(ap_catalog_private.ready_photos(m.photo_paths)) as photo_count
      from (select * from matched order by lower(name),source_key,id offset p_offset limit p_limit) m
    )
    select jsonb_build_object('total',(select count(*) from matched),'items',
      coalesce((select jsonb_agg(jsonb_build_object(
        'id',j.id,'name',j.name,'category',j.category,'cost',j.cost,'reference',j.reference,
        'photo_count',j.photo_count,'needs_photo',j.photo_count=0 or j.photo_count<cardinality(j.photo_paths),
        'updated_at',j.updated_at
      ) order by lower(j.name),j.source_key,j.id) from page j),'[]'::jsonb))
  );
end $$;

create or replace function public.ap_catalog_draft_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare d ap_catalog_private.drafts%rowtype; v_paths text[];
begin
  perform ap_catalog_private.require_admin();
  select * into d from ap_catalog_private.drafts where id=p_id;
  if not found then raise exception 'Borrador no encontrado.' using errcode='P0002'; end if;
  v_paths:=ap_catalog_private.ready_photos(d.photo_paths);
  return jsonb_build_object('id',d.id,'name',d.name,'reference',d.reference,'category',d.category,
    'description',d.description,'cost',d.cost,'source_retail',d.source_retail,'images',to_jsonb(v_paths),
    'status',case when d.product_id is null then 'draft' else 'published' end,
    'product_id',d.product_id,'missing_photo_count',cardinality(d.photo_paths)-cardinality(v_paths));
end $$;

create or replace function public.ap_catalog_draft_publish(
  p_id uuid,p_sale_price numeric,p_stock integer,p_category text,p_description text,p_images text[],
  p_cost numeric default null)
returns uuid language plpgsql volatile security definer set search_path to '' as $$
declare
  d ap_catalog_private.drafts%rowtype;
  target_category text:=nullif(btrim(p_category),'');
  target_description text:=nullif(btrim(p_description),'');
  target_cost numeric;
  image_urls text[];
  actual_paths text[];
  result uuid;
begin
  perform ap_catalog_private.require_admin();
  select * into d from ap_catalog_private.drafts where id=p_id for update;
  if not found then raise exception 'Borrador no encontrado.' using errcode='P0002'; end if;
  if d.product_id is not null then return d.product_id; end if;
  target_cost:=coalesce(d.cost,p_cost);
  if d.cost is not null and p_cost is not null and p_cost is distinct from d.cost then
    raise exception 'El costo confirmado del PDF no se puede reemplazar al publicar.' using errcode='22023';
  end if;
  if target_cost is null or not (target_cost between .01 and 9999999999.99) or round(target_cost,2)<>target_cost then
    raise exception 'Confirma un costo de compra positivo antes de publicar.' using errcode='22023';
  end if;
  if p_sale_price is null or not (p_sale_price between .01 and 9999999999.99) or round(p_sale_price,2)<>p_sale_price then
    raise exception 'Ingresa un precio de venta positivo con máximo dos decimales.' using errcode='22023';
  end if;
  if p_stock is null or p_stock not between 1 and 1000000 then
    raise exception 'Confirma un inventario mayor que cero antes de publicar.' using errcode='22023';
  end if;
  if target_category is null or length(target_category)>120 or length(target_description)>4000 then
    raise exception 'Completa la categoría y revisa el largo de la descripción.' using errcode='22023';
  end if;
  actual_paths:=ap_catalog_private.ready_photos(d.photo_paths);
  if cardinality(actual_paths)=0 or p_images is distinct from actual_paths
      or actual_paths is distinct from d.photo_paths then
    raise exception 'Falta una foto original aprobada. No publicamos este borrador.' using errcode='22023';
  end if;
  -- The user explicitly started this item's publication. Certify that every
  -- deterministic public copy has the byte-count, media type and (when
  -- provided by storage) ETag of the exact authorized private original.
  if exists (
    select 1 from unnest(actual_paths) path(name)
    join storage.objects orig on orig.bucket_id='catalogo_borradores' and orig.name=path.name
    left join storage.objects copy on copy.bucket_id='productos' and copy.name=path.name
    where copy.name is null or (copy.metadata->>'size') is distinct from (orig.metadata->>'size')
    or lower(copy.metadata->>'mimetype') is distinct from lower(orig.metadata->>'mimetype')
    or (coalesce(copy.metadata->>'eTag',copy.metadata->>'etag') is not null
      and coalesce(orig.metadata->>'eTag',orig.metadata->>'etag') is not null
      and trim(both '"' from coalesce(copy.metadata->>'eTag',copy.metadata->>'etag'))
          is distinct from trim(both '"' from coalesce(orig.metadata->>'eTag',orig.metadata->>'etag')))
  ) then
    raise exception 'No se pudo validar una copia de las fotos originales.' using errcode='22023';
  end if;
  select array_agg(ap_product_gallery_private.url_prefix()||im.path order by im.position)
    into image_urls from unnest(p_images) with ordinality im(path,position);
  result:=public.admin_guardar_producto_galeria(null,d.name,target_category,target_description,
      target_cost,p_sale_price,p_stock,image_urls);
  if result is null then raise exception 'No se pudo guardar el producto.'; end if;
  update ap_catalog_private.drafts
    set product_id=result,cost=target_cost,
      -- The source price is only an aid for review; an entered missing cost
      -- can be higher than it and must not invalidate the publication.
      source_retail=case when source_retail<target_cost and cost is null then null else source_retail end,
      category=target_category,description=target_description,
      published_at=statement_timestamp(),updated_at=statement_timestamp()
    where id=p_id;
  return result;
end $$;

revoke all on all functions in schema ap_catalog_private from public, anon, authenticated;
revoke all on function public.ap_catalog_draft_list(text,integer,integer) from public,anon,authenticated;
revoke all on function public.ap_catalog_draft_get(uuid) from public,anon,authenticated;
revoke all on function public.ap_catalog_draft_publish(uuid,numeric,integer,text,text,text[],numeric) from public,anon,authenticated;
grant execute on function public.ap_catalog_draft_list(text,integer,integer) to authenticated;
grant execute on function public.ap_catalog_draft_get(uuid) to authenticated;
grant execute on function public.ap_catalog_draft_publish(uuid,numeric,integer,text,text,text[],numeric) to authenticated;
commit;
