import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require = createRequire(resolve(process.env.AP_TEST_DEPS || '.', 'package.json'));
const {PGlite}=require('@electric-sql/pglite');
const db=new PGlite();
await db.exec(`
create role anon;
create role authenticated;
create schema ap_push_private;
create function public.is_admin() returns boolean language sql as $$ select current_setting('ap.fixture_admin',true)='on' $$;
create table public.products(id uuid primary key,image_url text);
create table public.sale_items(id integer primary key,product_id uuid references products(id),product_name text,quantity integer);
insert into products values ('00000000-0000-4000-8000-000000000001','original.png'),('00000000-0000-4000-8000-000000000002',null);
insert into sale_items values (1,'00000000-0000-4000-8000-000000000001','Producto anterior',1);
`);
await db.exec(await readFile(new URL('../supabase/sql/ap-orders-product-snapshot.sql',import.meta.url),'utf8'));
await db.exec(`
insert into sale_items(id,product_id,product_name,quantity,product_image_snapshot) values (2,'00000000-0000-4000-8000-000000000001','Audífonos',2,'ignored.png'),(3,'00000000-0000-4000-8000-000000000002','Producto sin foto',1,null);
update products set image_url='foto-nueva.png';
`);
const r=(await db.query('select id,product_name,quantity,product_image_snapshot,product_snapshot_captured from sale_items order by id')).rows;
assert.deepEqual(r,[
  {id:1,product_name:'Producto anterior',quantity:1,product_image_snapshot:null,product_snapshot_captured:false},
  {id:2,product_name:'Audífonos',quantity:2,product_image_snapshot:'original.png',product_snapshot_captured:true},
  {id:3,product_name:'Producto sin foto',quantity:1,product_image_snapshot:null,product_snapshot_captured:true}
]);
const args=[['00000000-0000-4000-8000-000000000001']];
await db.exec('set role anon');
await assert.rejects(db.query('select * from public.admin_pedido_fotos($1::uuid[])',args),/permission denied/);
await db.exec("reset role; set role authenticated; set ap.fixture_admin='off'");
await assert.rejects(db.query('select * from public.admin_pedido_fotos($1::uuid[])',args),/Solo administradores/);
await db.exec("set ap.fixture_admin='on'");
await assert.rejects(db.query('select image_url from public.products'),/permission denied/);
assert.deepEqual((await db.query('select * from public.admin_pedido_fotos($1::uuid[])',args)).rows,
  [{product_id:args[0][0],image_url:'foto-nueva.png'}]);
await assert.rejects(db.query('select * from public.admin_pedido_fotos($1::uuid[])',[Array(101).fill(args[0][0])]),/máximo 100/);
await db.exec('reset role');
console.log('OK: solo admin puede consultar fotos históricas; solo dos campos, con límite.');
console.log('OK: pedidos anteriores sin reescritura, foto capturada para pedidos nuevos y cambio posterior de catálogo no afecta la foto guardada.');
await db.close();
