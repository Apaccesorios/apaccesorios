import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
const {PGlite}=createRequire(resolve(process.env.AP_TEST_DEPS||'.','package.json'))('@electric-sql/pglite');
const db=new PGlite();
await db.exec(`create role anon; create role authenticated;
create table public.products(id uuid,name varchar(180),description text,category varchar(100),sale_price numeric(14,2),image_url text,active boolean,purchase_price numeric,stock integer);
insert into public.products (id,name,description,category,sale_price,active,purchase_price,stock) values
(gen_random_uuid(),'9 A.M. · Presentación rosada','Cítrico con ámbar','Perfumería',110000,true,50000,5),
(gen_random_uuid(),'9 P.M. · Elixir','Ámbar dulce estilo 9 AM','Perfumería',130000,true,50000,1),
(gen_random_uuid(),'9 P.M. · Night Out','Ámbar y madera','Perfumería',130000,true,50000,0),
(gen_random_uuid(),'9PM Rebel','Ámbar y vainilla','Perfumería',110000,true,50000,5),
(gen_random_uuid(),'19 AM','Aroma con ámbar','Perfumería',100000,true,50000,1),
(gen_random_uuid(),'Audífonos iPhone','Tecnología','Audio',80000,true,50000,2),
(gen_random_uuid(),'Campana portátil','Ideal para camping','Accesorios',40000,true,20000,2),
(gen_random_uuid(),'9 AM sin publicar','Prueba','Perfumería',120000,false,50000,1);`);
const forward=await readFile('supabase/sql/ap-public-catalogue-v93-search.sql','utf8');
const rollback=await readFile('supabase/sql/ap-public-catalogue-v93-search-rollback.sql','utf8');
const source=await readFile('supabase/sql/ap-public-catalogue-v2.sql','utf8');
// First install the former exact definition, then its existing public grants.
await db.exec(rollback);
await db.exec('revoke all on function public.ap_public_catalogue_v2(text,text,integer,text,boolean,integer) from public,anon,authenticated; grant execute on function public.ap_public_catalogue_v2(text,text,integer,text,boolean,integer) to anon,authenticated;');
let before=(await db.query("select proacl::text acl from pg_proc where oid='public.ap_public_catalogue_v2(text,text,integer,text,boolean,integer)'::regprocedure")).rows[0].acl;
await db.exec(forward);let after=(await db.query("select proacl::text acl from pg_proc where oid='public.ap_public_catalogue_v2(text,text,integer,text,boolean,integer)'::regprocedure")).rows[0].acl;assert.equal(before,after);
const cases=[['9 AM',['9 A.M. · Presentación rosada']],['9 A.M.',['9 A.M. · Presentación rosada']],['9-A.M.',['9 A.M. · Presentación rosada']],['9AM citrico perfumeria',['9 A.M. · Presentación rosada']],['9PM',['9 P.M. · Elixir','9 P.M. · Night Out','9PM Rebel']],['9 p. m. night',['9 P.M. · Night Out']],['audifonos iphone',['Audífonos iPhone']],['para camp',['Campana portátil']],['p.m.',['9 P.M. · Elixir','9 P.M. · Night Out','9PM Rebel']]];
const sorted=a=>[...a].sort();
for(const role of ['anon','authenticated']){
 await db.exec(`set role ${role}`);
 for(const [q,want] of cases){const res=(await db.query('select * from public.ap_public_catalogue_v2(p_query=>$1,p_limit=>250)',[q])).rows;assert.deepEqual(sorted(res.map(x=>x.name)),sorted(want),q);assert(res.every(row=>Object.keys(row).length===7&&!('stock'in row)&&!('purchase_price'in row)));}
 await assert.rejects(db.query('select stock,purchase_price from public.products'),/permission denied/);await db.exec('reset role');
}
const all=(await db.query('select name,description,category from public.products where active')).rows;
const app=await readFile('app.js','utf8');const helpers=app.slice(app.indexOf('function catalogText('),app.indexOf('function cargarCategoriasClientes('));
for(const [q,want] of cases){const names=runInNewContext(`${helpers}\nproducts.filter(catalogSearchMatcher(query)).map(x=>x.name)`,{products:all,query:q});assert.deepEqual(sorted(names),sorted(want),q);}
await db.exec(rollback);const reverted=(await db.query("select name from public.ap_public_catalogue_v2(p_query=>'9 AM',p_limit=>250)")).rows;assert(reverted.length>1);
await db.exec(forward);assert.equal((await db.query("select name from public.ap_public_catalogue_v2(p_query=>'9 AM')")).rows.length,1);
await db.close();console.log('PASS: correctAM/PM search guest + customer, accents, category/description, hidden products, ACL unchanged, rollback and redeploy.');
