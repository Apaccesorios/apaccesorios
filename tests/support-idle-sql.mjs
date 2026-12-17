import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const {PGlite}=createRequire(import.meta.url)('@electric-sql/pglite');
const db=new PGlite();
const a='00000000-0000-4000-8000-000000000001', c='00000000-0000-4000-8000-000000000002', b='00000000-0000-4000-8000-000000000003';
const request='00000000-0000-4000-8000-000000000004';
await db.exec(`
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create table auth.users(id uuid primary key);
create table profiles(id uuid primary key, role text, full_name text);
create function public.is_admin() returns boolean language sql stable security definer
set search_path to '' as $$select coalesce((select role='admin' from public.profiles where id=auth.uid()),false)$$;
insert into auth.users values('${a}'),('${b}'),('${c}');
insert into profiles values('${a}','admin','Admin'),('${b}','customer','Cliente B'),('${c}','customer','Cliente C');
`);
const root=name=>fs.readFileSync(new URL('../supabase/sql/'+name,import.meta.url),'utf8');
await db.exec(root('ap-support.sql'));
await db.exec(`
alter table ap_support_private.threads add column menu_scope text;
create function ap_support_private.menu_info(s text) returns jsonb language sql strict
as $$select jsonb_build_object('scope',s)$$;
create function ap_support_private.menu_route(uuid,text,text,integer,boolean)
returns table(response text,decision text,next_scope text) language sql
as $$select null::text,null::text,null::text where false$$;
create function ap_support_private.is_resolution_reply(text,boolean) returns boolean language sql
as $$select $1='Sí' and $2$$;
create or replace function ap_support_private.answer(p_user uuid,p_input text)
returns table(response text,decision text) language sql
as $$select case when p_input='Difícil' then 'Escalar' else 'Respuesta de prueba' end,
  case when p_input='Difícil' then 'human' when p_input='Sí' then 'unknown' else 'answered' end$$;
`);
await db.exec(root('ap-support-idle-reset.sql'));
const as=id=>db.exec("reset role; set test.uid='"+id+"';set role authenticated");
const api=async(sql,args=[]) => (await db.query('select '+sql+' as val',args)).rows[0].val;
const age=async(id,mins)=>{
  await db.exec('reset role');
  await db.query("update ap_support_private.threads set updated_at=clock_timestamp()-($1::int*interval '1 minute') where id=$2",[mins,id]);
};
await as(c);
assert.equal((await api('ap_support_read()')).guide.scope,'root');
let t=await api("ap_support_send('Antes',null,$1)",[request]);
assert.equal(t.messages.length,2);
const id=t.thread_id;
await age(id,34);await as(c);
assert.equal((await api('ap_support_read()')).messages.length,2);
await age(id,35);await as(c);
t=await api('ap_support_read()');
assert.deepEqual(t.messages,[]);
assert.equal(t.guide.scope,'root');
assert.ok(t.chat_start_id>0);
assert.deepEqual((await api("ap_support_send('Antes',null,$1)",[request])).messages,[]);
await db.exec('reset role');
assert.equal((await db.query('select count(*)::int as n from ap_support_private.messages')).rows[0].n,2);
await as(c);
t=await api("ap_support_send('Sí')");
assert.equal(t.messages.length,2);
assert.equal(t.messages[1].body,'Respuesta de prueba');
await age(id,40);await as(c);
t=await api("ap_support_send('Difícil')");
assert.equal(t.messages.length,2);
assert.equal(t.offer,true);
t=await api('ap_support_escalate()');
assert.equal(t.status,'pending');
await age(id,61);await as(c);
assert.equal((await api('ap_support_read()')).status,'pending');
await as(b);
await assert.rejects(api('ap_support_read($1)',[id]),e=>e.code==='42501');
await assert.rejects(api('ap_support_private.reset_idle($1)',[c]),e=>e.code==='42501');
await as(a);
assert.equal((await api('ap_support_inbox()')).length,1);
t=await api("ap_support_send('Atiendo tu caso',$1)",[id]);
assert.equal(t.status,'active');
await age(id,70);await as(c);
assert.equal((await api('ap_support_read()')).status,'active');
await as(a);
assert.equal((await api('ap_support_inbox()')).length,1);
assert.equal((await api('ap_support_resolve($1)',[id])).status,'resolved');
assert.deepEqual(await api('ap_support_inbox()'),[]);
await as(c);
assert.equal((await api('ap_support_read()')).status,'resolved');
await age(id,36);await as(c);
t=await api('ap_support_read()');
assert.deepEqual(t.messages,[]);
assert.equal(t.guide.scope,'root');
await age(id,40);await as(c);
await api("ap_support_send('Difícil')");
await age(id,36);await as(c);
assert.deepEqual((await api('ap_support_escalate()')).messages,[]);
await db.close();
console.log('OK: 34/35 minutos; historial preservado; menú nuevo; reintentos; aislamiento; soporte abierto no caduca; resueltos fuera de la bandeja.');
