from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os
root=Path(__file__).resolve().parents[1]
class Server(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Server,directory=str(root)))
Thread(target=srv.serve_forever,daemon=True).start()
stub=r"""
const id='00000000-0000-4000-8000-000000000011';
window.calls=[];
const row={id,customer_id:id,customers:{full_name:'Cliente sintético'},requested_limit:100000,status:'pending',created_at:'2026-12-21'};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id}}}),onAuthStateChange:()=>({})},
 from(n){const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),single:async()=>({data:n==='customers'?{id}:null}),then:(ok,bad)=>Promise.resolve({data:n==='credit_applications'&&!window.viewCustomer?[row]:[]}).then(ok,bad)};return q;},
 rpc:async(n,args)=>{
   if(n==='admin_revisar_solicitud_credito'){
    calls.push(args);
    return {data:{success:true}};
   }
   return {data:[]};
 }
})};
"""
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for w in (320,390,1024):
  c=b.new_context(viewport={'width':w,'height':850},service_workers='block')
  c.route('https://*.supabase.co/**',lambda r:r.abort())
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
  page=c.new_page()
  page.goto(f'http://127.0.0.1:{srv.server_port}')
  expect(page.locator('#apPublicCatalog')).to_be_visible()
  page.evaluate("showAdmin();mostrarVistaAdmin('credits');")
  box=page.locator('#adminCreditApplications')
  a=box.get_by_role('spinbutton',name='Cupo que deseas aprobar')
  expect(a).to_have_value('200000')
  expect(box).to_contain_text('Mínimo')
  messages=[]
  page.on('dialog',lambda d:(messages.append(d.message),d.accept()))
  a.fill('199999')
  box.get_by_role('button',name='Aprobar solicitud').click()
  assert len(messages)==1 and '200.000' in messages[0]
  assert page.evaluate('calls.length')==0
  a.fill('275000')
  box.get_by_role('button',name='Aprobar solicitud').click()
  assert any('275.000' in m for m in messages)
  assert page.evaluate('calls[0].p_approved_limit')==275000
  page.evaluate("window.viewCustomer=true;showCustomer({full_name:'Cliente sintético'},'00000000-0000-4000-8000-000000000011');")
  page.locator('[data-customer-view="credits"]').click()
  expect(page.locator('#customerCreditsView')).to_contain_text('sujeto a aprobación')
  expect(page.locator('#customerCreditsView')).to_contain_text('200.000')
  print('OK',w,'draft defaults to $200,000, rejects less, sends edited amount, correct customer copy')
  c.close()
 b.close()
