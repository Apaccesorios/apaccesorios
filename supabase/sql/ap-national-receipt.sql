-- Optional private evidence for a national-order delivery confirmation.
-- Apply after ap-national-shipping.sql, which creates sales.shipping_scope.
begin;

create schema ap_receipt_private;
revoke all on schema ap_receipt_private from public, anon, authenticated;

create table ap_receipt_private.photos (
  sale_id uuid not null references public.sales(id) on delete cascade,
  slot smallint not null check (slot between 1 and 4),
  object_id uuid not null unique references storage.objects(id),
  path text not null unique,
  primary key (sale_id, slot)
);
alter table ap_receipt_private.photos enable row level security;
revoke all on table ap_receipt_private.photos from public, anon, authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('fotos_entrega_envio','fotos_entrega_envio',false,5242880,array['image/jpeg','image/png','image/webp']);

create function ap_receipt_private.valid_path(p_sale_id uuid,p_path text)
returns boolean language sql immutable set search_path='' as $$
  select $1 is not null and $2 is not null and $2 ~ (
    '^'||$1::text||'/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.(jpg|jpeg|png|webp)$'
  )
$$;

create function public.ap_foto_entrega_policy(p_path text,p_owner_id text,p_operation text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare
  v_uid uuid:=auth.uid();
  v_sale uuid;
  v_buyer uuid;
  v_status text;
  v_attached boolean;
begin
  if v_uid is null or p_path is null or
     split_part(p_path,'/',1) !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then
    return false;
  end if;
  v_sale:=split_part(p_path,'/',1)::uuid;
  if not ap_receipt_private.valid_path(v_sale,p_path) then return false; end if;
  select c.user_id,s.status into v_buyer,v_status
  from public.sales s join public.customers c on c.id=s.customer_id
  where s.id=v_sale and s.shipping_scope='national';
  if not found then return false; end if;
  if p_operation='upload' then
    return v_status='shipped' and v_buyer=v_uid and p_owner_id=v_uid::text
      and (select public.is_admin()) is not true;
  end if;
  select exists (select 1 from ap_receipt_private.photos f where f.sale_id=v_sale and f.path=p_path) into v_attached;
  if p_operation='read' and v_attached then
    return v_status='delivered' and (v_buyer=v_uid or (select public.is_admin()) is true);
  end if;
  if p_operation in ('read','delete') and not v_attached then
    -- Storage needs SELECT along with DELETE for cleanup. Only the uploader
    -- can see a staging file; even an administrator cannot read it yet.
    return v_buyer=v_uid and p_owner_id=v_uid::text;
  end if;
  return false;
end $$;

create policy ap_receipt_photo_insert on storage.objects for insert to authenticated
  with check (bucket_id='fotos_entrega_envio' and public.ap_foto_entrega_policy(name,owner_id,'upload'));
create policy ap_receipt_photo_select on storage.objects for select to authenticated
  using (bucket_id='fotos_entrega_envio' and public.ap_foto_entrega_policy(name,owner_id,'read'));
create policy ap_receipt_photo_delete on storage.objects for delete to authenticated
  using (bucket_id='fotos_entrega_envio' and public.ap_foto_entrega_policy(name,owner_id,'delete'));
-- A future permissive Storage policy must not allow this bucket to bypass checks.
create policy ap_receipt_photo_insert_guard on storage.objects as restrictive for insert to authenticated
  with check (bucket_id<>'fotos_entrega_envio' or public.ap_foto_entrega_policy(name,owner_id,'upload'));
create policy ap_receipt_photo_select_guard on storage.objects as restrictive for select to authenticated
  using (bucket_id<>'fotos_entrega_envio' or public.ap_foto_entrega_policy(name,owner_id,'read'));
create policy ap_receipt_photo_delete_guard on storage.objects as restrictive for delete to authenticated
  using (bucket_id<>'fotos_entrega_envio' or public.ap_foto_entrega_policy(name,owner_id,'delete'));
create policy ap_receipt_photo_no_update on storage.objects as restrictive for update to authenticated
  using (bucket_id<>'fotos_entrega_envio') with check (bucket_id<>'fotos_entrega_envio');

create function public.ap_confirmar_entrega_con_fotos(p_sale_id uuid,p_paths text[] default '{}'::text[])
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid:=auth.uid();
  v_status text;
  v_path text;
  v_paths text[]:=coalesce(p_paths,'{}'::text[]);
  v_objects uuid[]:='{}'::uuid[];
  v_object uuid;
  v_index integer;
  v_existing text[];
begin
  if v_uid is null or (select public.is_admin()) is true then return false; end if;
  if cardinality(v_paths)>4 or coalesce(array_ndims(v_paths),1)<>1 or coalesce(array_lower(v_paths,1),1)<>1
    or exists(select 1 from unnest(v_paths) as p(path) where not ap_receipt_private.valid_path(p_sale_id,p.path))
    or (select count(distinct p.path) from unnest(v_paths) as p(path))<>cardinality(v_paths) then
    raise exception 'Selecciona hasta cuatro fotos diferentes para este pedido.' using errcode='22023';
  end if;
  select s.status into v_status
  from public.sales s join public.customers c on c.id=s.customer_id
  where s.id=p_sale_id and c.user_id=v_uid and s.shipping_scope='national'
  for update of s;
  if not found then return false; end if;
  if v_status='delivered' then
    select coalesce(array_agg(f.path order by f.slot),'{}'::text[]) into v_existing
    from ap_receipt_private.photos f where f.sale_id=p_sale_id;
    return v_existing=v_paths;
  end if;
  if v_status<>'shipped' then return false; end if;

  foreach v_path in array v_paths loop
    select o.id into v_object from storage.objects o
      where o.bucket_id='fotos_entrega_envio' and o.name=v_path and o.owner_id=v_uid::text
      for key share;
    if not found then
      raise exception 'No se encontró una de las fotos. Vuelve a adjuntarla antes de confirmar.' using errcode='22023';
    end if;
    v_objects:=array_append(v_objects,v_object);
  end loop;
  -- Keep the existing delivery transition, authorization, timestamps and events.
  if public.confirmar_entrega_pedido_cliente(p_sale_id) is not true then return false; end if;
  for v_index in 1..cardinality(v_paths) loop
    insert into ap_receipt_private.photos(sale_id,slot,object_id,path)
    values(p_sale_id,v_index,v_objects[v_index],v_paths[v_index]);
  end loop;
  return true;
end $$;

create function public.ap_fotos_entrega_envio(p_sale_id uuid)
returns text[] language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(f.path order by f.slot),'{}'::text[])
  from ap_receipt_private.photos f
  join public.sales s on s.id=f.sale_id
  join public.customers c on c.id=s.customer_id
  where f.sale_id=p_sale_id and s.shipping_scope='national' and s.status='delivered'
    and (select auth.uid()) is not null and (c.user_id=(select auth.uid()) or (select public.is_admin()) is true)
$$;

revoke execute on all functions in schema ap_receipt_private from public, anon, authenticated;
revoke all on function public.ap_foto_entrega_policy(text,text,text),
  public.ap_confirmar_entrega_con_fotos(uuid,text[]),public.ap_fotos_entrega_envio(uuid)
  from public, anon, authenticated;
grant execute on function public.ap_foto_entrega_policy(text,text,text),
  public.ap_confirmar_entrega_con_fotos(uuid,text[]),public.ap_fotos_entrega_envio(uuid) to authenticated;

commit;
