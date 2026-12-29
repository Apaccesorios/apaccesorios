from pathlib import Path
import shutil
from playwright.sync_api import sync_playwright,expect
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import os,threading
class H(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
os.chdir(Path(__file__).resolve().parents[1])
http=ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=http.serve_forever,daemon=True).start()
URL='http://127.0.0.1:'+str(http.server_port)
VENDOR="""window.catalogCalls=[];
const products=Array.from({length:42},(_,i)=>({id:'11111111-1111-4111-8111-'+String(i).padStart(12,'0'),name:'Producto '+String(i).padStart(2,'0'),description:'Protección',category:i%2?'Gafas':'Audio',sale_price:2000+((i*31)%50),available:i%3!==0}));
window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({}),getUser:async()=>({data:{user:null}})},rpc:async(n,o={})=>{
 if(n==='ap_public_catalogue_categories')return {data:[{category:'Audio'},{category:'Gafas'}]};
 if(n!=='ap_public_catalogue_v2')return {data:[]};
 window.catalogCalls.push(o);
 let data=products.filter(p=>(!o.p_query||[p.name,p.description,p.category].join(' ').toLowerCase().includes(o.p_query.toLowerCase()))&&(!o.p_category||o.p_category===p.category)&&(!o.p_available_only||p.available));
 const k=o.p_sort;
 data.sort((a,b)=>k==='name_desc'?b.name.localeCompare(a.name):k==='price_asc'?a.sale_price-b.sale_price||a.name.localeCompare(b.name):k==='price_desc'?b.sale_price-a.sale_price||a.name.localeCompare(b.name):a.name.localeCompare(b.name));
 return {data:data.slice(o.p_offset||0,(o.p_offset||0)+(o.p_limit||30))};}})};
"""
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('AP_CHROME') or shutil.which('chromium'),args=['--no-sandbox','--disable-gpu'])
 for w in (320,390,1024):
  c=b.new_context(viewport={'width':w,'height':844},service_workers='block')
  pg=c.new_page();pg.set_default_timeout(5000)
  pg.route('https://*.supabase.co/**',lambda route:route.abort())
  pg.route('**/vendor/supabase-*.js*',lambda route:route.fulfill(content_type='text/javascript',body=VENDOR))
  pg.goto(URL)
  def aligned(selector):
   tools=pg.locator(selector).locator('input,select')
   expect(tools).to_have_count(3)
   boxes=[e.bounding_box() for e in tools.all()]
   assert max(i['y'] for i in boxes)-min(i['y'] for i in boxes)<1
   assert all(i['height']>=44 and i['x']+i['width']<=w for i in boxes)
   assert pg.locator(selector).evaluate('e=>e.scrollWidth<=e.clientWidth')
  expect(pg.locator("#apPublicCatalog")).to_be_visible()
  public=pg.locator('#apPublicResults .ap-public-product')
  expect(public.first.locator('h3')).to_have_text('Producto 00')
  expect(public.first.get_by_role('button',name='Agotado')).to_be_disabled()
  pg.locator('#apPublicSort').select_option('name_desc')
  expect(public.first.locator('h3')).to_have_text('Producto 41')
  pg.locator('#apPublicMore').click()
  expect(public).to_have_count(42)
  assert pg.evaluate('catalogCalls.at(-1).p_offset')==30
  pg.locator('#apPublicSort').select_option('price_asc')
  expect(public.first.locator('h3')).to_have_text('Producto 00')
  pg.locator('#apPublicSort').select_option('price_desc')
  expect(public.first.locator('h3')).not_to_have_text('Producto 00')
  pg.locator('#apPublicCategory').select_option('Gafas')
  pg.locator('#apPublicQuery').fill('Producto')
  expect(pg.locator('#apPublicAvailable')).to_have_count(0)
  expect(public).to_have_count(21)
  assert public.get_by_role('button',name='Agotado').count()==7
  aligned('.ap-public-controls')
  q=pg.locator('#apPublicQuery')
  q.fill('imposible abcdef')
  expect(pg.locator('#apPublicMessage')).to_have_text('No encontramos productos con esos filtros.')
  reset=pg.get_by_role('button',name='Limpiar filtros',exact=True)
  expect(reset).to_be_visible()
  assert reset.bounding_box()['height']>=44
  reset.click()
  expect(pg.locator('#apPublicMessage')).to_be_focused()
  expect(q).to_have_value('')
  expect(pg.locator('#apPublicCategory')).to_have_value('')
  expect(pg.locator('#apPublicSort')).to_have_value('name_asc')
  # The separate home carousel intentionally fetches only available products.
  # Normal catalogue browsing must continue to include sold-out products.
  assert pg.evaluate("let browse=catalogCalls.filter(c=>Object.hasOwn(c,'p_query'));browse.length>0&&browse.every(c=>!c.p_available_only)")
  expect(public).to_have_count(30)
  expect(reset).to_be_hidden()
  q.fill('Producto 09')
  expect(pg.locator('#apPublicMessage')).to_have_text('Mostrando 1 producto.')
  expect(public).to_have_count(1)
  pg.evaluate("showCustomer({full_name:'Prueba'},'11111111-1111-4111-8111-111111111111')")
  registered=pg.locator('#customerCatalog .customer-product')
  expect(registered.first.locator('h3')).to_have_text('Producto 00')
  expect(registered.first.get_by_role('button',name='Agotado')).to_be_disabled()
  pg.locator('#customerSort').select_option('name_desc')
  expect(registered.first.locator('h3')).to_have_text('Producto 41')
  pg.locator('#customerSort').select_option('price_asc')
  expect(registered.first.locator('h3')).to_have_text('Producto 00')
  pg.locator('#customerSort').select_option('price_desc')
  expect(registered.first.locator('h3')).not_to_have_text('Producto 00')
  pg.locator('#customerCategory').select_option('Gafas')
  pg.locator('#customerSearch').fill('Proteccion')
  expect(pg.locator('#customerAvailable')).to_have_count(0)
  pg.locator('#customerCatalog').get_by_role('button',name='Ver más productos').evaluate("b=>b.click()")
  expect(registered).to_have_count(21)
  assert registered.get_by_role('button',name='Agotado').count()==7
  aligned('#customerCatalogView .customer-toolbar')
  print('PASS',w,'guest + registered search/category/sort, availability, responsive controls')
  c.close()
 b.close()
