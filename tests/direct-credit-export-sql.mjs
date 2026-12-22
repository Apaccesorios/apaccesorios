import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const name=process.env.AP_PGLITE||'@electric-sql/pglite';
const {PGlite}=await import(name);
const db=new PGlite();
await db.exec(`
  create role anon; create role authenticated;
  create function public.is_admin() returns boolean stable language sql as $$
    select coalesce(current_setting('app.fixture_is_admin',true),'')='yes'
  $$;
  create table customers(id uuid primary key, full_name text, cedula text, phone text, address text);
  create table credit_applications(id uuid primary key,customer_id uuid,requested_limit numeric,approved_limit numeric,status text,created_at timestamptz,reviewed_at timestamptz);
  create table credit_accounts(id uuid primary key,customer_id uuid unique,approved_limit numeric,used_balance numeric,available_balance numeric,account_status text,total_verified_payments numeric);
  create table credits(id uuid primary key,customer_id uuid,status text);
  create table installments(id uuid primary key,credit_id uuid,installment_number int,due_date date,amount numeric,paid_amount numeric,status text);
  create function ap_fixture_id(n int) returns uuid language sql immutable as $$select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid$$;
  insert into customers values (ap_fixture_id(1),'=Suma','private1','private2','private3'),(ap_fixture_id(2),'Sin uso',null,null,null),(ap_fixture_id(3),'Pendiente sin cupo',null,null,null),(ap_fixture_id(4),'Sin historia de solicitud',null,null,null);
  insert into credit_applications values
  (ap_fixture_id(11),ap_fixture_id(1),100000,100000,'approved',now()-interval '2 days',now()-interval '1 day'),
  (ap_fixture_id(12),ap_fixture_id(1),150000,null,'pending',now(),null),
  (ap_fixture_id(13),ap_fixture_id(2),100000,100000,'approved',now()-interval '2 days',now()-interval '1 day'),
  (ap_fixture_id(14),ap_fixture_id(3),100000,null,'pending',now(),null);
  insert into credit_accounts values (ap_fixture_id(21),ap_fixture_id(1),100000,35000,65000,'active',22222),
    (ap_fixture_id(22),ap_fixture_id(2),100000,0,100000,'active',0),
    (ap_fixture_id(23),ap_fixture_id(4),90000,5000,85000,'suspended',3000);
  insert into credits values (ap_fixture_id(31),ap_fixture_id(1),'active'),(ap_fixture_id(32),ap_fixture_id(1),'cancelled'),(ap_fixture_id(33),ap_fixture_id(4),'active');
  insert into installments values
    (ap_fixture_id(41),ap_fixture_id(31),1,(now() at time zone 'America/Bogota')::date-1,30000,10000,'partial'),
    (ap_fixture_id(42),ap_fixture_id(31),2,(now() at time zone 'America/Bogota')::date,10000,0,'pending'),
    (ap_fixture_id(43),ap_fixture_id(31),3,(now() at time zone 'America/Bogota')::date+1,5000,0,'pending'),
    (ap_fixture_id(44),ap_fixture_id(32),1,(now() at time zone 'America/Bogota')::date-5,10000,0,'pending'),
    (ap_fixture_id(45),ap_fixture_id(33),1,(now() at time zone 'America/Bogota')::date-3,10000,5000,'cancelled'),
    (ap_fixture_id(46),ap_fixture_id(33),2,(now() at time zone 'America/Bogota')::date-4,5000,5000,'paid');
`);
await db.exec(readFileSync(new URL('../supabase/sql/ap-admin-credit-export.sql',import.meta.url),'utf8'));
await db.exec('set role anon');
await assert.rejects(db.query('select public.ap_admin_credit_export()'),{code:'42501'});
await db.exec('set role authenticated');
await assert.rejects(db.query('select public.ap_admin_credit_export()'),{code:'42501'});
await db.exec("set app.fixture_is_admin='yes'");
const {rows:[{report:d}]}=await db.query('select public.ap_admin_credit_export() report');
assert.deepEqual(d.summary,{
  active_accounts:2,active_available:165000,active_limit:200000,active_without_use:1,applicants:3,
  customers:4,outstanding:35000,overdue:20000,pending_applicants:2,used:40000,verified:25222,with_use:2
});
assert.equal(d.applications.length,4);
assert.equal(d.installments.length,3);
assert.equal(d.installments[0].due_status,'Vencida');
assert.equal(d.installments[1].due_status,'Vence hoy');
assert.equal(d.clients.find(c=>c.customer_name==='=Suma').latest_requested_limit,150000);
assert.equal(d.clients.find(c=>c.customer_name==='=Suma').approved_limit,100000);
assert.equal(d.clients.find(c=>c.customer_name==='Pendiente sin cupo').approved_limit,null);
assert.ok(!JSON.stringify(d).includes('private'));
console.log('PASS admin only; latest application, unused credit, no account, multi-application balances, overdue excluding cancelled and paid, private fields absent');
await db.exec("reset role");
await db.exec(`
create schema ap_direct_credit_private;
create table ap_direct_credit_private.requests(sale_id uuid,customer_id uuid,accepted_at timestamptz,approved_at timestamptz,cancelled_at timestamptz);
create table public.sales(id uuid primary key,status text,total numeric);
insert into customers values(ap_fixture_id(5),'Compra nueva pendiente',null,null,null),(ap_fixture_id(6),'Compra anulada',null,null,null);
insert into sales values(ap_fixture_id(51),'pending',250000),(ap_fixture_id(52),'confirmed',55000),(ap_fixture_id(53),'cancelled',95000);
insert into ap_direct_credit_private.requests values
(ap_fixture_id(51),ap_fixture_id(5),now(),null,null),
(ap_fixture_id(52),ap_fixture_id(2),now(),now(),null),
(ap_fixture_id(53),ap_fixture_id(6),now(),null,now());`);
await db.exec(readFileSync(new URL('../supabase/sql/ap-direct-credit-export.sql',import.meta.url),'utf8'));
await db.exec("set role authenticated;set app.fixture_is_admin='yes'");
const {rows:[{report:e}]}=await db.query('select public.ap_admin_credit_export() report');
assert.equal(e.summary.customers,6);assert.equal(e.summary.applicants,5);assert.equal(e.summary.pending_applicants,3);
assert.equal(e.summary.active_limit,200000); assert.equal(e.summary.used,40000); assert.equal(e.summary.outstanding,35000);
assert.equal(e.applications.length,7);
const direct=e.clients.find(c=>c.customer_name==='Compra nueva pendiente');
assert.equal(direct.latest_requested_limit,250000);assert.equal(direct.latest_status,'pending');assert.equal(direct.approved_limit,null);
assert.equal(e.clients.find(c=>c.customer_name==='Compra anulada').latest_status,'cancelled');
assert.equal(e.applications.find(a=>a.requested_limit===55000).approved_limit,55000);
assert.ok(!JSON.stringify(e).includes('private'));
await db.exec("reset role");await db.exec(readFileSync(new URL('../supabase/sql/ap-direct-credit-export-rollback.sql',import.meta.url),'utf8'));
await db.exec("set role authenticated;set app.fixture_is_admin='yes'");
const {rows:[{report:restored}]}=await db.query('select public.ap_admin_credit_export() report');
assert.deepEqual(restored.summary,d.summary);
console.log('PASS new direct request in existing XLSX data, cancelled/approved mapping, prior totals preserved, exact rollback.');
await db.close();
