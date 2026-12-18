import os
import threading
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright,expect
source=(Path(__file__).resolve().parents[1]/'ap-push.js').read_text()
html='''<!doctype html><section id="adminSection" hidden><details data-ap-push hidden>
<summary>Notificaciones</summary><p data-ap-push-status></p>
<button data-ap-push-enable>Activar notificaciones</button>
<button data-ap-push-disable hidden>Desactivar en este dispositivo</button>
<button data-ap-push-test hidden>Enviar aviso de prueba</button></details></section>
<dialog id="apPushWelcome"><p id="apPushWelcomeText"></p><p data-ap-welcome-status></p><button data-ap-welcome-enable></button><button data-ap-welcome-skip></button></dialog>
<script>
window.PushManager=function(){};
window.Notification={permission:'granted'};
window.R={rows:0,creates:0,subscriptions:0,mode:'empty',deleteCalls:0};
let sub=null;
function newSubscription(){
 const item={endpoint:'https://fixture.invalid/admin',
   unsubscribe:async()=>{sub=null;return true;},
   toJSON:()=>({keys:{p256dh:'fixture',auth:'fixture'}})};
 sub=item;return item;
}
window.putStale=()=>{newSubscription();localStorage.setItem('ap-push-device-owner',JSON.stringify({uid:'admin-1',endpoint:sub.endpoint}));};
const registration={active:true,pushManager:{getSubscription:async()=>sub,subscribe:async()=>{
 R.subscriptions++; if(R.mode==='blocked')throw Error('gesture needed');
 return newSubscription();
}}};
Object.defineProperty(navigator.serviceWorker,'getRegistration',{value:async()=>registration});
const supabaseClient={
 auth:{getSession:async()=>({data:{session:{user:{id:'admin-1'}}}})},
 functions:{invoke:async()=>({data:{publicKey:'AQ',canTest:true}})},
 from(){const q={select:()=>q,eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:R.rows?{id:'fixture'}:null}),
 insert:()=>({abortSignal:async()=>{R.creates++;R.rows=1;return {};}}),update:()=>q,delete:()=>{R.deleteCalls++;R.rows=0;const d={eq:()=>d,abortSignal:()=>d,select:async()=>({data:[{id:'fixture'}]})};return d;}};
 return q;}
};
localStorage.setItem('ap-push-welcome-v1:admin-1:app','1');
if(location.hash==='#repair')putStale();
</script><script src="/ap-push.js"></script>'''
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_GET(self):
  self.send_response(200)
  self.send_header('Content-Type','text/javascript' if self.path=='/ap-push.js' else 'text/html')
  self.end_headers()
  self.wfile.write((source if self.path=='/ap-push.js' else html).encode())
srv=ThreadingHTTPServer(('127.0.0.1',0),Quiet)
threading.Thread(target=srv.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{srv.server_port}'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ['AP_CHROME'],args=['--no-sandbox'])
 for repair in (True,False):
  ctx=browser.new_context()
  page=ctx.new_page()
  page.goto(url+('/#repair' if repair else '/'))
  page.evaluate("document.querySelector('#adminSection').hidden=false")
  panel=page.locator('[data-ap-push]')
  if not repair:
   panel.locator('summary').click()
   expect(panel.get_by_role('button',name='Vincular notificaciones')).to_be_visible()
   assert page.evaluate("R.subscriptions===0 && R.rows===0")
   panel.get_by_role('button',name='Vincular notificaciones').click()
  expect(panel.locator('summary')).to_contain_text('activas en este dispositivo')
  assert page.evaluate("R.rows===1 && R.creates===1")
  page.evaluate("""async()=>{document.querySelector('#adminSection').hidden=true;await apPushBeforeSignOut();
    apPushAfterSignOut();document.querySelector('#adminSection').hidden=false;}""")
  expect(panel.locator('summary')).to_contain_text('activas en este dispositivo')
  assert page.evaluate("R.rows===1 && R.creates===2 && R.deleteCalls===1")
  panel.locator('summary').click()
  panel.get_by_role('button',name='Desactivar en este dispositivo').click()
  expect(panel.locator('[data-ap-push-status]')).to_contain_text('desactivadas en este dispositivo')
  assert page.evaluate("R.rows===0 && R.creates===2")
  print('PASS: missing registration repaired' if repair else 'PASS: no forced opt-in; re-login restores and opt-out stops')
  ctx.close()
 browser.close()
