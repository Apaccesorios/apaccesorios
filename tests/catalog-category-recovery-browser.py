import os
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright,expect
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*_):pass
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=Path(__file__).resolve().parents[1]))
Thread(target=s.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(s.server_port)
stub="""window.categoryOK=false; window.catalogOK=true;
const item={id:'11111111-1111-4111-8111-111111111111',name:'Audífonos de prueba',sale_price:90000,available:true,category:'Accesorios'};
window.supabase={createClient:()=>({
  auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({})},
  rpc:async(name,args)=>name==='ap_public_catalogue_categories'?
    (categoryOK?{data:[{category:'Accesorios'}]}:{error:{message:'Temporalmente no disponible'}}):
    (name==='ap_public_catalogue_v2'&&!catalogOK?{error:{message:'Temporalmente no disponible'}}:{data:[item]})
})};"""
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','chromium'),args=['--no-sandbox'])
 for width in (320,390,1024):
  c=b.new_context(viewport={'width':width,'height':700},service_workers='block')
  c.route('https://*.supabase.co/**',lambda r:r.abort())
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
  pg=c.new_page();pg.goto(url)
  catalog=pg.locator('#apPublicResults article')
  expect(catalog).to_have_count(1)
  expect(pg.locator('#apPublicCategory option')).to_have_count(1)
  expect(pg.locator('#apPublicCategory')).to_be_disabled()
  expect(pg.get_by_role('button',name='Reintentar categorías')).to_be_visible()
  pg.evaluate('categoryOK=true;catalogOK=false')
  pg.locator('#apPublicSort').select_option('price_desc')
  retry=pg.locator('#apPublicMessage').get_by_role('button',name='Reintentar')
  expect(retry).to_be_visible()
  pg.evaluate('catalogOK=true')
  retry.click()
  expect(catalog).to_have_count(1)
  expect(pg.locator('#apPublicCategory option')).to_have_count(2)
  expect(pg.locator('#apPublicCategory')).to_be_enabled()
  expect(pg.locator('#apPublicCategoryStatus')).to_be_hidden()
  print('PASS',width,'reintento recupera productos y categorías',flush=True)
  c.close()
 b.close()
