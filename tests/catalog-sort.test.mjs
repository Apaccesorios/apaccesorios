import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const {PGlite}=createRequire(resolve(process.env.AP_TEST_DEPS||'.','package.json'))('@electric-sql/pglite');
const db=new PGlite();
await db.exec(`
create role anon; create role authenticated;
create table public.products(id uuid,name varchar(180),description text,category varchar(100),sale_price numeric(14,2),image_url text,active boolean,purchase_price numeric,stock integer);
insert into public.products
select gen_random_uuid(),'Producto '||lpad(i::text,2,'0'),'Protección especial',case when i%2=0 then 'Gafas' else 'Audio' end,2000+i,null,true,1000,case when i%3=0 then 0 else 2 end from generate_series(1,65) i;
insert into public.products values(gen_random_uuid(),'Oculto','', 'Gafas',8000,null,false,1000,3);
`);
await db.exec(await readFile('supabase/sql/ap-public-catalogue-v2.sql','utf8'));
for(const role of ['anon','authenticated']){
 await db.exec('set role '+role);
 const rows=async (s)=> (await db.query(s)).rows;
 const a=await rows("select * from public.ap_public_catalogue_v2(p_sort=>'name_asc')");
 const z=await rows("select * from public.ap_public_catalogue_v2(p_sort=>'name_desc')");
 assert.equal(a[0].name,'Producto 01');assert.equal(z[0].name,'Producto 65');
 assert(a.some(r=>!r.available));assert.equal(a.length,30);
 const all=await rows("select * from public.ap_public_catalogue_v2(p_sort=>'price_desc',p_limit=>250)");
 const next=await rows("select * from public.ap_public_catalogue_v2(p_sort=>'price_desc',p_offset=>30)");
 assert.deepEqual(next,all.slice(30,60));
 assert.deepEqual(Object.keys(a[0]).sort(),['id','name','description','category','sale_price','image_url','available'].sort());
 assert.equal((await rows("select * from public.ap_public_catalogue_v2(p_sort=>'price_asc')"))[0].sale_price,'2001.00');
 const combined=await rows("select * from public.ap_public_catalogue_v2(p_query=>'proteccion gafas',p_category=>'Gafas',p_sort=>'price_desc',p_available_only=>true)");
 assert(combined.length>10);assert(combined.every(r=>r.available&&r.category==='Gafas'));assert.equal(combined[0].name,'Producto 64');assert(!all.some(r=>r.name==='Oculto'));
 await assert.rejects(rows('select stock,purchase_price from public.products'),/permission denied/);
 await db.exec('reset role');
 console.log('PASS '+role+' name asc/desc, price asc/desc, active only, query+category+availability, global order before paging, no internal access');
}
await db.close();
