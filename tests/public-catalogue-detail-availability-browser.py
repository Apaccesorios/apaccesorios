"""Detail uses a fresh exact availability flag, never cached catalog stock or a search approximation."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os,shutil
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*_):pass
root=Path(__file__).resolve().parents[1]
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=srv.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{srv.server_port}'
pid='11111111-1111-4111-8111-111111111111'
product=f"{{id:'{pid}', name:'Producto de prueba', sale_price:110000, category:'Perfumes', description:'Descripción', image_url:null, available:true}}"
stub=r"""
const item=PRODUCT;
window.fx={mode:'available',calls:[],addAvailable:true};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({}),getUser:async()=>({data:{user:{id:'33333333-3333-4333-8333-333333333333'}}})},
 from(){const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:{id:'33333333-3333-4333-8333-333333333333'}}),maybeSingle:async()=>({data:null}),then:(ok,bad)=>Promise.resolve({data:[]}).then(ok,bad)};return q;},
 rpc:async(name,args={})=>{
  fx.calls.push([name,args]);
  if(name==='ap_public_catalogue_detail'){
   if(args.p_id!==item.id)return {data:[]};
   if(fx.mode==='missing')return {error:{code:'PGRST202'}};
   if(fx.mode==='missingSql')return {error:{code:'42883'}};
   if(fx.mode==='timeout')return {error:{code:'57014'}};
   if(fx.mode==='empty')return {data:[]};
   if(fx.mode==='malformed')return {data:[{...item,available:'true'}]};
   return {data:[{...item,available:fx.mode==='available'}]};
  }
  // Legacy response has no availability; simulate even an unexpected boolean
  // to assert compatibility fallback never marks an item as available.
  if(name==='ap_public_catalogue')return {data:args.p_ids?.includes(item.id)?[item]:[]};
  if(name==='ap_public_catalogue_v2')return {data:args.p_query?[{...item,available:fx.addAvailable}]:[item]};
  if(name==='ap_public_catalogue_categories')return {data:[{category:'Perfumes'}]};
  return {data:[]};
 }
})};
""".replace('PRODUCT',product)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (320,390,1024):
  c=b.new_context(viewport={'width':width,'height':844},is_mobile=width<500,has_touch=width<500,service_workers='block')
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
  c.route('https://*.supabase.co/**',lambda r:r.abort())
  page=c.new_page();page.goto(base+'/?producto='+pid)
  detail=page.locator('#apProductDetail');badge=detail.locator('.ap-detail-availability');add=detail.locator('.ap-detail-add')
  expect(badge).to_have_text('Disponible');expect(add).to_be_enabled()
  assert page.evaluate("fx.calls.filter(x=>x[0]==='ap_public_catalogue_detail')")==[['ap_public_catalogue_detail',{'p_id':pid}]]
  assert page.evaluate("fx.calls.filter(x=>x[0]==='ap_public_catalogue').length")==0
  detail.locator('[data-close]').click();expect(detail).to_be_hidden()
  def open_mode(mode):
   page.evaluate("mode=>{fx.calls.length=0;fx.mode=mode;apProductShare.open('"+pid+"')}",mode)
  def calls(name):
   return page.evaluate("n=>fx.calls.filter(x=>x[0]===n)",name)
  def close():
   detail.locator('[data-close]').click();expect(detail).to_be_hidden()
  for mode in ('sold','available','malformed','missing','missingSql'):
   open_mode(mode)
   expect(badge).to_have_text({'sold':'Agotado','available':'Disponible'}.get(mode,'Confirma disponibilidad al agregar'))
   assert len(calls('ap_public_catalogue_detail'))==1
   assert len(calls('ap_public_catalogue'))==(1 if mode in ('missing','missingSql') else 0),mode
   if mode=='sold':expect(add).to_be_disabled();expect(add).to_have_text('Agotado')
   else:expect(add).to_be_enabled()
   close()
  for mode,msg in [('empty','Este producto ya no está disponible en el catálogo.'),('timeout','No pudimos cargar la ficha.')]:
   open_mode(mode);expect(detail.locator('[role=status]')).to_contain_text(msg)
   expect(badge).to_have_count(0);assert len(calls('ap_public_catalogue'))==0
   close()
  open_mode('available')
  expect(badge).to_have_text('Disponible')
  page.evaluate('fx.addAvailable=false')
  add.click();expect(badge).to_have_text('Agotado');expect(add).to_be_disabled()
  assert page.evaluate('apPublicCatalog.getCart().length')==0
  close()
  page.evaluate("showCustomer({full_name:'Cliente prueba'},'33333333-3333-4333-8333-333333333333')")
  open_mode('sold');expect(badge).to_have_text('Agotado');expect(add).to_be_disabled();close()
  c.close();print('PASS',width,'one exact RPC, fresh bool, missing-only fallback, unknown/error/empty, stock recheck, guest/customer',flush=True)
 b.close()
