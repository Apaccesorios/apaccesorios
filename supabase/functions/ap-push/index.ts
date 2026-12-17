import { createClient } from 'npm:@supabase/supabase-js@2.89.0';
import webpush from 'npm:web-push@3.6.7';
import { pushEndpoint, resultForError } from './transport.mjs';

const origin = Deno.env.get('AP_PUSH_APP_ORIGIN') ?? '';
const url = Deno.env.get('SUPABASE_URL') ?? '';
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const publicKey = Deno.env.get('AP_PUSH_VAPID_PUBLIC') ?? '';
const privateKey = Deno.env.get('AP_PUSH_VAPID_PRIVATE') ?? '';
const subject = Deno.env.get('AP_PUSH_CONTACT') ?? '';
const tickSecret = Deno.env.get('AP_PUSH_TICK_SECRET') ?? '';
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
  'Cache-Control': 'no-store',
};
const reply = (body: object, status = 200) => Response.json(body, { status, headers });

function secretMatches(value: string) {
  const expected = new TextEncoder().encode(tickSecret);
  const actual = new TextEncoder().encode(value);
  if (expected.length < 32 || actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; ++i) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return request.headers.get('origin') === origin ? new Response(null, {status: 204, headers}) : reply({}, 403);
  }
  if (request.method !== 'POST') return reply({}, 405);
  if (!url || !key || !publicKey || !privateKey || !subject || !origin || tickSecret.length < 32) return reply({}, 503);

  try {
    const db = createClient(url, key, {auth:{autoRefreshToken:false,persistSession:false}});
    if (secretMatches(request.headers.get('x-ap-push-tick') ?? '')) {
      const result = await db.rpc('ap_push_claim');
      if (result.error) return reply({}, 500);
      const jobs = result.data ?? [];
      // Process a bounded batch. Never return subscription details or payloads in logs.
      for (let i = 0; i < jobs.length; i += 5) {
        await Promise.all(jobs.slice(i,i+5).map(async (job: Record<string, unknown>) => {
          let status = 'drop';
          if (pushEndpoint(job.endpoint)) {
            try {
              await webpush.sendNotification(
                {endpoint: String(job.endpoint), keys: {p256dh: String(job.p256dh), auth: String(job.auth_key)}},
                JSON.stringify({body:job.message, tag:job.id}),
                {vapidDetails:{subject, publicKey, privateKey}, TTL:300, timeout:3000, urgency:'normal'}
              );
              status = 'sent';
            } catch (error) { status = resultForError(error); }
          }
          const finish = await db.rpc('ap_push_finish', {job:job.id,lease:job.lease_id,result:status});
          if (finish.error) console.error('No se pudo cerrar un aviso AP.');
        }));
      }
      await db.rpc('ap_push_prune');
      return reply({processed:jobs.length});
    }

    if (request.headers.get('origin') !== origin) return reply({},403);
    const token = (request.headers.get('authorization') ?? '').match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token) return reply({},401);
    const {data, error} = await db.auth.getUser(token);
    if (error || !data.user || data.user.is_anonymous) return reply({},401);

    const raw = await request.text();
    if (raw.length > 3000) return reply({},413);
    const payload = JSON.parse(raw);
    if (payload?.mode === 'config') {
      const config = await db.rpc('ap_push_config_state', {target_user:data.user.id});
      if (config.error) return reply({},500);
      const canTest = config.data?.tester === true;
      if (!canTest && !config.data?.business_enabled) return reply({available:false});
      return reply({publicKey, canTest});
    }
    if (payload?.mode !== 'test' || !pushEndpoint(payload.endpoint)) return reply({},400);
    const test = await db.rpc('ap_push_test', {target_user:data.user.id,target_endpoint:payload.endpoint});
    if (test.error) return reply({},500);
    return test.data ? reply({queued:true},202) : reply({queued:false},403);
  } catch {
    return reply({},500);
  }
});
