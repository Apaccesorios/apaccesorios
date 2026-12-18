begin;
create table ap_guest_private.tracking_links (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  secret_hash bytea not null unique check (octet_length(secret_hash)=32),
  expires_at timestamptz not null,
  issued_at timestamptz not null default now()
);
alter table ap_guest_private.tracking_links enable row level security;
revoke all on table ap_guest_private.tracking_links from public,anon,authenticated,ap_guest;

-- Only the original guest session may issue, renew or revoke a link.
-- The server issues a cryptographically random key; only its hash is stored.
create function public.ap_guest_tracking_link(p_sale_id uuid,p_revoke boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=ap_guest_private.actor();
  deadline timestamptz:=now()+interval '30 days';
  secret text;
begin
  if not exists(
    select 1 from ap_guest_private.orders g
    join public.sales s on s.id=g.sale_id
    join public.customers c on c.id=s.customer_id and c.user_id=actor
    where g.user_id=actor and g.sale_id=p_sale_id
  ) then raise exception 'Pedido no disponible.' using errcode='42501'; end if;
  if p_revoke is true then
    delete from ap_guest_private.tracking_links l where l.sale_id=p_sale_id;
    return null;
  end if;
  secret:=encode(extensions.gen_random_bytes(32),'hex');
  insert into ap_guest_private.tracking_links as l(sale_id,secret_hash,expires_at)
  values(p_sale_id,extensions.digest(secret,'sha256'),deadline)
  on conflict(sale_id) do update set secret_hash=excluded.secret_hash,
    expires_at=excluded.expires_at,issued_at=now()
  where l.issued_at <= now()-interval '5 seconds';
  if not found then raise exception 'Espera unos segundos antes de generar otro enlace.' using errcode='P0003'; end if;
  return jsonb_build_object('secret',secret,'expires_at',deadline);
end;
$$;
revoke all on function public.ap_guest_tracking_link(uuid,boolean) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_tracking_link(uuid,boolean) to ap_guest;

-- Narrow read, deliberately not equivalent to Mis pedidos. A valid bearer
-- can only see the stage and short reference. No order ID, delivery address,
-- phone, products, banking, files, tracking photos or write capabilities.
create function public.ap_guest_tracking_status(p_secret text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare snapshot jsonb;
begin
  if p_secret is null or octet_length(p_secret)<>64 or p_secret !~ '^[a-f0-9]{64}$' then return null; end if;
  select jsonb_build_object(
    'reference',left(s.id::text,8),
    'status',case when s.status in ('pending','confirmed','preparing','shipped','delivered','cancelled') then s.status else 'pending' end,
    'expires_at',l.expires_at
  ) into snapshot
  from ap_guest_private.tracking_links l
  join ap_guest_private.orders g on g.sale_id=l.sale_id
  join public.sales s on s.id=l.sale_id
  where l.secret_hash=extensions.digest(p_secret,'sha256') and l.expires_at>now();
  return snapshot;
end;
$$;
revoke all on function public.ap_guest_tracking_status(text) from public,anon,authenticated,ap_guest;
grant execute on function public.ap_guest_tracking_status(text) to anon;
commit;
