import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(resolve(process.env.AP_TEST_DEPS || '.', 'package.json'));
const {PGlite}=require('@electric-sql/pglite');
const db=new PGlite();
const author='00000000-0000-4000-8000-000000000001';
const productReview='00000000-0000-4000-8000-000000000002';
await db.exec(`
create role anon;create role authenticated;
create schema auth;grant usage on schema auth to public;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.uid',true),'')::uuid$$;
create table public.customers(user_id uuid primary key,full_name text);
create table public.product_reviews(id uuid primary key,publication_status text);
create table public.review_comments(id uuid primary key default gen_random_uuid(),review_id uuid,user_id uuid,comment_text text,moderation_status text,created_at timestamptz default now());
create view public.comunidad_comentarios as select c.id,c.review_id,'Comprador verificado'::text as nombre_publico,c.comment_text,c.created_at from public.review_comments c join public.product_reviews r on r.id=c.review_id where c.moderation_status='published' and r.publication_status='published';
grant select on public.comunidad_comentarios to authenticated,anon;
insert into customers values ('${author}','Nombre Real de Prueba');
insert into product_reviews values ('${productReview}','published');
insert into review_comments(review_id,user_id,comment_text,moderation_status) values ('${productReview}','${author}','Comentario anterior','published');
`);
await db.exec(await readFile(new URL('../supabase/sql/apeople-comment-names.sql',import.meta.url),'utf8'));
await db.exec("set role anon");
await assert.rejects(db.query('select public.apeople_comentar_con_nombre($1,$2)',[productReview,'No autorizado']));
await db.exec("reset role; set role authenticated");
await assert.rejects(db.query('select public.apeople_comentar_con_nombre($1,$2)',[productReview,'Sin sesión']));
await db.exec(`set request.uid='${author}';`);
await assert.rejects(db.query('select * from apeople_private.comment_public_names'));
await assert.rejects(db.query('select public.apeople_comentar_con_nombre($1,$2)',[productReview,'   ']));
const result=(await db.query('select public.apeople_comentar_con_nombre($1,$2) as id',[productReview,'   Compré y recibí el producto. '])).rows;
assert.equal(typeof result[0].id,'string');
assert.deepEqual((await db.query('select nombre_publico,comment_text from public.comunidad_comentarios order by comment_text')).rows,[
 {nombre_publico:'Comentario anónimo',comment_text:'Comentario anterior'},
 {nombre_publico:'Nombre Real de Prueba',comment_text:'Compré y recibí el producto.'}
]);
await db.exec("reset role; reset request.uid; set role anon");
assert((await db.query('select nombre_publico from public.comunidad_comentarios')).rows.every(x=>x.nombre_publico==='Comentario anónimo'));
await db.exec("reset role");
await db.query("update product_reviews set publication_status='hidden' where id=$1",[productReview]);
await db.exec(`set role authenticated;set request.uid='${author}';`);
await assert.rejects(db.query('select public.apeople_comentar_con_nombre($1,$2)',[productReview,'Oculta']));
assert.equal((await db.query('select * from public.comunidad_comentarios')).rows.length,0);
console.log('OK: nombre solo al elegirlo, anonimato histórico y sin sesión, moderación intacta y tabla privada.');
await db.close();
