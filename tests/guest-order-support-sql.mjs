import {PGlite} from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const db=new PGlite();
const [admin, registered, guest1, guest2, order1, order2, order3, unknown]=Array.from({length:8},(_,i)=>'00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'));
try {
await db.exec(`
 create role anon;create role authenticated;create role ap_guest;
 create schema auth;
 create table auth.users(id uuid primary key,is_anonymous boolean);
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('fixture.user',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select nullif(current_setting('fixture.claims',true),'')::jsonb$$;
 create function public.is_admin() returns boolean language sql as $$select auth.uid()='${admin}'$$;
 create schema ap_guest_private;
 create table ap_guest_private.orders(sale_id uuid unique,user_id uuid);
 create function ap_guest_private.actor() returns uuid language plpgsql stable set search_path='' as $$
 declare actor uuid:=auth.uid(); claims jsonb:=auth.jwt();
 begin
  if actor is null or claims->'is_anonymous' is distinct from 'true'::jsonb
    or claims->>'role' is distinct from 'ap_guest'
    or not exists(select 1 from auth.users u where u.id=actor and u.is_anonymous is true) then
    raise exception 'No se pudo iniciar una compra como invitado.' using errcode='42501';
  end if;
  return actor;
 end $$;
 insert into auth.users values('${admin}',false),('${registered}',false),('${guest1}',true),('${guest2}',true);
 insert into ap_guest_private.orders values('${order1}','${guest1}'),('${order2}','${guest2}'),('${order3}','${guest1}');
 create table public.sales(id uuid,status text,proof text);
 insert into public.sales values('${order1}','shipped','fixture-protected'),('${order2}','pending','fixture-private'),('${order3}','delivered','fixture-protected');
`);
const get=async(sql,args=[]) => (await db.query(sql,args)).rows[0].res;
const as=async(role,user='',claims={role,is_anonymous:role==='ap_guest'})=>{
 await db.exec('reset role');
 await db.query("select set_config('fixture.user',$1,false),set_config('fixture.claims',$2,false)",[user,JSON.stringify(claims)]);
 await db.exec('set role '+role);
};
const base=(await db.query('select * from sales order by id')).rows;
await db.exec(await readFile(new URL('../supabase/sql/ap-guest-order-support.sql',import.meta.url),'utf8'));
const report=(order,issue='delivery',note='Consulta de entrega de prueba')=>get('select public.ap_guest_support_report($1,$2,$3) res',[order,issue,note]);
const status=order=>get('select public.ap_guest_support_case($1) res',[order]);
const list=(only=true,limit=25)=>get('select public.ap_admin_guest_support_list($1,$2) res',[only,limit]);
const resolve=(id,reply='Respuesta de prueba')=>get('select public.ap_admin_guest_support_resolve($1,$2) res',[id,reply]);
await as('anon',guest1); await assert.rejects(report(order1),/permission denied/); await assert.rejects(status(order1),/permission denied/);
await as('authenticated',registered); await assert.rejects(report(order1),/permission denied/); await assert.rejects(list(),/Sin acceso/); await assert.rejects(resolve(unknown),/Sin acceso/);
await as('ap_guest',registered); await assert.rejects(status(order1),/No se pudo iniciar/);
await as('ap_guest',guest1,{role:'ap_guest',is_anonymous:false}); await assert.rejects(status(order1),/No se pudo iniciar/);
await as('ap_guest',guest1); assert.equal(await status(order1),null);
await assert.rejects(status(unknown),/Pedido no disponible/); await assert.rejects(status(order2),/Pedido no disponible/);
await assert.rejects(report(order2),/Pedido no disponible/); await assert.rejects(list(),/permission denied/);
await assert.rejects(report(order1,'not-allowed'),/motivo/);
for (const note of ['x'.repeat(501),'short','  \t\r\n ','<b>fixture note</b>','fixture \u0001 invalid']) await assert.rejects(report(order1,'delivery',note),/mensaje/);
const c=await report(order1,'delivery','  Consulta de entrega de prueba  ');assert.equal(c.status,'open');assert.equal(c.note,'Consulta de entrega de prueba');
assert.equal((await report(order1,'other','Un segundo intento')).id,c.id);
assert.deepEqual(Object.keys(c).sort(),['id','sale_id','issue','note','status','reply','created_at','resolved_at'].sort());
await as('ap_guest',guest2);const w=await report(order2,'payment','Pregunta por el pago de prueba');
await assert.rejects(status(order1),/Pedido no disponible/);await assert.rejects(resolve(c.id),/permission denied/);
await db.exec('reset role');await db.query("update ap_guest_support_private.cases set created_at=now()-interval '2 days' where id=$1",[c.id]);
await as('authenticated',admin);assert.equal((await list(true,1))[0].id,c.id);assert.equal((await list(false,1))[0].id,w.id);
await assert.rejects(list(true,101),/100 casos/);
await assert.rejects(resolve(c.id,'  '),/mensaje/);
const closed=await resolve(c.id,'   Respuesta del equipo   ');assert.equal(closed.reply,'Respuesta del equipo');assert.equal(closed.status,'resolved');assert(closed.resolved_at);
assert.equal((await resolve(c.id,'Respuesta del equipo')).resolved_at,closed.resolved_at);
await assert.rejects(resolve(c.id,'No debe cambiar'),/ya fue resuelto/);assert.equal((await list()).length,1);
await assert.rejects(db.query('select * from ap_guest_support_private.cases'),/permission denied/);
await as('ap_guest',guest1);assert.equal((await status(order1)).reply,'Respuesta del equipo');assert.equal((await report(order1)).id,c.id);
const followup=await report(order1,'delivery','Agrego un detalle de prueba');assert.notEqual(followup.id,c.id);assert.equal((await status(order1)).id,followup.id);
await db.exec('reset role');assert.deepEqual((await db.query('select * from sales order by id')).rows,base);
assert.equal(await get("select count(*)::int res from ap_guest_support_private.cases where status='open'"),2);
console.log('PASS: guest ownership, least fields, role separation, open oldest-first, note/reply validation, dedupe and resolving, follow-up, and untouched sales.');
} catch(e){console.error(e.stack,e.code,e.where);process.exitCode=1;} finally{await db.close()}
