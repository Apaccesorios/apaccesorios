-- Draft: keep older anonymous comments for moderation, without identifying anyone.
begin;
alter table public.review_comments
  add column parent_comment_id uuid references public.review_comments(id) on delete set null;
create index review_comments_parent_created on public.review_comments(parent_comment_id,created_at)
  where parent_comment_id is not null;
alter table apeople_private.comment_public_names
  add column author_is_admin boolean not null default false;

create function apeople_private.publish_thread(p_review_id uuid,p_comment_text text,p_parent_comment_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  is_manager boolean;
  display_name text;
  cid uuid;
begin
  if viewer is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  is_manager := coalesce(public.is_admin(),false);
  if is_manager then
    select nullif(btrim(p.full_name),'') into display_name from public.profiles p
      where p.id=viewer and p.role='admin';
  else
    select nullif(btrim(c.full_name),'') into display_name from public.customers c where c.user_id=viewer;
  end if;
  if display_name is null then
    raise exception 'Tu cuenta no tiene un nombre registrado.' using errcode='22023';
  end if;
  if p_comment_text is null or char_length(btrim(p_comment_text)) not between 1 and 1000 then
    raise exception 'Escribe un comentario de máximo 1000 caracteres.' using errcode='22023';
  end if;
  perform 1 from public.product_reviews r where r.id=p_review_id and r.publication_status='published' for share;
  if not found then raise exception 'Esta publicación no está disponible.' using errcode='42501'; end if;
  if p_parent_comment_id is not null then
    perform 1 from public.review_comments c
      join apeople_private.comment_public_names n on n.comment_id=c.id
      where c.id=p_parent_comment_id and c.review_id=p_review_id
        and c.moderation_status='published' and c.parent_comment_id is null
      for share of c;
    if not found then raise exception 'Este comentario no está disponible para responder.' using errcode='42501'; end if;
  end if;
  insert into public.review_comments(review_id,user_id,comment_text,moderation_status,parent_comment_id)
  values(p_review_id,viewer,btrim(p_comment_text),'published',p_parent_comment_id)
  returning id into cid;
  insert into apeople_private.comment_public_names(comment_id,visible_name,author_is_admin)
  values(cid,left(display_name,120),is_manager);
  return cid;
end
$$;
revoke all on function apeople_private.publish_thread(uuid,text,uuid) from public,anon,authenticated;
grant execute on function apeople_private.publish_thread(uuid,text,uuid) to authenticated;
revoke all on function apeople_private.publish_named(uuid,text) from public,anon,authenticated;

create or replace function public.apeople_comentar_con_nombre(p_review_id uuid,p_comment_text text)
returns uuid language sql set search_path = '' as $$
  select apeople_private.publish_thread(p_review_id,p_comment_text,null)
$$;
create function public.apeople_responder_con_nombre(p_review_id uuid,p_parent_comment_id uuid,p_comment_text text)
returns uuid language plpgsql set search_path = '' as $$
begin
  if p_parent_comment_id is null then raise exception 'Selecciona el comentario a responder.' using errcode='22023'; end if;
  return apeople_private.publish_thread(p_review_id,p_comment_text,p_parent_comment_id);
end
$$;
revoke all on function public.apeople_responder_con_nombre(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.apeople_responder_con_nombre(uuid,uuid,text) to authenticated;

-- Old installed versions must never silently turn an anonymous action into a named one.
create or replace function public.apeople_comentar(p_review_id uuid,p_comment_text text)
returns uuid language plpgsql security invoker set search_path = '' as $$
begin
  raise exception 'Actualiza la app para publicar un comentario con tu nombre.' using errcode='22023';
end
$$;
revoke insert on public.review_comments from public,anon,authenticated;
revoke insert(id,review_id,user_id,comment_text,moderation_status,created_at,updated_at,parent_comment_id)
  on public.review_comments from public,anon,authenticated;

create or replace view public.comunidad_comentarios with (security_barrier=true) as
select c.id,c.review_id,n.visible_name::text as nombre_publico,c.comment_text,c.created_at,c.parent_comment_id,
  n.author_is_admin as autor_administrador
from public.review_comments c
join public.product_reviews r on r.id=c.review_id
join apeople_private.comment_public_names n on n.comment_id=c.id
where (select auth.uid()) is not null and c.moderation_status='published' and r.publication_status='published'
and (c.parent_comment_id is null or exists(
  select 1 from public.review_comments p
  join apeople_private.comment_public_names pn on pn.comment_id=p.id
  where p.id=c.parent_comment_id and p.review_id=c.review_id and p.moderation_status='published'
    and p.parent_comment_id is null
));
revoke select on public.comunidad_comentarios from public,anon;
grant select on public.comunidad_comentarios to authenticated;

create or replace function public.apeople_me_gusta(p_review_id uuid,p_liked boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare viewer uuid := auth.uid();
begin
  if viewer is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_liked is null then raise exception 'Acción no válida.' using errcode='22023'; end if;
  if not coalesce(public.is_admin(),false) and not exists(select 1 from public.customers c where c.user_id=viewer) then
    raise exception 'No se encontró tu perfil.' using errcode='42501';
  end if;
  perform 1 from public.product_reviews r where r.id=p_review_id and r.publication_status='published' for share;
  if not found then raise exception 'Esta publicación no está disponible.' using errcode='42501'; end if;
  if p_liked then
    insert into public.review_likes(review_id,user_id) values(p_review_id,viewer)
      on conflict(review_id,user_id) do nothing;
  else
    delete from public.review_likes where review_id=p_review_id and user_id=viewer;
  end if;
  return p_liked;
end
$$;

CREATE OR REPLACE FUNCTION public.apeople_obtener_publicaciones(p_product_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, product_id uuid, product_name text, product_image_url text, nombre_publico text, rating integer, delivery_speed text, product_condition text, met_expectations boolean, review_text text, published_at timestamp with time zone, total_likes bigint, total_comments bigint, total_photos bigint, liked_by_me boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$

    SELECT
        r.id,
        r.product_id,

        COALESCE(
            p.name::text,
            'Producto'
        ),

        p.image_url::text,

        CASE
            WHEN r.is_anonymous THEN
                'Comprador verificado'
            ELSE
                COALESCE(
                    NULLIF(TRIM(r.display_name), ''),
                    'Comprador verificado'
                )
        END,

        r.rating,
        r.delivery_speed,
        r.product_condition,
        r.met_expectations,
        r.review_text,
        r.published_at,

        -- TOTAL DE ME GUSTA

        (
            SELECT COUNT(*)
            FROM public.review_likes l
            WHERE l.review_id = r.id
        ),

        -- TOTAL DE COMENTARIOS VISIBLES

        (
            SELECT COUNT(*)
            FROM public.comunidad_comentarios rc
            WHERE rc.review_id = r.id
        ),

        -- TOTAL DE FOTOGRAFÍAS

        (
            SELECT COUNT(*)
            FROM public.review_photos f
            WHERE f.review_id = r.id
        ),

        -- VERIFICAR MI REACCIÓN

        EXISTS (
            SELECT 1
            FROM public.review_likes l
            WHERE l.review_id = r.id
              AND l.user_id = auth.uid()
        )

    FROM public.product_reviews r

    LEFT JOIN public.products p
        ON p.id = r.product_id

    WHERE auth.uid() IS NOT NULL

      AND r.publication_status = 'published'

      AND (
          p_product_id IS NULL
          OR r.product_id = p_product_id
      )

    ORDER BY
        r.published_at DESC NULLS LAST,
        r.id DESC

    LIMIT LEAST(
        GREATEST(COALESCE(p_limit, 20), 1),
        50
    )

    OFFSET GREATEST(
        COALESCE(p_offset, 0),
        0
    );

$function$;
commit;
