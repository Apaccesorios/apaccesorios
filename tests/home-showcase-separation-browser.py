"""Separated storefront Home and Catalog: guest and client, real UI navigation, synthetic data; no writes."""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os,base64
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*_):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=Path(__file__).resolve().parents[1]))
Thread(target=srv.serve_forever,daemon=True).start()
stub=r"""
const id='b636c3a7-195f-4763-9bdf-966ced4009ea';
const item={id,name:'Emeer · Presentación dorada',category:'Perfumes',description:'Descripción de prueba',sale_price:180000,available:true,image_url:'https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/ap-perfumes-dic22-emeer.jpg'};
const other={...item,id:'0f68255b-7feb-4836-b3a2-ac8028483a24',name:'Reloj de prueba',category:'Relojes',sale_price:80000};
window.fx=[item,other];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'00000000-0000-4000-8000-000000000001'}}}),onAuthStateChange:()=>({}),signOut:async()=>({})},
 from(name){let q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:{id:'00000000-0000-4000-8000-000000000002'}}),maybeSingle:async()=>({data:null}),then:(ok,bad)=>Promise.resolve({data:[]}).then(ok,bad)};return q;},
 rpc:async(n,a)=>{
  if(n==='ap_public_catalogue_categories')return {data:[{category:'Perfumes'},{category:'Relojes'}]};
  if(n==='ap_public_catalogue_detail')return {data:fx.filter(x=>a.p_id===x.id)};
  if(n==='ap_public_catalogue')return {data:fx.filter(x=>a.p_ids.includes(x.id)).map(({available,...p})=>p)};
  if(n==='ap_public_catalogue_v2')return {data:fx.filter(x=>!a?.p_category||x.category===a.p_category)};
  if(n==='ap_public_catalogue_gallery')return {data:[item.image_url]};
  return {data:[]}
 }
})};
"""
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqbsAAAAASUVORK5CYII=')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width,theme in [(320,'dark'),(390,'light'),(1024,'dark')]:
  c=b.new_context(viewport={'width':width,'height':844},service_workers='block')
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/png',body=png) if '/storage/' in r.request.url else r.abort())
  page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(f'http://127.0.0.1:{srv.server_port}')
  if theme=='light':page.evaluate("document.body.classList.add('light')")
  guest=page.locator('#apPremiumGuest')
  def check_guest(home):
   expect(guest).to_be_visible() if home else expect(guest).to_be_hidden()
   for selector in ['#apPublicTitle','#apPublicQuery','#apPublicCategory','#apPublicSort','#apPublicMessage','#apPublicResults']:
    expect(page.locator(selector)).to_be_hidden() if home else expect(page.locator(selector)).to_be_visible()
   expect(page.locator('#apPublicCartCount')).to_be_visible()
   expect(page.locator('#apGuestHelpEntry')).to_be_visible()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  expect(guest.locator('.ap-premium-tile')).to_have_count(2)
  check_guest(True)
  # Product detail can still open directly from the home novelty.
  guest.get_by_role('button',name='Ver producto: Emeer').click()
  expect(page.locator('#apProductDetail')).to_be_visible()
  page.locator('#apProductDetail [data-close]').click();check_guest(True)
  guest.get_by_role('button',name='Relojes',exact=True).click();check_guest(False)
  expect(page.locator('#apPublicCategory')).to_have_value('Relojes')
  expect(page.locator('#apPublicResults')).to_contain_text('Reloj de prueba')
  page.locator('#apAppBack').click();check_guest(True)
  guest.get_by_role('button',name='Ver todo',exact=True).click();check_guest(False)
  expect(page.locator('#apPublicCategory')).to_have_value('')
  expect(page.locator('#apPublicResults .ap-public-product')).to_have_count(2)
  page.locator('#apPremiumGuestHome').click();check_guest(True)
  page.locator('#apPublicCatalogTab').click();check_guest(False)
  expect(page.locator('#apPublicResults .ap-public-product')).to_have_count(2)
  page.locator('#apPremiumGuestHome').click()
  guest.locator('.ap-premium-explore').click();check_guest(False)
  page.locator('#apPublicCartCount').click();expect(page.locator('#apPublicCart')).to_be_visible()
  page.locator('#apPublicCart [data-ap-public-close]').click()
  page.evaluate("showCustomer({full_name:'Cliente pruebas'},'00000000-0000-4000-8000-000000000001')")
  customer=page.locator('#apPremiumCustomer')
  def check_client(home):
   expect(customer).to_be_visible() if home else expect(customer).to_be_hidden()
   for selector in ['#customerCatalogView .section-heading','#customerSearch','#customerCategory','#customerSort','#customerMessage','#customerCatalog']:
    expect(page.locator(selector)).to_be_hidden() if home else expect(page.locator(selector)).to_be_visible()
   expect(page.locator('#customerCartFab')).to_be_visible()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  expect(customer.locator('.ap-premium-tile')).to_have_count(2);check_client(True)
  customer.get_by_role('button',name='Relojes',exact=True).click();check_client(False)
  expect(page.locator('#customerCategory')).to_have_value('Relojes')
  expect(page.locator('#customerCatalog')).to_contain_text('Reloj de prueba')
  page.locator('#apAppBack').click();check_client(True)
  customer.locator('.ap-premium-all').click();check_client(False)
  expect(page.locator('#customerCatalog .customer-product')).to_have_count(2)
  page.locator('.customer-bottom-nav [data-customer-view=home]').click();check_client(True)
  page.locator('.customer-bottom-nav [data-customer-view=catalog]').click();check_client(False)
  assert not errors,errors
  print(f'PASS {width}/{theme}: Inicio vitrina only, Catálogo restores filters/cards, navigation/back and detail/cart intact',flush=True)
  c.close()
 b.close()
