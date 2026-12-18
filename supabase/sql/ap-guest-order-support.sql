-- In-app support for an order owned by the original guest session. No tracking
-- token, public read, sales mutation, attachment, or outbound notifications.
begin;
create schema ap_guest_support_private;
revoke all on schema ap_guest_support_private from public,anon,authenticated,ap_guest;

create table ap_guest_support_private.cases (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references ap_guest_private.orders(sale_id) on delete restrict,
  issue text not null check(issue in ('delivery','payment','product','other')),
  note text not null check(char_length(note) between 10 and 500),
  status text not null default 'open' check(status in ('open','resolved')),
  reply text check(reply is null or char_length(reply) between 3 and 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check((status='open' and reply is null and resolved_at is null)
     or (status='resolved' and reply is not null and resolved_at is not null))
);
create unique index ap_guest_support_open_case_unique on ap_guest_support_private.cases(sale_id) where status='open';
create index ap_guest_support_history on ap_guest_support_private.cases(sale_id,created_at desc,id desc);
create index ap_guest_support_open_recent on ap_guest_support_private.cases(created_at desc,id desc) where status='open';
alter table ap_guest_support_private.cases enable row level security;
revoke all on ap_guest_support_private.cases from public,anon,authenticated,ap_guest;

create function ap_guest_support_private.view_case(c ap_guest_support_private.cases)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',c.id,'sale_id',c.sale_id,'issue',c.issue,'note',c.note,'status',c.status,
    'reply',c.reply,'created_at',c.created_at,'resolved_at',c.resolved_at)
$$;
create function ap_guest_support_private.clean(p_text text,p_min int)
returns text language plpgsql immutable set search_path='' as $$
declare clean_text text;
begin
  -- Also bound raw input before processing whitespace. Newlines/tabs are allowed.
  if p_text is null or length(p_text)>1000 then
    raise exception 'Revisa el tamaño de tu mensaje.' using errcode='22023';
  end if;
  clean_text:=regexp_replace(replace(p_text,E'\r',E'\n'),'^[[:space:]]+|[[:space:]]+$','','g');
  if length(clean_text) not between p_min and 500
     or clean_text ~ '[<>]'
     or regexp_replace(clean_text,E'[\n\t]','','g') ~ '[[:cntrl:]]' then
    raise exception 'Escribe un mensaje en texto simple, sin archivos, de hasta 500 caracteres.' using errcode='22023';
  end if;
  return clean_text;
end $$;

create function public.ap_guest_support_report(p_sale_id uuid,p_issue text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=ap_guest_private.actor(); c ap_guest_support_private.cases%rowtype; msg text;
begin
  if p_issue is null or p_issue not in ('delivery','payment','product','other') then
    raise exception 'Selecciona un motivo válido.' using errcode='22023';
  end if;
  msg:=ap_guest_support_private.clean(p_note,10);
  -- Locks only the signed-in guest's operational order mapping, not sales.
  perform 1 from ap_guest_private.orders g
    where g.sale_id=p_sale_id and g.user_id=actor for update;
  if not found then raise exception 'Pedido no disponible.' using errcode='42501'; end if;
  select * into c from ap_guest_support_private.cases s where s.sale_id=p_sale_id and s.status='open';
  if found then return ap_guest_support_private.view_case(c); end if;
  select * into c from ap_guest_support_private.cases s where s.sale_id=p_sale_id
    order by s.created_at desc,s.id desc limit 1;
  -- Retry of the exact last request after a quick resolution still returns
  -- that case. A follow-up needs a different reason or actual additional text.
  if found and c.issue=p_issue and c.note=msg then return ap_guest_support_private.view_case(c); end if;
  insert into ap_guest_support_private.cases(sale_id,issue,note)
    values(p_sale_id,p_issue,msg) returning * into c;
  return ap_guest_support_private.view_case(c);
end $$;

create function public.ap_guest_support_case(p_sale_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=ap_guest_private.actor(); c ap_guest_support_private.cases%rowtype;
begin
  if not exists(select 1 from ap_guest_private.orders g where g.sale_id=p_sale_id and g.user_id=actor) then
    raise exception 'Pedido no disponible.' using errcode='42501';
  end if;
  select * into c from ap_guest_support_private.cases s where s.sale_id=p_sale_id
    order by (s.status='open') desc,s.created_at desc,s.id desc limit 1;
  if not found then return null; end if;
  return ap_guest_support_private.view_case(c);
end $$;

create function public.ap_admin_guest_support_list(p_open_only boolean default true,p_limit int default 25)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  if p_limit is null or p_limit not between 1 and 100 or p_open_only is null then
    raise exception 'Consulta entre 1 y 100 casos.' using errcode='22023';
  end if;
  return coalesce((select jsonb_agg(ap_guest_support_private.view_case(q.case_row)
      order by case when p_open_only then q.created_at end asc,
               case when p_open_only then q.id end asc,
               q.created_at desc,q.id desc)
     from (select s as case_row,s.created_at,s.id from ap_guest_support_private.cases s
           where not p_open_only or s.status='open'
           order by case when p_open_only then s.created_at end asc,
                    case when p_open_only then s.id end asc,
                    s.created_at desc,s.id desc limit p_limit) q),'[]'::jsonb);
end $$;

create function public.ap_admin_guest_support_resolve(p_case_id uuid,p_reply text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c ap_guest_support_private.cases%rowtype; msg text;
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then
    raise exception 'Sin acceso.' using errcode='42501';
  end if;
  msg:=ap_guest_support_private.clean(p_reply,3);
  select * into c from ap_guest_support_private.cases s where s.id=p_case_id for update;
  if not found then raise exception 'Caso no disponible.' using errcode='22023'; end if;
  if c.status='resolved' then
    if c.reply=msg then return ap_guest_support_private.view_case(c); end if;
    raise exception 'Este caso ya fue resuelto.' using errcode='22023';
  end if;
  update ap_guest_support_private.cases s set status='resolved',reply=msg,resolved_at=now()
    where s.id=p_case_id returning * into c;
  return ap_guest_support_private.view_case(c);
end $$;

revoke all on all functions in schema ap_guest_support_private from public,anon,authenticated,ap_guest;
revoke all on function public.ap_guest_support_report(uuid,text,text),public.ap_guest_support_case(uuid),
  public.ap_admin_guest_support_list(boolean,int),public.ap_admin_guest_support_resolve(uuid,text)
  from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_support_report(uuid,text,text),public.ap_guest_support_case(uuid) to ap_guest;
grant execute on function public.ap_admin_guest_support_list(boolean,int),public.ap_admin_guest_support_resolve(uuid,text) to authenticated;
commit;
