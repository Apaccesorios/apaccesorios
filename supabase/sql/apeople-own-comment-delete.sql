-- Preserve the existing published/named visibility model. This adds only an
-- ownership flag computed from the caller; no account ID or name is exposed.
create or replace view public.comunidad_comentarios with (security_barrier=true) as
select c.id,c.review_id,n.visible_name::text as nombre_publico,c.comment_text,c.created_at,c.parent_comment_id,
  n.author_is_admin as autor_administrador, c.user_id=(select auth.uid()) as es_mio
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

create function public.apeople_eliminar_comentario_propio(p_comment_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  usuario uuid := auth.uid();
begin
  if usuario is null then
    raise exception 'Debes iniciar sesión.' using errcode='42501';
  end if;
  -- Delete only the author's own visible comment. Restricting visibility also
  -- prevents a deleted moderation-hidden parent from republishing its thread
  -- through the existing ON DELETE SET NULL foreign key.
  delete from public.review_comments c
  where c.id=p_comment_id and c.user_id=usuario and c.moderation_status='published'
    and exists(select 1 from public.comunidad_comentarios v where v.id=c.id and v.es_mio);
  -- Existing FKs remove only its public-name row and keep child comments.
  -- Any formerly visible reply to a removed parent remains a standalone row.
  return found;
end
$$;
revoke all on function public.apeople_eliminar_comentario_propio(uuid) from public,anon,authenticated;
grant execute on function public.apeople_eliminar_comentario_propio(uuid) to authenticated;
