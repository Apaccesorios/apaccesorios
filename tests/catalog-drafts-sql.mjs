import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const {PGlite}=createRequire(import.meta.url)('@electric-sql/pglite');
const db=new PGlite();
const uuid=n=>'55000000-0000-4000-8000-'+String(n).padStart(12,'0');
const priceKey='abbc'.repeat(16);
const first=uuid(1), second=uuid(2), third=uuid(3), unrelated=uuid(4);
const p=(id,n=1,ext='jpg')=>'draft-'+id+'-0'+n+'.'+ext;
const m=(size,tag='test-verified-byte-hash')=>({mimetype:'image/jpeg', size, eTag:tag});
const migration=(file)=>fs.readFileSync(new URL('../supabase/sql/'+file,import.meta.url),'utf8');
await db.exec(`
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text references storage.buckets(id),name text,metadata jsonb,primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated,anon;
grant select,insert,update,delete on storage.objects to authenticated,anon;
create policy broad_read on storage.objects for select to public using (true);
create policy broad_insert on storage.objects for insert to public with check (true);
create policy broad_update on storage.objects for update to public using (true) with check (true);
create policy broad_delete on storage.objects for delete to public using (true);
insert into storage.buckets(id,name,public) values('productos','productos',true);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create table public.profiles(id uuid primary key,role text);
insert into profiles values('${uuid(91)}','admin'),('${uuid(92)}','customer');
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin')
$$;
create table public.products(id uuid primary key default gen_random_uuid(),name text not null,category text,description text,
  purchase_price numeric(12,2) not null,sale_price numeric(12,2) not null,stock integer not null check(stock>=0),
  image_url text,active boolean not null default true);
create function public.admin_crear_producto(p_name text,p_category text,p_description text,p_purchase_price numeric,p_sale_price numeric,p_stock integer,p_image_url text)
returns uuid language sql security definer set search_path='' as $$
insert into public.products(name,category,description,purchase_price,sale_price,stock,image_url,active)
values(p_name,p_category,p_description,p_purchase_price,p_sale_price,p_stock,p_image_url,true) returning id $$;
create function public.admin_editar_producto(p_id uuid,p_name text,p_category text,p_description text,p_purchase_price numeric,p_sale_price numeric,p_stock integer,p_image_url text)
returns boolean language sql as $$select false$$;
insert into public.products values('${uuid(81)}','Producto ya publicado','Accesorios',null,20,30,4,null,true);
`);
await db.exec(migration('ap-product-gallery.sql'));
await db.exec(migration('ap-catalog-drafts.sql'));
await db.exec(migration('ap-catalog-import-sign.sql'));
const select=async(sql,params=[]) =>Object.values((await db.query('select '+sql,params)).rows[0])[0];
const record=(id,n,data={})=>({id,source_key:'cartago:240:'+n,name:'Referencia #'+n,reference:'C-'+n,category:'Accesorios',...data});
const stage=(rows)=>select('ap_catalog_private.stage_import($1::jsonb)',[JSON.stringify(rows)]);
const stored=async(bucket,path,metadata)=>db.query('insert into storage.objects(bucket_id,name,metadata) values($1,$2,$3)',[bucket,path,metadata]);
const reset=async()=>db.exec("reset role; set test.uid=''");
const setUser=async(id)=>db.exec("reset role; set test.uid='"+id+"';set role authenticated");
const publish=(id,images,sale=60000,stock=1,cost=null)=>select(
  'ap_catalog_draft_publish($1,$2,$3,$4,$5,$6,$7)',[id,sale,stock,'Accesorios','Producto de prueba',images,cost]);

assert.deepEqual(await stage([
 record(first,1,{cost:32000,source_retail:39000,images:[p(first),p(first,2)]}),
 record(second,2,{cost:null,source_retail:null,images:[p(second)]}),
 record(third,3,{cost:30000,images:[]}),
 {...record(unrelated,4,{cost:1,images:[p(unrelated)]}),source_key:'otra-campana:4'},
]),{staged:4,skipped_published:0});
assert.equal(await select('count(*)::int from public.products'),1);
assert.equal(await select("(not public) and file_size_limit=5242880 from storage.buckets where id='catalogo_borradores'"),true);
await assert.rejects(stage([record(uuid(5),5,{images:[p(first)]})]),{code:'22023'});
await assert.rejects(stage([record(uuid(5),1,{cost:2500})]),{code:'22023'});
await stored('catalogo_borradores',p(first),m(6130));
await stored('catalogo_borradores',p(second),m(1710));
await stored('productos',p(second),m(1710));

await setUser(uuid(92));
await assert.rejects(select('ap_catalog_draft_list()'),{code:'42501'});
await assert.rejects(select('ap_catalog_draft_get($1)',[first]),{code:'42501'});
await assert.rejects(publish(first,[p(first),p(first,2)]),{code:'42501'});
await assert.rejects(stage([record(uuid(5),5)]),{code:'42501'});
await assert.rejects(select('ap_catalog_import_approved($1,$2)',[priceKey,[p(first)]]),{code:'42501'});
assert.equal(await select("count(*)::int from storage.objects where bucket_id='catalogo_borradores'"),0);
await assert.rejects(stored('catalogo_borradores',p(third),m(80)),{code:'42501'});
await db.exec("reset role;set role anon");
await assert.rejects(select('ap_catalog_draft_list()'),{code:'42501'});
assert.equal(await select("count(*)::int from storage.objects where bucket_id='catalogo_borradores'"),0);

await setUser(uuid(91));
const search=await select('ap_catalog_draft_list($1,$2,$3)',['C-1',0,2]);
assert.equal(search.total,1);
assert.equal(search.items[0].photo_count,1);
assert.equal(search.items[0].needs_photo,true);
assert.equal(search.items[0].cost,32000);
assert.equal((await select('ap_catalog_draft_list($1,$2,$3)',[null,1,2])).items.length,2);
assert.equal((await select('ap_catalog_draft_get($1)',[first])).missing_photo_count,1);
assert.equal((await select('ap_catalog_draft_get($1)',[second])).cost,null);
assert.equal(await select("count(*)::int from storage.objects where bucket_id='catalogo_borradores'"),2);
await assert.rejects(publish(first,[p(first)]),{code:'22023'});
await assert.rejects(publish(second,[p(second)]),{code:'22023'});
await assert.rejects(publish(third,[]),{code:'22023'});
await assert.rejects(stored('catalogo_borradores',p(third),m(80)),{code:'42501'});

await reset();
await stored('catalogo_borradores',p(first,2),m(1447));
await stored('productos',p(first),m(6130));
await stored('productos',p(first,2),m(1447,'different-original'));
await setUser(uuid(91));
await assert.rejects(publish(first,[p(first),p(first,2)]),{code:'22023'});
await assert.rejects(publish(first,[p(first,2),p(first)]),{code:'22023'});
await reset();
await db.query("update storage.objects set metadata=$1 where bucket_id='productos' and name=$2",[m(1447),p(first,2)]);

await setUser(uuid(91));
await assert.rejects(publish(first,[p(first),p(first,2)],0),{code:'22023'});
await assert.rejects(publish(first,[p(first),p(first,2)],65000,0),{code:'22023'});
await assert.rejects(publish(first,[p(first),p(first,2)],65000,1,8888),{code:'22023'});
const product=await publish(first,[p(first),p(first,2)],65000,3);
assert.equal(await publish(first,[p(first),p(first,2)],66000,5),product);
const published=await select('ap_catalog_draft_get($1)',[first]);
assert.equal(published.status,'published');
assert.equal(published.product_id,product);
assert.equal((await select('ap_catalog_draft_list()')).total,3);
assert.equal((await select('ap_product_gallery($1)',[product])).length,2);
const productTwo=await publish(second,[p(second)],77000,1,41000);
assert.equal((await select('ap_catalog_draft_get($1)',[second])).cost,41000);
await reset();
assert.deepEqual(await db.query('select purchase_price::int as cost,sale_price::int as price,stock,active from products where id=$1',[product]).then(x=>x.rows),
 [{cost:32000,price:65000,stock:3,active:true}]);
assert.equal(await select('purchase_price::int from public.products where id=$1',[productTwo]),41000);
assert.equal(await select('sale_price::int from public.products where id=$1',[uuid(81)]),30);
assert.deepEqual(await stage([record(first,1,{name:'No sobrescribir',cost:5})]),{staged:0,skipped_published:1});
assert.equal(await select('count(*)::int from public.products'),3);

await stage([record(third,3,{cost:30000,images:[p(third)]})]);
await db.query("insert into ap_catalog_private.ingest_keys(digest,source_prefix,expires_at) values(decode($1,'hex'),$2,clock_timestamp()+interval '15 minutes')",[priceKey,'cartago:240:']);
await db.exec('set role service_role');
assert.deepEqual(await select('ap_catalog_import_approved($1,$2)',[priceKey,[p(third),p(unrelated),p(first),p(uuid(55))]]),
 [{path:p(third),exists:false}]);
await assert.rejects(select('ap_catalog_import_approved($1,$2)',['a'.repeat(64),[p(third)]]),{code:'42501'});
await assert.rejects(select('ap_catalog_import_approved($1,$2)',[priceKey,[p(third),p(third)]]),{code:'22023'});
await assert.rejects(select('ap_catalog_import_approved($1,$2)',[priceKey,['../guias_envio/privada.jpg']]),{code:'22023'});
await reset();
await stored('catalogo_borradores',p(third),m(5554));
await db.exec('set role service_role');
assert.deepEqual(await select('ap_catalog_import_approved($1,$2)',[priceKey,[p(third)]]),[{path:p(third),exists:true}]);
await reset();
await db.exec('update ap_catalog_private.ingest_keys set minute_requests=90,minute_start=clock_timestamp()');
await db.exec('set role service_role');
await assert.rejects(select('ap_catalog_import_approved($1,$2)',[priceKey,[p(third)]]),{code:'42501'});
await reset();
await db.exec('delete from ap_catalog_private.ingest_keys');
await db.exec('set role service_role');
await assert.rejects(select('ap_catalog_import_approved($1,$2)',[priceKey,[p(third)]]),{code:'42501'});
await db.close();
console.log('OK: private drafts, admin-only listing, nullable cost, exact galleries, idempotent publish/import, strict upload allowlist, rate limit and revocation.');
