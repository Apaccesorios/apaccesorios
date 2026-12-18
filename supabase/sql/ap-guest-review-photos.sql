begin;
-- Apply after guest text reviews and the authenticated opt-in photo migration.
create table ap_guest_private.review_photo_tickets (
  review_id uuid not null references public.product_reviews(id) on delete cascade,
  slot smallint not null check (slot between 1 and 4),
  content_sha text not null check (content_sha ~ '^[a-f0-9]{64}$'),
  storage_path text not null unique,
  expires_at timestamptz not null,
  primary key(review_id,slot),
  unique(review_id,content_sha),
  check(storage_path ~ ('^'||review_id::text||'/publicacion/[a-f0-9-]{36}[.]jpg$'))
);
alter table ap_guest_private.review_photo_tickets enable row level security;
revoke all on ap_guest_private.review_photo_tickets from public,anon,authenticated,ap_guest;

-- Validate the JWT and order owner for every operation, even during a ticket window.
-- For write operations, serialize on the same records as the text-only publisher.
create function ap_guest_private.review_photo_line(p_sale_id uuid,p_line uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=ap_guest_private.actor(); owner_id uuid;
begin
  select c.id into owner_id
  from ap_guest_private.orders g
  join public.sales s on s.id=g.sale_id
  join public.customers c on c.id=s.customer_id and c.user_id=actor
  join public.sale_items i on i.sale_id=s.id
  where g.user_id=actor and g.sale_id=p_sale_id and s.status='delivered'
    and i.id=p_line and i.product_id is not null
  for update of s,i;
  if not found then raise exception 'Este producto no está disponible para opinar.' using errcode='42501'; end if;
  return owner_id;
end $$;
revoke all on function ap_guest_private.review_photo_line(uuid,uuid) from public,anon,authenticated,ap_guest;

create function public.ap_guest_review_photo_can_upload(p_path text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor uuid;
begin
  begin actor:=ap_guest_private.actor();
  exception when insufficient_privilege then return false;
  end;
  return exists(
    select 1 from ap_guest_private.review_photo_tickets t
    join public.product_reviews r on r.id=t.review_id and r.publication_status='draft'
    join public.sale_items i on i.id=r.sale_item_id and i.sale_id=r.sale_id
    join ap_guest_private.orders g on g.sale_id=r.sale_id and g.user_id=actor
    join public.sales s on s.id=g.sale_id and s.customer_id=r.customer_id and s.status='delivered'
    join public.customers c on c.id=s.customer_id and c.user_id=actor
    where t.storage_path=p_path and t.expires_at>now()
  );
end $$;
revoke all on function public.ap_guest_review_photo_can_upload(text) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_review_photo_can_upload(text) to ap_guest;
create policy "Guest may insert an issued review photo only"
  on storage.objects for insert to ap_guest
  with check(bucket_id='apeople_fotos' and public.ap_guest_review_photo_can_upload(name));
-- No guest SELECT/UPDATE/DELETE added; no upsert or public asset URL.

create function public.ap_guest_prepare_review_photos(
  p_sale_id uuid,p_sale_item_id uuid,p_rating integer,p_delivery_speed text,
  p_product_condition text,p_met_expectations boolean,p_review_text text,
  p_photo_shas text[],p_public_consent boolean
)
returns table(storage_path text,content_sha text,uploaded boolean)
language plpgsql security definer set search_path='' as $$
declare owner_id uuid; rid uuid; body text:=btrim(coalesce(p_review_text,'')); file_sha text; next_slot int;
begin
  if p_public_consent is distinct from true or p_photo_shas is null or cardinality(p_photo_shas) not between 1 and 4
    or array_ndims(p_photo_shas)<>1
    or exists(select 1 from unnest(p_photo_shas) h where h is null or h !~ '^[a-f0-9]{64}$')
    or (select count(distinct h) from unnest(p_photo_shas) h)<>cardinality(p_photo_shas)
  then raise exception 'Confirma entre una y cuatro fotos distintas para publicar.' using errcode='22023'; end if;
  if char_length(body)>1000 or body ~* '[^[:space:]@]+@[^[:space:]@]+\.[[:alpha:]]{2,}' or body ~ '([[:digit:]][[:space:]()+.-]*){7}'
  then raise exception 'Revisa la longitud y quita datos de contacto.' using errcode='22023'; end if;
  owner_id:=ap_guest_private.review_photo_line(p_sale_id,p_sale_item_id);
  if exists(select 1 from public.product_reviews r where r.sale_item_id=p_sale_item_id
    and (r.customer_id is distinct from owner_id or r.publication_status is distinct from 'draft'))
  then raise exception 'Este producto ya tiene una opinión.' using errcode='23505'; end if;
  rid:=public.cliente_guardar_encuesta(p_sale_item_id,p_rating,p_delivery_speed,p_product_condition,p_met_expectations,nullif(body,''),true);
  foreach file_sha in array p_photo_shas loop
    if exists(select 1 from ap_guest_private.review_photo_tickets t where t.review_id=rid and t.content_sha=file_sha) then
      update ap_guest_private.review_photo_tickets t set expires_at=now()+interval '24 hours'
      where t.review_id=rid and t.content_sha=file_sha;
    else
      select slot_candidate into next_slot from generate_series(1,4) as slot_candidate
      where not exists(select 1 from ap_guest_private.review_photo_tickets t where t.review_id=rid and t.slot=slot_candidate)
      order by slot_candidate limit 1;
      if next_slot is null then
        raise exception 'Ya se prepararon cuatro fotos. Usa las mismas fotos o publica sin fotos.' using errcode='22023';
      end if;
      insert into ap_guest_private.review_photo_tickets(review_id,slot,content_sha,storage_path,expires_at)
      values(rid,next_slot,file_sha,rid::text||'/publicacion/'||gen_random_uuid()||'.jpg',now()+interval '24 hours');
    end if;
  end loop;
  return query
  select t.storage_path,t.content_sha,exists(
    select 1 from storage.objects o where o.bucket_id='apeople_fotos' and o.name=t.storage_path
  )
  from ap_guest_private.review_photo_tickets t where t.review_id=rid and t.content_sha=any(p_photo_shas)
  order by array_position(p_photo_shas,t.content_sha);
end $$;

create function public.ap_guest_finalize_review_photos(
  p_sale_id uuid,p_sale_item_id uuid,p_paths text[],p_photo_consents boolean[],p_public_consent boolean
)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner_id uuid; rid uuid; updated integer; selected_path text; pos integer:=0;
begin
  if p_public_consent is distinct from true or p_paths is null or cardinality(p_paths) not between 1 and 4
    or array_ndims(p_paths)<>1 or coalesce(array_ndims(p_photo_consents),0)<>1
    or cardinality(p_photo_consents)<>cardinality(p_paths)
    or exists(select 1 from unnest(p_photo_consents) consent where consent is distinct from true)
    or (select count(distinct path) from unnest(p_paths) path)<>cardinality(p_paths)
  then raise exception 'Confirma cada foto y la publicación de tu opinión.' using errcode='22023'; end if;
  owner_id:=ap_guest_private.review_photo_line(p_sale_id,p_sale_item_id);
  select r.id into rid from public.product_reviews r where r.sale_item_id=p_sale_item_id
    and r.sale_id=p_sale_id and r.customer_id=owner_id and r.publication_status='draft' for update;
  if not found then raise exception 'Este producto ya tiene una opinión o no está disponible.' using errcode='23505'; end if;

  foreach selected_path in array p_paths loop
    if not exists(
      select 1 from ap_guest_private.review_photo_tickets t
      join storage.objects o on o.bucket_id='apeople_fotos' and o.name=t.storage_path
      where t.review_id=rid and t.storage_path=selected_path and t.expires_at>now()
        and o.owner_id=auth.uid()::text
        and o.metadata->>'mimetype'='image/jpeg'
        and (case when o.metadata->>'size' ~ '^[0-9]{1,8}$'
          then (o.metadata->>'size')::int between 1 and 5242880 else false end)
    ) then raise exception 'Una foto no se terminó de subir o no está autorizada.' using errcode='22023'; end if;
    pos:=pos+1;
    insert into public.ap_review_shared_photos(review_id,position,storage_path) values(rid,pos,selected_path);
  end loop;
  update public.product_reviews r set display_name='Compra de invitado',is_anonymous=false
    where r.id=rid and r.publication_status='draft';
  get diagnostics updated=row_count;
  if updated<>1 or public.cliente_publicar_resena(rid) is distinct from true
    then raise exception 'No se pudo publicar la opinión.'; end if;
  return rid;
end $$;
revoke all on function public.ap_guest_prepare_review_photos(uuid,uuid,integer,text,text,boolean,text,text[],boolean),
  public.ap_guest_finalize_review_photos(uuid,uuid,text[],boolean[],boolean)
from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_prepare_review_photos(uuid,uuid,integer,text,text,boolean,text,text[],boolean),
  public.ap_guest_finalize_review_photos(uuid,uuid,text[],boolean[],boolean) to ap_guest;

-- Keep uncommitted photo drafts retryable, including publishing text only.
create or replace function public.ap_guest_review_items(p_sale_id uuid)
returns table(sale_item_id uuid, product_name text, published boolean)
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=ap_guest_private.actor();
begin
  return query
  select i.id,coalesce(nullif(btrim(i.product_name::text),''),'Producto'),
    exists(select 1 from public.product_reviews r where r.sale_item_id=i.id and (
      r.publication_status is distinct from 'draft' or not exists(
        select 1 from ap_guest_private.review_photo_tickets t where t.review_id=r.id
      )))
  from ap_guest_private.orders g
  join public.sales s on s.id=g.sale_id
  join public.customers c on c.id=s.customer_id and c.user_id=actor
  join public.sale_items i on i.sale_id=s.id
  where g.user_id=actor and g.sale_id=p_sale_id and s.status='delivered'
    and i.product_id is not null
  order by i.id
  limit 100;
end $$;

create or replace function public.ap_guest_publish_review(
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
  if exists(select 1 from public.product_reviews r where r.sale_item_id=p_sale_item_id and (
    r.publication_status is distinct from 'draft' or not exists(
      select 1 from ap_guest_private.review_photo_tickets t where t.review_id=r.id
    ))) then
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


commit;
