begin;

-- Admin presentation only. Never changes public.sales or customer visibility.
create schema ap_order_archives_private;
revoke all on schema ap_order_archives_private from public,anon,authenticated;

create table ap_order_archives_private.order_archives (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  archived_at timestamptz not null default now(),
  observation text not null check(char_length(observation) between 1 and 300)
);
alter table ap_order_archives_private.order_archives enable row level security;
revoke all on ap_order_archives_private.order_archives from public,anon,authenticated;

create function public.ap_admin_order_archives()
returns uuid[] language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  return array(
    select a.sale_id
    from ap_order_archives_private.order_archives a
    join public.sales s on s.id=a.sale_id
    where s.status='shipped'
    order by a.archived_at desc,a.sale_id
  );
end
$$;

create function public.ap_admin_order_set_archived(p_sale_id uuid,p_archived boolean,p_observacion text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare current_status text; note_text text;
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  if p_sale_id is null or p_archived is null then
    raise exception 'Indica el pedido y la acción que deseas realizar.' using errcode='22023';
  end if;
  select s.status into current_status from public.sales s where s.id=p_sale_id for update;
  if not found then raise exception 'No encontramos ese pedido.' using errcode='22023'; end if;
  if p_archived then
    if current_status is distinct from 'shipped' then
      raise exception 'Solo puedes eliminar de pendientes un pedido enviado que aún espera confirmación de entrega.' using errcode='22023';
    end if;
    note_text:=regexp_replace(p_observacion,'^[[:space:]]+|[[:space:]]+$','','g');
    if note_text is null or char_length(note_text) not between 1 and 300 then
      raise exception 'Escribe una observación de entre 1 y 300 caracteres.' using errcode='22023';
    end if;
    insert into ap_order_archives_private.order_archives(sale_id,observation)
      values(p_sale_id,note_text) on conflict(sale_id) do nothing;
  else
    delete from ap_order_archives_private.order_archives a where a.sale_id=p_sale_id;
  end if;
  return p_archived;
end
$$;

-- Read an individual admin observation only while the order is excluded.
create function public.ap_admin_order_archive_note(p_sale_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  return (
    select a.observation
    from ap_order_archives_private.order_archives a
    join public.sales s on s.id=a.sale_id
    where a.sale_id=p_sale_id and s.status='shipped'
  );
end
$$;

revoke all on function public.ap_admin_order_archives(),
  public.ap_admin_order_set_archived(uuid,boolean,text), public.ap_admin_order_archive_note(uuid) from public,anon,authenticated;
grant execute on function public.ap_admin_order_archives(),
  public.ap_admin_order_set_archived(uuid,boolean,text), public.ap_admin_order_archive_note(uuid) to authenticated;

commit;
