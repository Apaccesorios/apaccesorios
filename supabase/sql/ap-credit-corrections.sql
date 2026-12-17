begin;

create schema ap_credit_corrections_private;
revoke all on schema ap_credit_corrections_private from public,anon,authenticated;
grant usage on schema ap_credit_corrections_private to authenticated;

create function ap_credit_corrections_private.resubmit(
  application_id uuid, expected_review timestamptz,
  front_path text, back_path text, selfie_path text
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  actor uuid := auth.uid();
  req public.credit_applications%rowtype;
  item text;
  next_paths text[];
begin
  if actor is null then raise exception 'Debes iniciar sesión.'; end if;
  select a.* into req
  from public.credit_applications a join public.customers c on c.id=a.customer_id
  where a.id=application_id and c.user_id=actor for update of a;
  if not found or req.status is distinct from 'correction_required'
    or req.reviewed_at is distinct from expected_review then
    raise exception 'La solicitud ya no está disponible para corregir. Actualiza la pantalla.';
  end if;
  if front_path is null and back_path is null and selfie_path is null then
    raise exception 'Selecciona al menos una imagen corregida.';
  end if;
  foreach item in array array[front_path,back_path,selfie_path] loop
    if item is null then continue; end if;
    if item !~ ('^'||actor::text||'/credit-corrections/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|webp)$')
       or not exists(select 1 from storage.objects o where o.bucket_id='documentos_credito' and o.name=item) then
      raise exception 'No encontramos uno de los documentos corregidos.';
    end if;
  end loop;
  next_paths:=array[coalesce(front_path,req.document_front_path),coalesce(back_path,req.document_back_path),coalesce(selfie_path,req.selfie_path)];
  if array_position(next_paths,null) is not null
    or (select count(distinct p) from unnest(next_paths) as t(p))<>3
    or next_paths is not distinct from array[req.document_front_path,req.document_back_path,req.selfie_path] then
    raise exception 'La solicitud necesita tres imágenes distintas y al menos una nueva.';
  end if;
  update public.credit_applications set
    document_front_path=next_paths[1], document_back_path=next_paths[2], selfie_path=next_paths[3],
    status='pending', updated_at=now()
  where id=req.id;
  return req.id;
end
$$;
revoke all on function ap_credit_corrections_private.resubmit(uuid,timestamptz,text,text,text) from public,anon;
grant execute on function ap_credit_corrections_private.resubmit(uuid,timestamptz,text,text,text) to authenticated;

create function public.ap_cliente_corregir_solicitud(
  p_application_id uuid, p_expected_review timestamptz, p_front text, p_back text, p_selfie text
) returns uuid language sql security invoker set search_path=''
as $$ select ap_credit_corrections_private.resubmit($1,$2,$3,$4,$5) $$;
revoke all on function public.ap_cliente_corregir_solicitud(uuid,timestamptz,text,text,text) from public,anon;
grant execute on function public.ap_cliente_corregir_solicitud(uuid,timestamptz,text,text,text) to authenticated;

commit;
