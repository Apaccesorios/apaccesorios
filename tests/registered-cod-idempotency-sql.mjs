import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(resolve(process.env.AP_TEST_DEPS||'.','package.json'));
const {PGlite}=require('@electric-sql/pglite');
const db=new PGlite();
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
await db.exec(read('./fixtures/registered-cod-baseline.sql'));
// Use the actual repository's checkout functions against synthetic tables, not a live database.
function definition(file,name) {
 const src=read('../supabase/sql/'+file);
 const escaped=name.replaceAll('.','\\.');
 const start=src.search(new RegExp('create\\s+(?:or replace\\s+)?function\\s+'+escaped+'\\s*\\(','i'));
 assert.ok(start>=0,name);
 const text=src.slice(start),match=/\bas\s+(\$[a-zA-Z0-9_]*\$)/i.exec(text);
 assert.ok(match,name);const end=text.indexOf(match[1],match.index+match[0].length);
 assert.ok(end>0,name);return text.slice(0,end+match[1].length)+';';
}
for(const [file,name] of [
 ['ap-referrals-redemption.sql','ap_referrals.checkout_net_price'],
 ['ap-direct-credit-requests.sql','public.confirmar_pedido_cliente_v3'],
 ['ap-order-recipient.sql','public.confirmar_pedido_cliente_v4'],
 ['ap-order-delivery-details.sql','ap_shipping_private.delivery_input_text'],
 ['ap-order-delivery-details.sql','public.confirmar_pedido_cliente_v5'],
 ['ap-referrals-redemption.sql','public.confirmar_pedido_cliente_v6']
])await db.exec(definition(file,name));
await db.exec(read('../supabase/sql/ap-registered-cod-idempotency.sql'));
const ids=Array.from({length:12},(_,i)=>'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'));
const [a,b,p1,p2,r1,r2,r3,r4,r5,r6,r7,r8]=ids;
await db.query('insert into public.customers values($1,$1),($2,$2)',[a,b]);
await db.query("insert into public.products values($1,'Fixture A',100000,12,true),($2,'Fixture B',50000,8,true)",[p1,p2]);
await db.query('insert into ap_referrals.wallets values($1,2)',[a]);
const role=async(actor,who='authenticated',guest=false)=>{await db.exec('reset role');await db.query("select set_config('fixture.actor',$1,false),set_config('fixture.guest',$2,false)",[actor,String(guest)]);await db.exec('set role '+who);};
const admin=async()=>db.exec('reset role');
const cart=[{product_id:p1,quantity:1},{product_id:p2,quantity:2}],details={city:'Cartago',address:'Calle ficticia 1',barrio:'Prueba',phone:'3000000000'};
const call=async(req,items=cart,delivery=details,gross=200000,net=200000,discount=false)=>(await db.query('select public.ap_registered_cod_create($1,$2,$3,$4,true,$5,$6,$7,null) as id',[req,JSON.stringify(items),'anyone',JSON.stringify(delivery),gross,net,discount])).rows[0].id;
const status=async(req)=>(await db.query('select public.ap_registered_cod_status($1) id',[req])).rows[0].id;
const abandon=async(req)=>(await db.query('select public.ap_registered_cod_abandon($1) id',[req])).rows[0].id;
const counters=async()=>{await admin();return (await db.query('select (select count(*)::int from public.sales) sales,(select count(*)::int from public.sale_items) items,(select count(*)::int from ap_referrals.redemptions) coupons,(select stock from public.products where id=$1) s1,(select stock from public.products where id=$2) s2',[p1,p2])).rows[0]};
await role(a);const sale=await call(r1);assert.ok(sale);assert.equal(await call(r1,[...cart].reverse()),sale);
assert.equal(await call(r1,[{product_id:p2,quantity:'02'},{product_id:p1,quantity:'1'}],{...details,address:'  Calle   ficticia 1  '},'200000.00','200000.0'),sale);
assert.equal(await status(r1),sale);assert.equal(await abandon(r1),sale);await assert.rejects(call(r1,cart,{...details,address:'Otra dirección'}),/AP_COD_REQUEST_CONFLICT/);assert.deepEqual(await counters(),{sales:1,items:2,coupons:0,s1:11,s2:6});
await db.query('update public.products set sale_price=110000 where id=$1',[p1]);await role(a);assert.equal(await call(r1),sale);await assert.rejects(call(r2),/AP_COD_PRICE_CHANGED/);assert.equal(await status(r2),null);assert.deepEqual(await counters(),{sales:1,items:2,coupons:0,s1:11,s2:6});
await role(a);await assert.rejects(call(r2,cart,details,210000,200000),/AP_COD_PRICE_CHANGED/);const sale2=await call(r2,cart,details,210000,210000);assert.ok(sale2!==sale);await assert.rejects(call(r3,cart,details,210000,190000,true),/AP_COD_PRICE_CHANGED/);assert.equal(await status(r3),null);const sale3=await call(r3,cart,details,210000,189000,true);assert.equal(await call(r3,cart,details,210000,189000,true),sale3);assert.deepEqual(await counters(),{sales:3,items:6,coupons:1,s1:9,s2:2});
await role(a);assert.equal(await abandon(r4),null);assert.equal(await abandon(r4),null);await assert.rejects(call(r4,cart,details,210000,210000),/AP_COD_REQUEST_ABANDONED/);
await role(b);assert.equal(await status(r1),null);assert.equal(await abandon(r4),null);await assert.rejects(call(r5,cart,details,210000,189000,true),/No tienes un bono disponible/);await assert.rejects(call(r6,cart,{...details,city:'Bogotá'},210000,210000),/Fuera de Cartago/);
await role(a,'authenticated',true);await assert.rejects(call(r7,cart,details,210000,210000),/Debes iniciar sesión/);await role(a,'anon');await assert.rejects(call(r7,cart,details,210000,210000),/permission denied/);await role(a,'ap_guest');await assert.rejects(call(r7,cart,details,210000,210000),/permission denied/);await role(a);await assert.rejects(db.query('select * from ap_registered_cod_private.requests'),/permission denied/);await admin();
await db.exec("create function public.fixture_corrupt_total() returns trigger language plpgsql as $$begin new.total:=new.total+1;return new;end$$;create trigger fixture_corrupt before insert on public.sales for each row execute function public.fixture_corrupt_total()");
await role(a);await assert.rejects(call(r8,cart,details,210000,189000,true),/AP_COD_PRICE_CHANGED/);assert.equal(await status(r8),null);assert.deepEqual(await counters(),{sales:3,items:6,coupons:1,s1:9,s2:2});
console.log('PASS: COD retries, normalized intent, account isolation, price and coupon validation, abandonment and transactional rollback');
await db.close();

