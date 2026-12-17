import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createECDH, randomBytes} from 'node:crypto';
import {pushEndpoint,resultForError} from '../supabase/functions/ap-push/transport.mjs';

const require = createRequire(resolve(process.env.AP_TEST_DEPS || '.', 'package.json'));
const {PGlite} = require('@electric-sql/pglite');
const webpush = require('web-push');
const db=new PGlite();
const ids={admin:'00000000-0000-4000-8000-000000000001',customer:'00000000-0000-4000-8000-000000000002',other:'00000000-0000-4000-8000-000000000003'};
const cid='00000000-0000-4000-8000-000000000004';
const order='00000000-0000-4000-8000-000000000005';
const ep=who=>'https://fcm.googleapis.com/fcm/send/'+who;
const fill=who=>[ids[who],ep(who),'A'.repeat(87),'B'.repeat(22)];
const scalar=async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];

await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; grant usage on schema auth to public;
create schema vault;
create table vault.decrypted_secrets(id uuid default gen_random_uuid(),name text unique,decrypted_secret text);
create function vault.create_secret(secret text, label text, descr text) returns uuid
  language sql as $$insert into vault.decrypted_secrets(name,decrypted_secret) values (label,secret) returning id$$;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.sub',true),'')::uuid$$;
create table auth.users(id uuid primary key, email_confirmed_at timestamptz);
create table public.profiles(id uuid primary key,role text);
create table public.customers(id uuid primary key,user_id uuid);
create table public.sales(id uuid primary key,customer_id uuid,status text);
create table public.credit_applications(id uuid primary key,customer_id uuid,status text);
create table public.sale_payment_proofs(id uuid primary key,customer_id uuid,status text);
create table public.payment_submissions(id uuid primary key,customer_id uuid,status text);
grant select on public.profiles to service_role;
`);
for(const [who,id] of Object.entries(ids)) {
  await db.query('insert into auth.users values ($1,now())',[id]);
  await db.query('insert into profiles values ($1,$2)',[id,who==='admin'?'admin':'customer']);
}
await db.query('insert into customers values ($1,$2)',[cid,ids.customer]);
await db.exec(await readFile(new URL('../supabase/sql/ap-push-pilot.sql',import.meta.url),'utf8'));
for(const who of Object.keys(ids)) await db.query('insert into ap_push_devices(user_id,endpoint,p256dh,auth_key) values ($1,$2,$3,$4)',fill(who));
await db.query('insert into sales values ($1,$2,$3)',[order,cid,'pending']);
assert.equal(Number(await scalar('select count(*) from ap_push_private.jobs')),0,'installation must not notify');

await db.exec("set role authenticated; set request.jwt.sub to '00000000-0000-4000-8000-000000000002';");
assert.deepEqual((await db.query('select endpoint from ap_push_devices')).rows,[{endpoint:ep('customer')}]);
assert.equal((await db.query('delete from ap_push_devices where endpoint=$1',[ep('admin')])).affectedRows,0);
await assert.rejects(db.query('select * from public.ap_push_claim()'));
await assert.rejects(db.query('select public.ap_push_vapid()'));
await assert.rejects(db.query('select public.ap_push_test($1,$2)',[ids.admin,ep('admin')]));
await db.exec('reset role');

await db.query('insert into ap_push_private.test_users(user_id) values ($1)',[ids.admin]);
await db.exec('set role service_role');
assert.deepEqual(await scalar('select ap_push_vapid()'),{public_key:null,private_key:null});
const seed=['U'.repeat(87),'P'.repeat(43)];
assert.deepEqual(await scalar('select ap_push_vapid($1,$2)',seed),{public_key:seed[0],private_key:seed[1]});
assert.deepEqual(await scalar('select ap_push_vapid()',[]),{public_key:seed[0],private_key:seed[1]});
assert.equal(await scalar('select ap_push_test($1,$2)',[ids.other,ep('other')]),false);
assert.equal(await scalar('select ap_push_test($1,$2)',[ids.admin,ep('customer')]),false);
assert.equal(await scalar('select ap_push_test($1,$2)',[ids.admin,ep('admin')]),true);
assert.equal(await scalar('select ap_push_test($1,$2)',[ids.admin,ep('admin')]),false);
assert.equal((await db.query('select * from ap_push_claim_test($1,$2)',[ids.other,ep('admin')])).rows.length,0);
const trial=(await db.query('select * from ap_push_claim_test($1,$2)',[ids.admin,ep('admin')])).rows;
assert.equal(trial.length,1);
assert.equal(trial[0].endpoint,ep('admin'));
assert.match(trial[0].message,/prueba/);
assert.equal((await db.query('select * from ap_push_claim()')).rows.length,0,'lease prevents double send');
await db.query('select ap_push_finish($1,$2,$3)',[trial[0].id,trial[0].lease_id,'sent']);
await db.exec('reset role');

await db.exec('update ap_push_private.settings set business_enabled=true');
const account='00000000-0000-4000-8000-000000000006';
const sale='00000000-0000-4000-8000-000000000007';
await db.query('insert into auth.users values ($1,null)',[account]);
await db.query('update auth.users set email_confirmed_at=now() where id=$1',[account]);
await db.query('update auth.users set email_confirmed_at=now() where id=$1',[account]);
await db.query("insert into sales values ($1,$2,'pending')",[sale,cid]);
for(const state of ['confirmed','preparing','shipped','shipped','delivered']) {
  await db.query('update sales set status=$2 where id=$1',[sale,state]);
}
await db.query("insert into credit_applications values ($1,$2,'pending')",[sale,cid]);
await db.query("update credit_applications set status='approved' where id=$1",[sale]);
await db.query("insert into payment_submissions values ($1,$2,'pending')",[sale,cid]);
await db.query("update payment_submissions set status='verified' where id=$1",[sale]);
await db.exec('set role service_role');
const business=(await db.query('select * from ap_push_claim()')).rows;
assert.equal(business.length,11);
assert.equal(business.filter(j=>j.endpoint===ep('admin')).length,6);
assert.equal(business.filter(j=>j.endpoint===ep('customer')).length,5);
assert.equal(business.filter(j=>j.endpoint===ep('other')).length,0);
assert.equal(business.filter(j=>j.message.includes('despachado')).length,1);
await db.exec('reset role');

// Owner-only mode runs in a separate fixture extension; no outbound requests.
await db.exec(`
create schema extensions; create schema net; create schema cron;
create view vault.secrets as select id,name from vault.decrypted_secrets;
create table net.fixture_requests(url text,body jsonb,headers jsonb);
create function net.http_post(url text,body jsonb default '{}'::jsonb,
  params jsonb default '{}'::jsonb,headers jsonb default '{}'::jsonb,
  timeout_milliseconds integer default 2000) returns bigint language sql as $$
  insert into net.fixture_requests values ($1,$2,$4) returning 1::bigint
$$;
create function cron.schedule(job text,schedule text,command text) returns bigint language sql as $$select 1::bigint$$;
`);
const ownerSql=(await readFile(new URL('../supabase/sql/ap-push-owner.sql',import.meta.url),'utf8')).replace(/^create extension .*;$/mg,'');
await db.exec(ownerSql);
await db.query("update ap_push_private.settings set business_enabled=false,owner_enabled=true,owner_recipient=$1,dispatch_url='https://test.invalid/push'",[ids.admin]);
await db.query("update profiles set role='admin' where id=$1",[ids.other]);
const ownerSale='00000000-0000-4000-8000-000000000008';
await db.query("insert into sales values ($1,$2,'pending')",[ownerSale,cid]);
await db.query("update sales set status='cancelled' where id=$1",[ownerSale]);
assert.equal(Number(await scalar('select count(*) from net.fixture_requests')),2);
const tick=await scalar("select headers->>'x-ap-push-tick' from net.fixture_requests limit 1");
await db.exec('set role service_role');
assert.equal(await scalar('select ap_push_verify_dispatch($1)',[tick]),true);
assert.equal(await scalar('select ap_push_verify_dispatch($1)',[tick.replace(/^./,tick.startsWith('0')?'1':'0')]),false);
const ownerJobs=(await db.query('select * from ap_push_claim()')).rows;
assert.equal(ownerJobs.length,2);
assert(ownerJobs.every(j=>j.endpoint===ep('admin')));
assert(ownerJobs.some(j=>j.message.includes('canceló')));
await db.exec('reset role');
await db.exec('set role authenticated');
await assert.rejects(db.query('select ap_push_verify_dispatch($1)',[tick]));
await db.exec('reset role');
console.log('OK: compra y cancelación despiertan el envío solo al dueño; cliente y otro administrador excluidos.');

for(const provider of [ep('admin'),'https://updates.push.services.mozilla.com/wpush/v2/x','https://web.push.apple.com/Q']) assert(pushEndpoint(provider));
for(const bad of ['http://fcm.googleapis.com/a','https://localhost/a','https://fcm.googleapis.com.ejemplo.org/a','https://fcm.googleapis.com:4000/a','https://fcm.googleapis.com@evil.test/a','https://web.push.apple.com./Q','https://169.254.169.254/a']) assert(!pushEndpoint(bad));
assert.equal(resultForError({statusCode:410}),'gone');
assert.equal(resultForError({statusCode:429}),'retry');

const ecdh=createECDH('prime256v1');ecdh.generateKeys();
const keys=webpush.generateVAPIDKeys();
const generated=webpush.generateRequestDetails({
 endpoint:ep('admin'),keys:{p256dh:ecdh.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}
},JSON.stringify({body:'Aviso de prueba'}),{vapidDetails:{subject:'mailto:test@example.com',...keys},TTL:300});
assert.equal(generated.headers['Content-Encoding'],'aes128gcm');
assert.match(generated.headers.Authorization,/^vapid /);
assert(!generated.body.includes('Aviso de prueba'));
console.log('OK: RLS, prueba por usuario, límites, cola, deduplicación, separación de destinatarios, cifrado y proveedores permitidos.');
await db.close();
