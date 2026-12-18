begin;
-- Newly consented assets only. Never backfill from review_photos or delivery evidence.
create table if not exists public.ap_review_shared_photos (
  review_id uuid not null references public.product_reviews(id) on delete cascade,
  position smallint not null check (position between 1 and 4),
  storage_path text not null unique,
  consented_at timestamptz not null default now(),
  primary key (review_id,position),
  check (storage_path ~ ('^' || review_id::text || '/publicacion/[a-f0-9-]{36}[.](jpg|png|webp)$'))
);
alter table public.ap_review_shared_photos enable row level security;
revoke all on public.ap_review_shared_photos from public,anon,authenticated;
revoke all on public.review_photos from anon,authenticated;

create or replace function public.apeople_puede_subir_foto(p_path text) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select auth.uid() is not null
    and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
    and exists (
      select 1 from public.product_reviews r
      join public.customers c on c.id=r.customer_id
      join public.sales s on s.id=r.sale_id and s.customer_id=c.id
      where c.user_id=auth.uid() and s.status='delivered' and r.publication_status='draft'
      and (p_path ~ ('^' || r.id::text || '/[1-5]$')
           or p_path ~ ('^' || r.id::text || '/publicacion/[a-f0-9-]{36}[.](jpg|png|webp)$'))
    );
$$;

create or replace function public.apeople_puede_ver_foto(p_path text) returns boolean
language sql stable security definer set search_path=pg_catalog,public as $$
  select auth.uid() is not null
    and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
    and (
      public.is_admin()
      or public.apeople_puede_subir_foto(p_path)
      or exists (
        select 1 from public.review_photos f
        join public.product_reviews r on r.id=f.review_id
        join public.customers c on c.id=r.customer_id
        where f.storage_path=p_path and c.user_id=auth.uid()
      )
      or exists (
        select 1 from public.ap_review_shared_photos f
        join public.product_reviews r on r.id=f.review_id
        join public.customers c on c.id=r.customer_id
        where f.storage_path=p_path
        and (c.user_id=auth.uid() or r.publication_status='published')
      )
    );
$$;

create or replace function public.apeople_obtener_fotos(p_review_id uuid)
returns table(id uuid,review_id uuid,storage_path text,"position" integer)
language sql stable security definer set search_path=pg_catalog,public as $$
  select f.id,f.review_id,f.storage_path,f.position
  from public.review_photos f
  join public.product_reviews r on r.id=f.review_id
  join public.customers c on c.id=r.customer_id
  where f.review_id=p_review_id and auth.uid() is not null
    and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
    and (c.user_id=auth.uid() or public.is_admin())
  order by f.position;
$$;

create or replace function public.ap_review_photo_publish(p_review_id uuid,p_paths text[])
returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_path text; v_pos smallint:=0;
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then
    raise exception 'Debes ingresar con tu cuenta.';
  end if;
  if p_paths is null or cardinality(p_paths) not between 1 and 4 or array_ndims(p_paths)<>1 then
    raise exception 'Selecciona entre una y cuatro fotos.';
  end if;
  -- Lock prior to status or attachment checks. Concurrent normal publication wins safely.
  perform r.id from public.product_reviews r
  join public.customers c on c.id=r.customer_id
  join public.sales s on s.id=r.sale_id and s.customer_id=c.id
  where r.id=p_review_id and c.user_id=auth.uid()
    and r.publication_status='draft' and s.status='delivered' for update of r;
  if not found then raise exception 'Esta opinión no se puede publicar.'; end if;
  foreach v_path in array p_paths loop
    if v_path is null or v_path !~ ('^' || p_review_id::text || '/publicacion/[a-f0-9-]{36}[.](jpg|png|webp)$') then
      raise exception 'La fotografía seleccionada no está autorizada.';
    end if;
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id='apeople_fotos' and o.name=v_path and o.owner_id=auth.uid()::text
        and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp')
        and case when o.metadata->>'size' ~ '^[0-9]{1,8}$'
                 then (o.metadata->>'size')::int between 1 and 5242880 else false end
    ) then raise exception 'La fotografía no está disponible.'; end if;
    v_pos:=v_pos+1;
    insert into public.ap_review_shared_photos(review_id,position,storage_path) values(p_review_id,v_pos,v_path);
  end loop;
  if public.cliente_publicar_resena(p_review_id) is distinct from true then
    raise exception 'No se pudo publicar la opinión.';
  end if;
  return true;
end;
$$;

-- Only public, currently visible photos are returned to the shared feed. Do not use
-- the moderator/owner legacy reader to render a public feed, even on admin sessions.
create or replace function public.ap_review_photo_feed(p_reviews uuid[])
returns table(review_id uuid,storage_path text,"position" smallint)
language sql stable security definer set search_path=pg_catalog,public as $$
  select f.review_id,f.storage_path,f.position
  from public.ap_review_shared_photos f
  join public.product_reviews r on r.id=f.review_id
  where auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
    and cardinality(p_reviews) between 1 and 60
    and r.publication_status='published' and f.review_id=any(p_reviews)
  order by f.review_id,f.position;
$$;

revoke all on function public.ap_review_photo_publish(uuid,text[]) from public,anon;
revoke all on function public.ap_review_photo_feed(uuid[]) from public,anon;
grant execute on function public.ap_review_photo_publish(uuid,text[]) to authenticated;
grant execute on function public.ap_review_photo_feed(uuid[]) to authenticated;
commit;
