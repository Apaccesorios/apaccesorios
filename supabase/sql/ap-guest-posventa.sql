-- Extends unified posventa queue. Requires ap_guest checkout and v37 posventa.
begin;
create function public.ap_guest_posventa_get(p_sale_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=ap_guest_private.actor(); c ap_posventa_private.cases%rowtype;
begin
 if not exists(select 1 from ap_guest_private.orders g where g.sale_id=p_sale_id and g.user_id=actor) then
   raise exception 'Pedido no disponible.' using errcode='42501';
 end if;
 select * into c from ap_posventa_private.cases p where p.sale_id=p_sale_id;
 if not found then return null; end if;
 return ap_posventa_private.as_json(c);
end $$;
create function public.ap_guest_posventa_create(p_sale_id uuid,p_issue text,p_body text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=ap_guest_private.actor(); c ap_posventa_private.cases%rowtype;
 delivery_status text; delivered timestamptz; checked_at timestamptz; msg text;
begin
 select s.status,s.delivered_at into delivery_status,delivered from ap_guest_private.orders g
 join public.sales s on s.id=g.sale_id where g.sale_id=p_sale_id and g.user_id=actor for update of s;
 if not found then raise exception 'Pedido no disponible.' using errcode='42501'; end if;
 select * into c from ap_posventa_private.cases p where p.sale_id=p_sale_id;
 if found then return ap_posventa_private.as_json(c); end if;
 checked_at:=clock_timestamp();
 if delivery_status is distinct from 'delivered' or delivered is null
    or delivered>checked_at or checked_at>=delivered+interval '72 hours' then
   raise exception 'Solo puedes abrir un caso durante los 3 días posteriores a la entrega de este pedido.' using errcode='22023';
 end if;
 if p_issue is null or p_issue not in ('damaged','incomplete','different','aroma','function','other') then
   raise exception 'Selecciona un motivo válido.' using errcode='22023';
 end if;
 msg:=ap_posventa_private.clean(p_body,10);
 insert into ap_posventa_private.cases(sale_id,issue,body) values(p_sale_id,p_issue,msg) returning * into c;
 begin
   insert into ap_inbox_private.events(event_key,kind) values('posventa:'||c.id,'posventa') on conflict(event_key) do nothing;
 exception when others then
   raise warning 'El aviso de posventa no pudo registrarse (SQLSTATE %).',SQLSTATE;
 end;
 begin
   perform ap_push_private.emit('posventa:'||c.id,'admin',null,'Un cliente reportó una novedad de posventa.');
 exception when others then
   raise warning 'El aviso administrativo de posventa no pudo enviarse (SQLSTATE %).',SQLSTATE;
 end;
 return ap_posventa_private.as_json(c);
end $$;
revoke all on function public.ap_guest_posventa_get(uuid),public.ap_guest_posventa_create(uuid,text,text)
 from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_posventa_get(uuid),public.ap_guest_posventa_create(uuid,text,text) to ap_guest;
commit;
