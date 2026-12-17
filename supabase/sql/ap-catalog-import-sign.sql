-- Optional and temporary: signer credentials are never embedded in functions
-- or exposed to clients. Apply after ap-catalog-drafts.sql, revoke immediately
-- after the private image upload completes.
begin;
create table if not exists ap_catalog_private.ingest_keys (
  digest bytea primary key check (octet_length(digest)=32),
  source_prefix text not null check(length(source_prefix) between 6 and 180),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  minute_start timestamptz not null default clock_timestamp(),
  minute_requests int not null default 0 check(minute_requests between 0 and 90),
  total_requests int not null default 0 check(total_requests between 0 and 1500),
  check(expires_at>created_at and expires_at<=created_at+interval '2 hours')
);
alter table ap_catalog_private.ingest_keys enable row level security;
revoke all on table ap_catalog_private.ingest_keys from public, anon, authenticated, service_role;

create or replace function public.ap_catalog_import_approved(p_digest text,p_paths text[])
returns jsonb language plpgsql volatile security definer set search_path to '' as $$
declare allowed_prefix text; instant timestamptz:=clock_timestamp();
begin
  if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then
    raise exception 'Firma no autorizada.' using errcode='42501';
  end if;
  if p_paths is null or cardinality(p_paths) not between 1 and 16
      or array_ndims(p_paths)<>1 or exists (
        select 1 from unnest(p_paths) p(path)
        where p.path is null or p.path !~
          '^draft-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-0[1-8]\.(jpg|jpeg|png|webp)$'
      ) or (select count(distinct path) from unnest(p_paths) p(path))<>cardinality(p_paths) then
    raise exception 'Lote de rutas inválido.' using errcode='22023';
  end if;
  update ap_catalog_private.ingest_keys
  set minute_start=case when minute_start+interval '1 minute'<=instant then instant else minute_start end,
      minute_requests=case when minute_start+interval '1 minute'<=instant then 1 else minute_requests+1 end,
      total_requests=total_requests+1
  where digest=decode(p_digest,'hex') and expires_at>instant and total_requests<1500
    and (minute_start+interval '1 minute'<=instant or minute_requests<90)
  returning source_prefix into allowed_prefix;
  if not found then raise exception 'Firma no autorizada, vencida o limitada.' using errcode='42501'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('path',p.path,'exists',o.name is not null)
      order by p.position),'[]'::jsonb)
    from unnest(p_paths) with ordinality p(path,position)
    left join storage.objects o on o.bucket_id='catalogo_borradores' and o.name=p.path
    where exists (
      select 1 from ap_catalog_private.drafts d where d.product_id is null
        and left(d.source_key,length(allowed_prefix))=allowed_prefix
        and d.photo_paths @> array[p.path]
    )
  );
end $$;
revoke all on function public.ap_catalog_import_approved(text,text[]) from public, anon, authenticated, service_role;
grant execute on function public.ap_catalog_import_approved(text,text[]) to service_role;
commit;
