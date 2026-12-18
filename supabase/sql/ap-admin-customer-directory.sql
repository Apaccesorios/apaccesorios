begin;
create schema ap_customer_directory_private;
revoke all on schema ap_customer_directory_private from public,anon,authenticated,ap_guest;
create table ap_customer_directory_private.hidden (
 customer_id uuid primary key references public.customers(id) on delete cascade,
 reason text not null check(char_length(reason) between 3 and 300),
 hidden_by uuid references auth.users(id) on delete set null,
 hidden_at timestamptz not null default now()
);
alter table ap_customer_directory_private.hidden enable row level security;
revoke all on ap_customer_directory_private.hidden from public,anon,authenticated,ap_guest;
create function ap_customer_directory_private.kind(p_user_id uuid)
returns text language sql stable set search_path='' as $$
 select case
   when exists(select 1 from auth.users u join public.profiles p on p.id=u.id
               where u.id=p_user_id and u.is_anonymous is not true and p.role='customer') then 'registered'
   when exists(select 1 from auth.users u where u.id=p_user_id and u.is_anonymous is true)
     or exists(select 1 from ap_guest_private.orders g where g.user_id=p_user_id) then 'guest'
   else 'other'
 end
$$;
revoke all on function ap_customer_directory_private.kind(uuid) from public,anon,authenticated,ap_guest;
create function public.ap_admin_customer_directory_flags()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.is_admin(),false) then
   raise exception 'Sin acceso.' using errcode='42501';
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,
     'kind',ap_customer_directory_private.kind(c.user_id),'hidden',h.customer_id is not null,
     'credit_active',exists(select 1 from public.credit_accounts a where a.customer_id=c.id
       and a.account_status='active' and a.approved_limit>0)) order by c.id)
   from public.customers c left join ap_customer_directory_private.hidden h on h.customer_id=c.id),'[]'::jsonb);
end $$;
create function public.ap_admin_customer_directory_set(p_customer_id uuid,p_hidden boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); user_id uuid; reason_text text;
begin
 if actor is null or not coalesce(public.is_admin(),false) then
   raise exception 'Sin acceso.' using errcode='42501';
 end if;
 if p_customer_id is null or p_hidden is null then
   raise exception 'Selecciona un cliente y una acción.' using errcode='22023';
 end if;
 if p_hidden then
   if p_reason is null or char_length(p_reason)>1000 then
     raise exception 'Escribe una observación de 3 a 300 caracteres.' using errcode='22023';
   end if;
   reason_text:=regexp_replace(p_reason,'^[[:space:]]+|[[:space:]]+$','','g');
   if char_length(reason_text) not between 3 and 300 or reason_text~'[[:cntrl:]<>]' then
     raise exception 'Escribe una observación en texto simple, de 3 a 300 caracteres.' using errcode='22023';
   end if;
 end if;
 select c.user_id into user_id from public.customers c where c.id=p_customer_id for no key update;
 if not found then raise exception 'Cliente no disponible.' using errcode='22023'; end if;
 if p_hidden then
   insert into ap_customer_directory_private.hidden(customer_id,reason,hidden_by)
      values(p_customer_id,reason_text,actor) on conflict(customer_id) do nothing;
 else
   delete from ap_customer_directory_private.hidden h where h.customer_id=p_customer_id;
 end if;
 return jsonb_build_object('id',p_customer_id,'kind',ap_customer_directory_private.kind(user_id),'hidden',p_hidden,
   'credit_active',exists(select 1 from public.credit_accounts a where a.customer_id=p_customer_id
     and a.account_status='active' and a.approved_limit>0));
end $$;
revoke all on function public.ap_admin_customer_directory_flags(),public.ap_admin_customer_directory_set(uuid,boolean,text)
 from public,anon,authenticated,ap_guest;
grant execute on function public.ap_admin_customer_directory_flags(),public.ap_admin_customer_directory_set(uuid,boolean,text)
 to authenticated;
commit;
