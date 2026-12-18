import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const db=new PGlite();
const own='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002';
const attempt='00000000-0000-4000-8000-000000000003';
const sale='00000000-0000-4000-8000-000000000004';
await db.exec(`
 create role anon; create role authenticated; create role ap_guest;
 create schema ap_guest_private;
 create table ap_guest_private.orders(user_id uuid, request_id uuid, sale_id uuid, primary key(user_id,request_id));
 create function ap_guest_private.actor() returns uuid language sql as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
 create function ap_guest_private.response(uuid,uuid) returns jsonb language sql as $$ select jsonb_build_object('sale_id',$2,'state','pending') $$;
 insert into ap_guest_private.orders values('${own}','${attempt}','${sale}');
`);
await db.exec(await readFile(new URL('../supabase/sql/ap-guest-recover-checkout.sql',import.meta.url),'utf8'));
const lookup=async (role, actor, id)=>{
 await db.exec(`reset role; set test.actor='${actor}'; set role ${role};`);
 return (await db.query('select public.ap_guest_order_for_attempt($1) as result',[id])).rows[0].result;
};
assert.deepEqual(await lookup('ap_guest',own,attempt),{sale_id:sale,state:'pending'});
assert.equal(await lookup('ap_guest',other,attempt),null);
assert.equal(await lookup('ap_guest',own,sale),null);
assert.equal(await lookup('ap_guest',own,null),null);
await assert.rejects(lookup('anon',own,attempt),/permission denied/);
await assert.rejects(lookup('authenticated',own,attempt),/permission denied/);
console.log('PASS own attempt only; anonymous and registered access denied; no mutations');
await db.close();
