-- New names are shown only after an explicit named publish; no historical backfill.
begin;
create schema apeople_private;
revoke all on schema apeople_private from public,anon,authenticated;
grant usage on schema apeople_private to authenticated;
create table apeople_private.comment_public_names (
  comment_id uuid primary key references public.review_comments(id) on delete cascade,
  visible_name text not null check (char_length(visible_name) between 1 and 120)
);
alter table apeople_private.comment_public_names enable row level security;
revoke all on apeople_private.comment_public_names from public,anon,authenticated;

create function apeople_private.publish_named(p_review_id uuid,p_comment_text text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  display_name text;
  cid uuid;
begin
  if viewer is null then
    raise exception 'Debes iniciar sesión.' using errcode='42501';
  end if;
  select nullif(btrim(c.full_name),'') into display_name from public.customers c where c.user_id=viewer;
  if display_name is null then
    raise exception 'Tu cuenta no tiene un nombre registrado. Puedes publicar sin mostrarlo.' using errcode='22023';
  end if;
  if p_comment_text is null or char_length(btrim(p_comment_text)) not between 1 and 1000 then
    raise exception 'Escribe un comentario de máximo 1000 caracteres.' using errcode='22023';
  end if;
  perform 1 from public.product_reviews r where r.id=p_review_id and r.publication_status='published' for share;
  if not found then
    raise exception 'Esta publicación no está disponible.' using errcode='42501';
  end if;
  insert into public.review_comments(review_id,user_id,comment_text,moderation_status)
  values(p_review_id,viewer,btrim(p_comment_text),'published')
  returning id into cid;
  insert into apeople_private.comment_public_names(comment_id,visible_name)
  values(cid,left(display_name,120));
  return cid;
end;
$$;
revoke all on function apeople_private.publish_named(uuid,text) from public,anon,authenticated;
grant execute on function apeople_private.publish_named(uuid,text) to authenticated;
create function public.apeople_comentar_con_nombre(p_review_id uuid,p_comment_text text)
returns uuid language sql set search_path = '' as $$
  select apeople_private.publish_named(p_review_id,p_comment_text)
$$;
revoke all on function public.apeople_comentar_con_nombre(uuid,text) from public,anon,authenticated;
grant execute on function public.apeople_comentar_con_nombre(uuid,text) to authenticated;

-- Preserve the original columns, grants, and moderation filter. Even if the
-- prior view is available without a session, it cannot reveal a real name there.
create or replace view public.comunidad_comentarios with (security_barrier=true) as
select c.id,c.review_id,
  case when (select auth.uid()) is not null then coalesce(n.visible_name,'Comentario anónimo')
       else 'Comentario anónimo' end::text as nombre_publico,
  c.comment_text,c.created_at
from public.review_comments c
join public.product_reviews r on r.id=c.review_id
left join apeople_private.comment_public_names n on n.comment_id=c.id
where c.moderation_status='published' and r.publication_status='published';
commit;
