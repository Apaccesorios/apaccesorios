from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os

root=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*_):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
stub=r"""
const items=Array.from({length:60},(_,i)=>({id:'11111111-1111-4111-8111-'+String(i).padStart(12,'0'),name:'Prueba '+String(i).padStart(2,'0'),sale_price:90000,available:true,category:'Accesorios'}));
window.releaseCatalog=null;window.failFeed=true;window.calls=[];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({})},
 rpc:async(n,a={})=>{
  if(n==='ap_public_catalogue_v2'){
   calls.push(a.p_offset||0);
   if(a.p_offset===30)await new Promise(resolve=>window.releaseCatalog=resolve);
   return {data:items.slice(a.p_offset||0,(a.p_offset||0)+(a.p_limit||30))};
  }
  if(n==='apeople_obtener_publicaciones'){
   if(window.failFeed)return {error:{message:'Fixture: red no disponible'}};
   return {data:[{id:'22222222-2222-4222-8222-222222222222',product_id:items[1].id,product_name:'Reseña de prueba',total_comments:0,rating:5}]};
  }
  return {data:[]};
 }
})};
"""
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for width in (320,390,1024):
  c=b.new_context(viewport={'width':width,'height':850},service_workers='block')
  c.route('https://*.supabase.co/**',lambda r:r.abort())
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
  pg=c.new_page()
  pg.goto(f'http://127.0.0.1:{server.server_port}')
  expect(pg.locator('#apPublicCatalog')).to_be_visible()
  pg.evaluate("showCustomer({full_name:'Cliente prueba'},'11111111-1111-4111-8111-111111111111')")
  expect(pg.locator('#customerCatalog .customer-product').first).to_be_visible()
  expect(pg.locator('#customerMessage')).to_contain_text('Cargando el resto')
  pg.wait_for_function("typeof releaseCatalog==='function'")
  pg.locator('#customerSearch').fill('Prueba 59')
  expect(pg.locator('#customerCatalog')).to_contain_text('Buscando en el resto')
  pg.evaluate("releaseCatalog()")
  expect(pg.locator('#customerCatalog .customer-product')).to_have_count(1)
  expect(pg.locator('#customerCatalog .customer-product')).to_contain_text('Prueba 59')
  pg.evaluate("mostrarVistaCliente('apeople')")
  status=pg.locator('#apeopleCommunityMessage')
  retry=status.get_by_role('button',name='Reintentar')
  expect(retry).to_be_visible()
  pg.evaluate("window.failFeed=false")
  retry.click()
  feed=pg.locator('#apeopleFeed')
  expect(feed.get_by_text('Reseña de prueba',exact=True)).to_be_visible()
  pg.evaluate("window.failFeed=true;void cargarComunidadAPeople(true)")
  expect(status).to_contain_text('Conservamos')
  expect(feed.get_by_text('Reseña de prueba',exact=True)).to_be_visible()
  pg.evaluate("apeopleProductoFiltro='33333333-3333-4333-8333-333333333333';void cargarComunidadAPeople(true)")
  expect(retry).to_be_visible()
  expect(feed.get_by_text('Reseña de prueba',exact=True)).to_have_count(0)
  print('PASS',width,'registered first page, search completion, APeople retry and filter isolation')
  c.close()
 b.close()
