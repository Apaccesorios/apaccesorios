import { createClient } from 'npm:@supabase/supabase-js@2.89.0';
import webpush from 'npm:web-push@3.6.7';
import { pushEndpoint, resultForError } from './transport.mjs';

declare const EdgeRuntime: {waitUntil(work:Promise<unknown>):void};
const origin = Deno.env.get('AP_PUSH_APP_ORIGIN') ?? 'https://apaccesorios.github.io';
const url = Deno.env.get('SUPABASE_URL') ?? '';
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const subject = Deno.env.get('AP_PUSH_CONTACT') ?? 'https://apaccesorios.github.io/apaccesorios/';
const tickSecret = Deno.env.get('AP_PUSH_TICK_SECRET') ?? '';
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
  'Cache-Control': 'no-store',
};
const reply = (body: object, status = 200) => Response.json(body, {status,headers});
type Db = ReturnType<typeof createClient>;
type Vapid = {subject:string,publicKey:string,privateKey:string};
type Job = {id:string,lease_id:string,endpoint:string,p256dh:string,auth_key:string,message:string};

function secretMatches(value: string) {
  const expected = new TextEncoder().encode(tickSecret);
  const actual = new TextEncoder().encode(value);
  if (expected.length < 32 || actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; ++i) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

async function getKeys(db:Db, allowInit=false):Promise<Vapid|null> {
  const envPublic=Deno.env.get('AP_PUSH_VAPID_PUBLIC');
  const envPrivate=Deno.env.get('AP_PUSH_VAPID_PRIVATE');
  if (envPublic && envPrivate) return {subject,publicKey:envPublic,privateKey:envPrivate};
  let r=await db.rpc('ap_push_vapid');
  if (!r.error && !r.data?.public_key && !r.data?.private_key && allowInit) {
    const pair=webpush.generateVAPIDKeys();
    r=await db.rpc('ap_push_vapid',{new_public:pair.publicKey,new_private:pair.privateKey});
  }
  if (r.error || !r.data?.public_key || !r.data?.private_key) return null;
  return {subject,publicKey:r.data.public_key,privateKey:r.data.private_key};
}

async function deliver(db:Db,job:Job,vapidDetails:Vapid,test=false) {
  let result='drop';
  if (pushEndpoint(job.endpoint)) {
    try {
      await webpush.sendNotification(
        {endpoint:job.endpoint,keys:{p256dh:job.p256dh,auth:job.auth_key}},
        JSON.stringify({body:job.message,tag:job.id}),
        {vapidDetails,TTL:test?90:300,timeout:3000,urgency:test?'high':'normal'},
      );
      result='sent';
    } catch (error) {
      // Never log URLs, credentials, or push endpoints.
      result=resultForError(error);
      const status=Number((error as {statusCode?:number})?.statusCode);
      console.warn('AP push provider status:', Number.isFinite(status) ? status : 'network');
      if (test && result==='retry') result='drop';
    }
  }
  const finish=await db.rpc('ap_push_finish',{job:job.id,lease:job.lease_id,result});
  if (finish.error) console.error('No se pudo cerrar un aviso AP.');
}

Deno.serve(async request => {
  if (request.method==='OPTIONS') {
    return request.headers.get('origin')===origin ? new Response(null,{status:204,headers}) : reply({},403);
  }
  if (request.method!=='POST') return reply({},405);
  if (!url || !key) return reply({},503);
  try {
    const db=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
    const tick=request.headers.get('x-ap-push-tick')??'';
    let tickAllowed=secretMatches(tick);
    if (!tickAllowed && /^[a-f0-9]{64}$/.test(tick)) {
      const check=await db.rpc('ap_push_verify_dispatch',{token:tick});
      tickAllowed=!check.error && check.data===true;
    }
    if (tickAllowed) {
      const vapid=await getKeys(db);
      if (!vapid) return reply({},503);
      const out=await db.rpc('ap_push_claim');
      if (out.error) return reply({},500);
      const jobs=(out.data??[]) as Job[];
      for (let i=0;i<jobs.length;i+=5) {
        await Promise.all(jobs.slice(i,i+5).map(job=>deliver(db,job,vapid)));
      }
      await db.rpc('ap_push_prune');
      return reply({processed:jobs.length});
    }
    if (request.headers.get('origin')!==origin) return reply({},403);
    const token=(request.headers.get('authorization')??'').match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) return reply({},401);
    const {data,error}=await db.auth.getUser(token);
    if (error || !data.user || !data.user.email_confirmed_at || data.user.is_anonymous) return reply({},401);
    const raw=await request.text();
    if (raw.length>3000) return reply({},413);
    let payload;
    try { payload=JSON.parse(raw); } catch {return reply({},400);}
    if (payload?.mode==='config') {
      const config=await db.rpc('ap_push_config_state',{target_user:data.user.id});
      if (config.error) return reply({},500);
      const canTest=config.data?.tester===true;
      if (!canTest && !config.data?.business_enabled && !config.data?.enrollment_enabled) return reply({available:false});
      const vapid=await getKeys(db,canTest);
      return vapid ? reply({publicKey:vapid.publicKey,canTest}) : reply({},503);
    }
    if (payload?.mode!=='test' || !pushEndpoint(payload.endpoint)) return reply({},400);
    const vapid=await getKeys(db);
    if (!vapid) return reply({},503);
    const args={target_user:data.user.id,target_endpoint:payload.endpoint};
    const test=await db.rpc('ap_push_test',args);
    if (test.error) return reply({},500);
    if (!test.data) return reply({queued:false},403);
    const work=(async()=>{
      await new Promise(resolve=>setTimeout(resolve,6500));
      const claimed=await db.rpc('ap_push_claim_test',args);
      if (claimed.error || claimed.data?.length!==1) {
        console.error('No se pudo tomar el aviso de prueba.');
        return;
      }
      await deliver(db,claimed.data[0] as Job,vapid,true);
    })().catch(()=>console.error('Falló un aviso AP de prueba.'));
    EdgeRuntime.waitUntil(work);
    return reply({queued:true},202);
  } catch {
    return reply({},500);
  }
});
