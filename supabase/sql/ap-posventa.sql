begin;
create schema ap_posventa_private;
revoke all on schema ap_posventa_private from public,anon,authenticated,ap_guest;
grant usage on schema ap_posventa_private to authenticated;
create table ap_posventa_private.cases (
 id uuid primary key default gen_random_uuid(),
 sale_id uuid unique not null references public.sales(id) on delete cascade,
 sale_item_id uuid references public.sale_items(id) on delete set null,
 issue text not null check(issue in ('damaged','incomplete','different','aroma','function','other')),
 body text not null check(char_length(body) between 10 and 500),
 photo_path text unique,
 state text not null default 'received' check(state in ('received','review','resolved')),
 reply text check(reply is null or char_length(reply) between 3 and 500),
 last_handled_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(state<>'resolved' or reply is not null)
);
create index ap_posventa_case_item_idx on ap_posventa_private.cases(sale_item_id) where sale_item_id is not null;
alter table ap_posventa_private.cases enable row level security;
revoke all on ap_posventa_private.cases from public,anon,authenticated,ap_guest;
create function ap_posventa_private.customer_id()
returns uuid language sql stable security definer set search_path='' as $$
 select c.id from public.customers c join public.profiles p on p.id=c.user_id
 join auth.users u on u.id=c.user_id
 where c.user_id=auth.uid() and p.role='customer' and u.is_anonymous is not true
$$;
create function ap_posventa_private.as_json(c ap_posventa_private.cases)
returns jsonb language sql stable set search_path='' as $$
 select (to_jsonb(c)-'last_handled_by') || jsonb_build_object('product_name',(select i.product_name from public.sale_items i where i.id=c.sale_item_id))
$$;
create function ap_posventa_private.clean(p_text text,p_min int)
returns text language plpgsql immutable set search_path='' as $$
declare v text;
begin
 if p_text is null or char_length(p_text)>1000 then
   raise exception 'Revisa el tamaño del mensaje.' using errcode='22023';
 end if;
 v:=regexp_replace(replace(replace(p_text,E'\r\n',E'\n'),E'\r',E'\n'),'^[[:space:]]+|[[:space:]]+$','','g');
 if char_length(v) not between p_min and 500 or v~'[<>]'
     or regexp_replace(v,E'[\n\t]','','g')~'[[:cntrl:]]' then
   raise exception 'Escribe un mensaje en texto simple de hasta 500 caracteres.' using errcode='22023';
 end if;
 return v;
end $$;
create function ap_posventa_private.photo_pattern(actor uuid,sale uuid)
returns text language sql immutable set search_path='' as $$
 select '^'||actor::text||'/'||sale::text||'/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.](jpg|png|webp)$'
$$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('ap_posventa_fotos','ap_posventa_fotos',false,5242880,array['image/jpeg','image/png','image/webp']);
create function ap_posventa_private.allow_photo_upload(p_name text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); customer uuid:=ap_posventa_private.customer_id(); sale uuid;
begin
 if actor is null or customer is null or p_name is null or split_part(p_name,'/',2) !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
 sale:=split_part(p_name,'/',2)::uuid;
 return coalesce(p_name~ap_posventa_private.photo_pattern(actor,sale),false)
  and exists(select 1 from public.sales s where s.id=sale and s.customer_id=customer and s.status='delivered'
    and s.delivered_at<=now() and now()<s.delivered_at+interval '72 hours')
  and not exists(select 1 from ap_posventa_private.cases c where c.sale_id=sale)
  and (select count(*) from storage.objects o
      where o.bucket_id='ap_posventa_fotos' and o.name like actor::text||'/'||sale::text||'/%')<3;
end $$;
create function ap_posventa_private.allow_photo_read(p_name text)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
   select 1 from ap_posventa_private.cases c join public.sales s on s.id=c.sale_id
   where c.photo_path=p_name and (coalesce(public.is_admin(),false) or s.customer_id=ap_posventa_private.customer_id()))
$$;
revoke all on all functions in schema ap_posventa_private from public,anon,authenticated,ap_guest;
grant execute on function ap_posventa_private.allow_photo_upload(text),ap_posventa_private.allow_photo_read(text) to authenticated;
create policy ap_posventa_upload_delivered on storage.objects for insert to authenticated
 with check(bucket_id='ap_posventa_fotos' and ap_posventa_private.allow_photo_upload(name));
create policy ap_posventa_read_attached on storage.objects for select to authenticated
 using(bucket_id='ap_posventa_fotos' and ap_posventa_private.allow_photo_read(name));
create policy ap_posventa_guard_upload on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'ap_posventa_fotos' or ap_posventa_private.allow_photo_upload(name));
create policy ap_posventa_guard_read on storage.objects as restrictive for select to authenticated
 using(bucket_id<>'ap_posventa_fotos' or ap_posventa_private.allow_photo_read(name));
create policy ap_posventa_guard_guest on storage.objects as restrictive for all to anon,ap_guest
 using(bucket_id<>'ap_posventa_fotos') with check(bucket_id<>'ap_posventa_fotos');
create policy ap_posventa_guard_update on storage.objects as restrictive for update to authenticated
 using(bucket_id<>'ap_posventa_fotos') with check(bucket_id<>'ap_posventa_fotos');
create policy ap_posventa_guard_delete on storage.objects as restrictive for delete to authenticated
 using(bucket_id<>'ap_posventa_fotos');
create function public.ap_posventa_mios()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare customer uuid:=ap_posventa_private.customer_id();
begin
 if customer is null then raise exception 'Ingresa con tu cuenta de cliente.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(ap_posventa_private.as_json(c) order by c.created_at desc,c.id desc)
   from ap_posventa_private.cases c join public.sales s on s.id=c.sale_id where s.customer_id=customer),'[]'::jsonb);
end $$;
create function public.ap_posventa_crear(p_sale_id uuid,p_item_id uuid,p_issue text,p_body text,p_photo_path text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); customer uuid:=ap_posventa_private.customer_id(); v ap_posventa_private.cases%rowtype; msg text; delivered timestamptz;
begin
 if actor is null or customer is null then raise exception 'Ingresa con tu cuenta de cliente.' using errcode='42501'; end if;
 select s.delivered_at into delivered from public.sales s where s.id=p_sale_id and s.customer_id=customer and s.status='delivered' for update;
 if not found then raise exception 'Pedido entregado no disponible.' using errcode='42501'; end if;
 select * into v from ap_posventa_private.cases c where c.sale_id=p_sale_id;
 if found then return ap_posventa_private.as_json(v); end if;
 if delivered is null or delivered>clock_timestamp() or clock_timestamp()>=delivered+interval '72 hours' then
   raise exception 'El plazo de 3 días para abrir un caso en esta sección terminó o no se pudo confirmar. Puedes contactarnos en Ayuda.' using errcode='22023';
 end if;
 if p_item_id is not null and not exists(select 1 from public.sale_items i where i.id=p_item_id and i.sale_id=p_sale_id) then
   raise exception 'El producto no corresponde a este pedido.' using errcode='22023';
 end if;
 if p_issue is null or p_issue not in ('damaged','incomplete','different','aroma','function','other') then
   raise exception 'Selecciona un motivo válido.' using errcode='22023';
 end if;
 msg:=ap_posventa_private.clean(p_body,10);
 if p_photo_path is not null and (
   p_photo_path !~ ap_posventa_private.photo_pattern(actor,p_sale_id)
   or not exists(select 1 from storage.objects o where o.bucket_id='ap_posventa_fotos' and o.name=p_photo_path)
 ) then raise exception 'No encontramos una foto válida para este pedido.' using errcode='22023'; end if;
 insert into ap_posventa_private.cases(sale_id,sale_item_id,issue,body,photo_path)
   values(p_sale_id,p_item_id,p_issue,msg,p_photo_path) returning * into v;
 begin
   insert into ap_inbox_private.events(event_key,kind) values('posventa:'||v.id,'posventa') on conflict(event_key) do nothing;
 exception when others then
   raise warning 'El aviso de posventa no pudo registrarse (SQLSTATE %).',SQLSTATE;
 end;
 begin
   perform ap_push_private.emit('posventa:'||v.id,'admin',null,'Un cliente reportó una novedad de posventa.');
 exception when others then
   raise warning 'No se pudo preparar el aviso móvil de posventa (SQLSTATE %).',SQLSTATE;
 end;
 return ap_posventa_private.as_json(v);
end $$;
create function public.ap_posventa_admin_listar()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.is_admin(),false) then raise exception 'Sin acceso.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(ap_posventa_private.as_json(q.item)
   order by q.closed,q.pending_since,q.updated_at desc,q.id)
   from (select c as item,(c.state='resolved') as closed,
           case when c.state<>'resolved' then c.created_at end as pending_since,c.updated_at,c.id
         from ap_posventa_private.cases c order by closed,pending_since,c.updated_at desc,c.id limit 200) q),'[]'::jsonb);
end $$;
create function public.ap_posventa_admin_responder(p_case_id uuid,p_state text,p_reply text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v ap_posventa_private.cases%rowtype; msg text;
begin
 if actor is null or not coalesce(public.is_admin(),false) then raise exception 'Sin acceso.' using errcode='42501'; end if;
 if p_state is null or p_state not in ('received','review','resolved') then raise exception 'Estado no válido.' using errcode='22023'; end if;
 if p_reply is not null then msg:=ap_posventa_private.clean(p_reply,3); end if;
 if p_state='resolved' and msg is null then raise exception 'Escribe una respuesta para resolver el caso.' using errcode='22023'; end if;
 select * into v from ap_posventa_private.cases c where c.id=p_case_id for update;
 if not found then raise exception 'Caso no disponible.' using errcode='22023'; end if;
 if p_state=v.state and coalesce(msg,v.reply) is not distinct from v.reply then return ap_posventa_private.as_json(v); end if;
 if v.state='resolved' or (p_state<>v.state and not (
    (v.state='received' and p_state='review') or (v.state='review' and p_state='resolved')
 )) then raise exception 'No se puede cambiar el caso a ese estado.' using errcode='22023'; end if;
 update ap_posventa_private.cases c
   set state=p_state,reply=coalesce(msg,c.reply),last_handled_by=actor,updated_at=now()
   where c.id=p_case_id returning * into v;
 return ap_posventa_private.as_json(v);
end $$;
revoke all on function public.ap_posventa_mios(),public.ap_posventa_crear(uuid,uuid,text,text,text),
 public.ap_posventa_admin_listar(),public.ap_posventa_admin_responder(uuid,text,text) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_posventa_mios(),public.ap_posventa_crear(uuid,uuid,text,text,text),
 public.ap_posventa_admin_listar(),public.ap_posventa_admin_responder(uuid,text,text) to authenticated;
commit;
