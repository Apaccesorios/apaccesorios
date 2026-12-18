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
const customer='00000000-0000-4000-8000-000000000011';
window.manualCalls=[];
window.account={approved_limit:100000,used_balance:40000,available_balance:60000,account_status:'active'};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:window.viewCustomer?{id:customer}:null}}),onAuthStateChange:()=>({})},
 from(n){const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,maybeSingle:async()=>({data:n==='credit_accounts'?account:null}),single:async()=>({data:n==='customers'?{id:customer}:null}),then:(ok,bad)=>Promise.resolve({data:[]}).then(ok,bad)};return q;},
 rpc:async(n,args)=>{
   if(n==='ap_admin_establecer_cupo_manual'){
    manualCalls.push(args);
    account={...account,approved_limit:account.used_balance+args.p_available,available_balance:args.p_available};
    return {data:{...account,account_id:customer,changed:true}};
   }
   return {data:[]};
 }
})};
"""
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for w in (320,390,1024):
  c=b.new_context(viewport={'width':w,'height':568 if w==320 else 850},service_workers='block')
  c.route('https://*.supabase.co/**',lambda r:r.abort())
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
  page=c.new_page()
  page.goto(f'http://127.0.0.1:{srv.server_port}')
  expect(page.locator('#apPublicCatalog')).to_be_visible()
  page.evaluate("""showAdmin();mostrarVistaAdmin('customers');adminCustomers=[{
   id:'00000000-0000-4000-8000-000000000011',full_name:'Cliente sintético'}];abrirFichaCliente(adminCustomers[0].id);""")
  page.locator('[data-customer-tab="credits"]').click()
  box=page.locator('[data-ap-manual-credit]')
  box.get_by_text('Asignar cupo manual').click()
  expect(box).to_contain_text('60.000')
  box.locator('#apManualAvailable').fill('50000')
  box.locator('#apManualReason').fill('Cliente conocido')
  confirm=box.get_by_role('button',name='Confirmar cupo manual')
  expect(confirm).to_be_disabled()
  box.locator('#apManualAvailable').fill('100000')
  expect(confirm).to_be_enabled()
  expect(box).to_contain_text('140.000')
  page.once('dialog',lambda d:d.dismiss())
  confirm.click()
  assert page.evaluate('manualCalls.length')==0
  page.once('dialog',lambda d:d.accept())
  confirm.click()
  expect(box.get_by_role('status')).to_contain_text('quedó registrado')
  assert page.evaluate('manualCalls[0].p_available')==100000
  assert page.evaluate('manualCalls[0].p_customer_id').endswith('011')
  page.evaluate("showLogin('',true)")
  expect(box).to_be_hidden()
  page.evaluate("window.viewCustomer=true;showCustomer({full_name:'Cliente de prueba'},'00000000-0000-4000-8000-000000000011');")
  page.locator('[data-customer-view="apeople"]').click()
  page.locator('[data-customer-view="credits"]').click()
  credit=page.locator('#customerCreditsView')
  expect(credit).to_contain_text('No necesitas enviar otra solicitud')
  expect(credit.locator('#creditApplicationForm')).to_have_count(0)
  bar=page.locator('.topbar').bounding_box()
  title=credit.get_by_role('heading',name='Mis créditos').bounding_box()
  assert title['y']>=max(0,bar['y']+bar['height']) and title['y']+title['height']+150<=(568 if w==320 else 850)-47,(bar,title)
  print('OK',w,'manual credit opens in customer profile, confirms, does not reduce, returns admin controls only')
  c.close()
 b.close()
