begin;
do $guard$
begin
 if (select md5(prosrc) from pg_proc where oid='public.ap_push_claim()'::regprocedure) is distinct from '974fac509a91fd3478928510750c77f1'
 or (select md5(prosrc) from pg_proc where oid='ap_push_private.nudge()'::regprocedure) is distinct from 'b93304cb6f6cad7f29705facf1059c29'
 or (select md5(prosrc) from pg_proc where oid='ap_push_private.events()'::regprocedure) is distinct from '598305eebfd976299047c35c6e2bd19b'
 or (select md5(prosrc) from pg_proc where oid='ap_push_private.emit(text,text,uuid,text)'::regprocedure) is distinct from '0fcbb03e71b8ae40d2538317e0805775'
 or (select md5(prosrc) from pg_proc where oid='ap_push_private.credit_receipt()'::regprocedure) is distinct from '50a85be205ba55f9bdbd8db417badb7c'
 or (select md5(prosrc) from pg_proc where oid='ap_push_private.order_dispatch_job_allowed(text,uuid)'::regprocedure) is distinct from '3320b921e5918d93847a8b0813a97082'
 then raise exception 'AP push baseline changed; review migration'; end if;
end $guard$;
alter table ap_push_private.settings add column customer_updates_enabled boolean not null default false;
-- Narrow private boolean helpers must run as owner because service_role lacks
-- access to the underlying customer/order columns. Keep private ACL unchanged.
alter function ap_push_private.order_dispatch_job_allowed(text,uuid) security definer;
create function ap_push_private.customer_update_allowed(event_key text,target_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
 with parsed as (
   select regexp_match($1,'^buyerupdate:v1:(sales|credit_applications|sale_payment_proofs):([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}):(confirmed|preparing|cancelled|approved|rejected|correction_required|verified)$') a
 )
 select exists (
   select 1 from parsed x join public.sales s on s.id=x.a[2]::uuid
   join public.customers c on c.id=s.customer_id
   where x.a[1]='sales' and x.a[3] in ('confirmed','preparing','cancelled') and s.status=x.a[3] and c.user_id=$2
   union all
   select 1 from parsed x join public.credit_applications s on s.id=x.a[2]::uuid
   join public.customers c on c.id=s.customer_id
   where x.a[1]='credit_applications' and x.a[3] in ('approved','rejected','correction_required') and s.status=x.a[3] and c.user_id=$2
   union all
   select 1 from parsed x join public.sale_payment_proofs s on s.id=x.a[2]::uuid
   join public.sales o on o.id=s.sale_id and o.customer_id=s.customer_id
   join public.customers c on c.id=s.customer_id
   where x.a[1]='sale_payment_proofs' and x.a[3] in ('approved','rejected','verified') and s.status=x.a[3] and c.user_id=$2
 )
$$;
revoke all on function ap_push_private.customer_update_allowed(text,uuid) from public,anon,authenticated,ap_guest;
grant execute on function ap_push_private.customer_update_allowed(text,uuid) to service_role;
create function ap_push_private.customer_update_capture()
returns trigger language plpgsql security definer set search_path='' as $$
declare k text; msg text; queued integer;
begin
 if old.status is not distinct from new.status or new.customer_id is null then return new; end if;
 if tg_table_schema<>'public' or not coalesce((select customer_updates_enabled and not business_enabled from ap_push_private.settings where singleton),false) then return new; end if;
 if tg_table_name='sales' then
   msg:=case new.status when 'confirmed' then 'Tu pedido fue confirmado. Consulta Mis pedidos.'
                        when 'preparing' then 'Tu pedido está en proceso de envío. Consulta Mis pedidos.'
                        when 'cancelled' then 'Tu pedido fue cancelado. Consulta Mis pedidos.' end;
 elsif tg_table_name='credit_applications' then
   msg:=case new.status when 'approved' then 'Hay una actualización en tu solicitud de crédito. Consulta Mis créditos.'
                        when 'rejected' then 'Hay una actualización en tu solicitud de crédito. Consulta Mis créditos.'
                        when 'correction_required' then 'Tu solicitud de crédito requiere una corrección. Consulta Mis créditos.' end;
 elsif tg_table_name='sale_payment_proofs' then
   msg:=case new.status when 'approved' then 'Tu comprobante de compra fue aprobado. Consulta Mis pedidos.'
                        when 'verified' then 'Tu comprobante de compra fue verificado. Consulta Mis pedidos.'
                        when 'rejected' then 'Revisa el resultado de tu comprobante en Mis pedidos.' end;
 end if;
 if msg is null then return new; end if;
 k:='buyerupdate:v1:'||tg_table_name||':'||new.id||':'||new.status;
 insert into ap_push_private.jobs(device_id,event_key,audience,message)
 select d.id,k,'customer',msg
 from public.customers c join public.ap_push_devices d on d.user_id=c.user_id
 join public.profiles p on p.id=d.user_id
 cross join ap_push_private.settings cfg
 where c.id=new.customer_id and p.role='customer' and cfg.singleton
   and cfg.customer_updates_enabled and not cfg.business_enabled
   and ap_push_private.customer_update_allowed(k,d.user_id)
 on conflict(device_id,event_key) do nothing;
 get diagnostics queued=row_count;
 if queued>0 then perform ap_push_private.nudge(); end if;
 return new;
exception when others then
 raise warning 'No se pudo crear un aviso de actualización al comprador (%).',sqlstate;
 return new;
end $$;
revoke all on function ap_push_private.customer_update_capture() from public,anon,authenticated,ap_guest;
create trigger ap_buyer_update_sales after update of status on public.sales for each row execute function ap_push_private.customer_update_capture();
create trigger ap_buyer_update_credit after update of status on public.credit_applications for each row execute function ap_push_private.customer_update_capture();
create trigger ap_buyer_update_proof after update of status on public.sale_payment_proofs for each row execute function ap_push_private.customer_update_capture();
do $patch$
declare old_claim text; new_claim text; old_nudge text; new_nudge text;
begin
 old_claim:=pg_get_functiondef('public.ap_push_claim()'::regprocedure);
 new_claim:=replace(old_claim,$a$where cfg.singleton and
          (cfg.business_enabled$a$,$b$where cfg.singleton and (
          case when starts_with(j.event_key,'buyerupdate:v1:') then
            cfg.customer_updates_enabled and not cfg.business_enabled and j.audience='customer' and ap_push_private.customer_update_allowed(j.event_key,d.user_id)
          else (cfg.business_enabled$b$);
 new_claim:=replace(new_claim,$a$and ap_push_private.order_dispatch_job_allowed(j.event_key,d.user_id))))$a$,$b$and ap_push_private.order_dispatch_job_allowed(j.event_key,d.user_id))) end))$b$);
 old_nudge:=pg_get_functiondef('ap_push_private.nudge()'::regprocedure);
 new_nudge:=replace(old_nudge,$a$((cfg.owner_enabled and j.audience='admin' and d.user_id=cfg.owner_recipient)$a$,$b$(case when starts_with(j.event_key,'buyerupdate:v1:') then
       cfg.customer_updates_enabled and not cfg.business_enabled and j.audience='customer' and ap_push_private.customer_update_allowed(j.event_key,d.user_id)
       else ((cfg.owner_enabled and j.audience='admin' and d.user_id=cfg.owner_recipient)$b$);
 new_nudge:=replace(new_nudge,$a$and ap_push_private.order_dispatch_job_allowed(j.event_key,d.user_id)))$a$,$b$and ap_push_private.order_dispatch_job_allowed(j.event_key,d.user_id))) end)$b$);
 if new_claim=old_claim or new_nudge=old_nudge or position('end)' in new_claim)=0 or position('end)' in new_nudge)=0 then raise exception 'AP push patch anchor absent'; end if;
 execute new_claim;
 execute new_nudge;
end $patch$;
update ap_push_private.settings set customer_updates_enabled=true where singleton;
commit;
