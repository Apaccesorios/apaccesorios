import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(resolve(process.env.AP_TEST_DEPS||'.','package.json'));
const {PGlite}=require('@electric-sql/pglite');
const db=new PGlite();const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const u1=id(1),u2=id(2),admin=id(3),c1=id(11),c2=id(12),s1=id(21),s2=id(22),ca=id(31),proof=id(41),payment=id(51),d1=id(61),d2=id(62),d3=id(63),da=id(64);
const q=(x,...args)=>db.query(x,args);const count=async(x,...args)=>Number((await q(x,...args)).rows[0].n);
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
function definition(file,name) {
 const src=read('../supabase/sql/'+file);
 const escaped=name.replaceAll('.','\\.');
 const start=src.search(new RegExp('create\\s+(?:or replace\\s+)?function\\s+'+escaped+'\\s*\\(','i'));
 assert.ok(start>=0,name);
 const part=src.slice(start),match=/\bas\s+(\$[a-zA-Z0-9_]*\$)/i.exec(part);
 assert.ok(match,name);const end=part.indexOf(match[1],match.index+match[0].length);
 assert.ok(end>0,name);return part.slice(0,end+match[1].length)+';';
}
await db.exec(read('./fixtures/push-customer-updates-baseline.sql'));
for(const [file,name] of [
 ['ap-push-order-dispatch.sql','ap_push_private.order_dispatch_job_allowed'],
 ['ap-credit-payments.sql','ap_push_private.credit_job_allowed'],
 ['ap-push-order-dispatch.sql','ap_push_private.emit'],
 ['ap-push-order-dispatch.sql','ap_push_private.events'],
 ['ap-credit-payments.sql','ap_push_private.emit_credit_payment'],
 ['ap-credit-payments.sql','ap_push_private.credit_receipt'],
 ['ap-push-order-dispatch.sql','public.ap_push_claim'],
 ['ap-push-order-dispatch.sql','ap_push_private.nudge']
])await db.exec(definition(file,name));
await db.exec(`revoke all on function ap_push_private.order_dispatch_job_allowed(text,uuid) from public,anon,authenticated,ap_guest;
grant execute on function ap_push_private.order_dispatch_job_allowed(text,uuid) to service_role;
revoke all on function public.ap_push_claim() from public,anon,authenticated,ap_guest;
grant execute on function public.ap_push_claim() to service_role;
create trigger oldsales after insert or update of status on public.sales for each row execute function ap_push_private.events();create trigger oldcredit after update of status on public.credit_applications for each row execute function ap_push_private.events();create trigger oldproof after update of status on public.sale_payment_proofs for each row execute function ap_push_private.events();create trigger oldreceipt after update of status on public.payment_submissions for each row execute function ap_push_private.credit_receipt();`);
await db.exec(`insert into public.profiles values('${u1}','customer'),('${u2}','customer'),('${admin}','admin');insert into public.customers values('${c1}','${u1}'),('${c2}','${u2}');insert into public.ap_push_devices values('${d1}','${u1}','a','b','c'),('${d2}','${u1}','d','e','f'),('${d3}','${u2}','g','h','i'),('${da}','${admin}','j','k','l');insert into ap_push_private.settings values(true,true,false,true,true,'${admin}','fake-url');insert into public.sales values('${s1}','${c1}','confirmed'),('${s2}','${c2}','preparing');insert into public.credit_applications values('${ca}','${c1}','pending');insert into public.sale_payment_proofs values('${proof}','${s1}','${c1}','pending');insert into public.payment_submissions values('${payment}','${c1}','pending');`);
assert.equal(await count('select count(*) n from ap_push_private.jobs'),0);
await db.exec(read('../supabase/sql/ap-push-customer-updates-v94.sql'));
assert.equal(await count('select count(*) n from ap_push_private.jobs'),0);assert.equal(await count('select count(*) n from net.called'),0);
await q("update public.sales set status='preparing' where id=$1",s1);
assert.equal(await count("select count(*) n from ap_push_private.jobs where event_key like 'buyerupdate:v1:%'"),2);
assert.equal(await count('select count(*) n from net.called'),1);
assert.equal(await count("select count(*) n from ap_push_private.jobs where event_key like 'buyerupdate:v1:%' and device_id not in ($1,$2)",d1,d2),0);
await q("update public.sales set status='preparing' where id=$1",s1);
assert.equal(await count("select count(*) n from ap_push_private.jobs where event_key like 'buyerupdate:v1:%'"),2);
await q("update public.credit_applications set status='correction_required' where id=$1",ca);
await q("update public.sale_payment_proofs set status='approved' where id=$1",proof);
await q("update public.payment_submissions set status='verified' where id=$1",payment);
assert.equal(await count("select count(*) n from ap_push_private.jobs where event_key like 'creditreceipt:%'"),2);
assert.equal(await count("select count(*) n from ap_push_private.jobs where event_key like 'buyerupdate:v1:%'"),6);
await q("update public.sales set status='shipped' where id=$1",s1);
assert.equal(await count("select count(*) n from ap_push_private.jobs where event_key like 'sales:%:shipped'"),2);
await q("insert into ap_push_private.jobs(device_id,event_key,audience,message) values($1,$2,'customer','foreign'),($3,'buyerupdate:v1:broken','customer','malformed')",d3,'buyerupdate:v1:credit_applications:'+ca+':correction_required',d3);
await db.exec('revoke select on public.sales,public.customers,public.sale_payment_proofs,public.profiles from service_role;grant select(id,role) on public.profiles to service_role;set role service_role');
const claimed=(await q('select message,device_id from public.ap_push_claim()')).rows;
assert.equal(claimed.filter(x=>/proceso de envío/.test(x.message)&&x.device_id!==da).length,0);
assert.equal(claimed.filter(x=>x.message==='foreign'||x.message==='malformed').length,0);
assert.equal(claimed.filter(x=>/despachado/.test(x.message)).length,2);
assert.equal(claimed.filter(x=>/corrección/.test(x.message)).length,2);await db.exec('reset role');
await db.exec('update ap_push_private.settings set business_enabled=true;update ap_push_private.jobs set ready_at=now()');
const off=(await q('select message from public.ap_push_claim()')).rows;
assert.equal(off.filter(x=>/foreign|malformed|corrección|comprobante de compra/.test(x.message)).length,0);
await db.exec('update ap_push_private.settings set customer_updates_enabled=false,business_enabled=false;update ap_push_private.jobs set ready_at=now()');
const paused=(await q('select message from public.ap_push_claim()')).rows;
assert.equal(paused.filter(x=>/foreign|malformed|corrección|comprobante de compra/.test(x.message)).length,0);
for(const role of ['anon','authenticated','ap_guest']){await db.exec('set role '+role);await assert.rejects(q("select ap_push_private.customer_update_allowed('x',null)"),/permission denied/);await db.exec('reset role');}
console.log('PASS targeted future updates only, scope, service-role, no duplicates, stale, broad switch, rollback, ACL');await db.close();

