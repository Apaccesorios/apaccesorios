import os,threading
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright,expect
source=(Path(__file__).resolve().parents[1]/'ap-push.js').read_text()
panel='''<details data-ap-push hidden><summary>Notificaciones</summary><p data-ap-push-status></p><button data-ap-push-enable>Activar notificaciones</button><button data-ap-push-disable hidden>Desactivar en este dispositivo</button><button data-ap-push-test hidden>Prueba</button></details>'''
html='''<!doctype html><section id="adminSection" hidden>'''+panel+'''</section><section id="customerSection" hidden>'''+panel+'''</section>
<dialog id="apPushWelcome"><p id="apPushWelcomeText"></p><p data-ap-welcome-status></p><button data-ap-welcome-enable>Activar avisos</button><button data-ap-welcome-skip>Ahora no</button></dialog>
<script>
window.PushManager=function(){};
window.Notification={permission:'default'};
window.R={rows:0,creates:0,subscriptions:0,unsubscribes:0};
let sub=null;
window.u={id:'existing-admin',created_at:'2020-01-01T00:00:00Z'};
const registration={active:true,pushManager:{getSubscription:async()=>sub,subscribe:async()=>{
 R.subscriptions++;Notification.permission='granted';
 sub={endpoint:'https://fixture.invalid/'+u.id,unsubscribe:async()=>{sub=null;R.unsubscribes++;return true},toJSON:()=>({keys:{p256dh:'fixture',auth:'fixture'}})};
 return sub;
}}};
Object.defineProperty(navigator.serviceWorker,'getRegistration',{value:async()=>registration});
const supabaseClient={
 auth:{getSession:async()=>({data:{session:{user:u}}})},
 functions:{invoke:async()=>({data:{publicKey:'AQ',canTest:true}})},
 from(){const q={select:()=>q,eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:R.rows?{id:'fixture'}:null}),
 insert:()=>({abortSignal:async()=>{R.creates++;R.rows=1;return {};}}),update:()=>q,
 delete:()=>{R.rows=0;const d={eq:()=>d,abortSignal:()=>d,select:async()=>({data:[{id:'fixture'}]})};return d;}};
 return q;}
};
</script><script src="/ap-push.js"></script>'''
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
 def do_GET(self):
  self.send_response(200);self.send_header('Content-Type','text/javascript' if self.path=='/ap-push.js' else 'text/html');self.end_headers();self.wfile.write((source if self.path=='/ap-push.js' else html).encode())
srv=ThreadingHTTPServer(('127.0.0.1',0),Quiet);threading.Thread(target=srv.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{srv.server_port}'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ['AP_CHROME'],args=['--no-sandbox'])
 for role,age,prior,prompt in [('admin',2,False,False),('admin',0,False,False),('customer',2,False,False),('customer',0,True,False),('customer',0,False,True)]:
  ctx=browser.new_context(viewport={'width':390,'height':844});page=ctx.new_page();page.goto(url)
  page.evaluate("""([role,age,prior])=>{u={id:role+'-fixture',created_at:new Date(Date.now()-age*86400000).toISOString()};
   if(prior)localStorage.setItem('ap-push-remember-v2:'+u.id,'1');
   document.querySelector('#'+role+'Section').hidden=false;}""",[role,age,prior])
  panel=page.locator('#'+role+'Section [data-ap-push]');modal=page.locator('#apPushWelcome')
  expect(panel.locator('[data-ap-push-status]')).to_contain_text('Activa los avisos')
  assert page.evaluate('R.subscriptions===0')
  if prompt:
   expect(modal).to_be_visible();modal.locator('[data-ap-welcome-skip]').click()
   expect(modal).to_be_hidden()
   # A same-account new session cannot show the prompt again.
   page.evaluate("""async()=>{let s=document.querySelector('#customerSection');s.hidden=true;await apPushBeforeSignOut();apPushAfterSignOut();s.hidden=false;}""")
   expect(panel.locator('[data-ap-push-status]')).to_contain_text('Activa los avisos')
  expect(modal).to_be_hidden()
  panel.locator('summary').click();expect(panel.locator('[data-ap-push-enable]')).to_be_enabled();panel.locator('[data-ap-push-enable]').click()
  expect(panel.locator('[data-ap-push-status]')).to_contain_text('registrado para recibir avisos')
  assert page.evaluate('R.subscriptions===1 && R.rows===1')
  expect(modal).to_be_hidden()
  # OS's permission already granted; a same-device sign-in reuses the existing subscription.
  page.evaluate("""async role=>{let s=document.querySelector('#'+role+'Section');s.hidden=true;await apPushBeforeSignOut();apPushAfterSignOut();s.hidden=false;}""",role)
  expect(panel.locator('[data-ap-push-status]')).to_contain_text('registrado para recibir avisos')
  assert page.evaluate('R.subscriptions===1 && R.rows===1 && R.unsubscribes===0')
  expect(modal).to_be_hidden()
  print(f'PASS {role} age={age} previous={prior}: welcome={prompt}, no automatic permission request, manual opt-in, no repeated prompt or unsubscribe')
  ctx.close()
 browser.close()
