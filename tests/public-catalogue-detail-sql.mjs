import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const {PGlite}=createRequire(resolve(process.env.AP_TEST_DEPS||'.','package.json'))('@electric-sql/pglite');
const db=new PGlite();
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const two=async (s,a=[]) => (await db.query(s,a)).rows;
const allowed=['id','name','description','category','sale_price','image_url','available'].sort();
await db.exec(`
create role anon; create role authenticated; create role unrelated;
create table public.products(id uuid primary key,name varchar(180),description text,category varchar(100),sale_price numeric(14,2),image_url text,active boolean,purchase_price numeric,stock integer,private_note text);
alter table public.products enable row level security;
create schema ap_product_gallery_private;
create function ap_product_gallery_private.gallery(uuid,text) returns text[] language sql as $$select array[]::text[]$$;
`);
const url='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/demo.jpg';
for(const [n,active,price,stock,image] of [
  [1,true,110000,5,url],
  [2,true,120000,0,url+'?private=yes'],
  [3,true,130000,null,'https://example.com/demo.jpg'],
  [4,false,140000,10,url],
  [5,true,0,3,url],
  [6,true,null,3,url],
  [7,true,-1,3,url],
  [8,true,1000,-2,url],
  [9,null,1000,2,url]
])await db.query('insert into public.products values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[id(n),'Prueba '+n,'Descripción','Perfumes',price,image,active,777,stock,'never expose']);
const read=async p=>readFile(new URL(p,import.meta.url),'utf8');
await db.exec(await read('../supabase/sql/ap-public-catalogue.sql'));
await db.exec(await read('../supabase/sql/ap-public-catalogue-v2.sql'));
const original1=(await two("select pg_get_functiondef('public.ap_public_catalogue(text,text,integer,uuid[])'::regprocedure) d"))[0].d;
const original2=(await two("select pg_get_functiondef('public.ap_public_catalogue_v2(text,text,integer,text,boolean,integer)'::regprocedure) d"))[0].d;
await db.exec(await read('../supabase/sql/ap-public-catalogue-detail.sql'));
const select=async n=>two('select * from public.ap_public_catalogue_detail($1)',[n===null?null:id(n)]);
for(const role of ['anon','authenticated']){
 await db.exec('set role '+role);
 const one=(await select(1))[0];assert.deepEqual(Object.keys(one).sort(),allowed);
 assert.equal(one.available,true);assert.equal(one.image_url,url);
 for(const n of [2,3,8])assert.equal((await select(n))[0].available,false);
 assert.equal((await select(2))[0].image_url,null);assert.equal((await select(3))[0].image_url,null);
 for(const n of [4,5,6,7,9,100,null])assert.equal((await select(n)).length,0);
 await assert.rejects(two('select stock,purchase_price,private_note from public.products'),/permission denied/);
 const old=(await two('select * from public.ap_public_catalogue(p_ids=>array[$1]::uuid[])',[id(1)]))[0];assert(!('available' in old));assert.equal(old.name,one.name);
 assert.equal((await two("select available from public.ap_public_catalogue_v2(p_query=>'Prueba 1')"))[0].available,true);
 await db.exec('reset role');
}
await db.exec('set role unrelated');await assert.rejects(select(1),/permission denied/);await db.exec('reset role');
await db.query('update products set stock=0 where id=$1',[id(1)]);await db.exec('set role anon');assert.equal((await select(1))[0].available,false);await db.exec('reset role');
await db.exec(await read('../supabase/sql/ap-public-catalogue-detail-rollback.sql'));
assert.equal((await two("select to_regprocedure('public.ap_public_catalogue_detail(uuid)') is null ok"))[0].ok,true);
assert.equal((await two("select pg_get_functiondef('public.ap_public_catalogue(text,text,integer,uuid[])'::regprocedure) d"))[0].d,original1);
assert.equal((await two("select pg_get_functiondef('public.ap_public_catalogue_v2(text,text,integer,text,boolean,integer)'::regprocedure) d"))[0].d,original2);
await db.close();
console.log('PASS exact available bool for anon/auth, RLS privacy, active/positive only, invalid image hidden, fresh inventory changes, previous RPCs unchanged, rollback');
