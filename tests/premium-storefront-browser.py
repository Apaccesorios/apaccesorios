"""Premium storefront: synthetic catalog, five-button navigation, real detail routes; no writes."""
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
 for w in [320,390,430,1024]:
  c=b.new_context(viewport={'width':w,'height':844},service_workers='block',has_touch=w<500)
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/png',body=png) if '/storage/' in r.request.url else r.abort())
  page=c.new_page();page.set_default_timeout(6500);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(f'http://127.0.0.1:{srv.server_port}')
  guest=page.locator('#apPremiumGuest');expect(guest).to_be_visible()
  expect(guest.locator('.ap-premium-tile')).to_have_count(2)
  expect(guest.get_by_role('button',name='Ver producto: Emeer')).to_contain_text('180.000')
  expect(page.locator('.ap-public-bottom button')).to_have_count(5)
  for theme in ['dark','light']:
   page.evaluate("(theme)=>{document.body.classList.toggle('light',theme==='light')}",theme)
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(w,theme)
  guest.get_by_role('button',name='Ver producto: Emeer').click()
  expect(page.locator('#apProductDetail')).to_be_visible();expect(page.locator('#apProductDetail h2')).to_contain_text('Emeer')
  page.locator('#apProductDetail [data-close]').click()
  guest.get_by_role('button',name='Relojes',exact=True).click()
  expect(guest).to_be_hidden();expect(page.locator('#apPublicCategory')).to_have_value('Relojes')
  expect(page.locator('#apPublicResults .ap-public-product')).to_have_count(1)
  page.locator('#apPremiumGuestHome').click();expect(guest).to_be_visible()
  # The new hero CTA opens the current category; Todos still resets the filter.
  guest.get_by_role('button',name='Mostrar Perfumes (1 de 2)').click()
  guest.get_by_role('button',name='Ver perfumes').click()
  expect(guest).to_be_hidden();expect(page.locator('#apPublicCategory')).to_have_value('Perfumes')
  page.locator('#apPremiumGuestHome').click();expect(guest).to_be_visible()
  guest.get_by_role('button',name='Todos',exact=True).click()
  expect(guest).to_be_hidden();expect(page.locator('#apPublicCategory')).to_have_value('')
  page.locator('#apPublicCartCount').click();expect(page.locator('#apPublicCart')).to_be_visible();page.locator('#apPublicCart [data-ap-public-close]').click()
  page.evaluate("showCustomer({full_name:'Cliente pruebas'},'00000000-0000-4000-8000-000000000001')")
  customer=page.locator('#apPremiumCustomer');expect(customer).to_be_visible()
  expect(customer.locator('.ap-premium-tile')).to_have_count(2)
  expect(page.locator('.customer-bottom-nav button:not([hidden])')).to_have_count(5)
  community=page.locator('#customerAPeopleTab')
  expect(community).to_be_visible()
  assert page.locator('.customer-bottom-nav button:not([hidden])').nth(2).get_attribute('id')=='customerAPeopleTab'
  for theme in ['dark','light']:
   page.evaluate("(theme)=>document.body.classList.toggle('light',theme==='light')",theme)
   expect(community.locator('.ap-people-monogram')).to_have_css('width','30px')
   expect(community.locator('.ap-people-letter-a')).to_have_css('fill','rgb(255, 245, 217)')
   expect(community.locator('.ap-people-letter-p')).to_have_css('fill','rgb(251, 189, 62)')
  community.click();expect(page.locator('#customerAPeopleView')).to_be_visible()
  expect(community.locator('.ap-people-monogram')).to_be_visible()
  page.locator('.customer-bottom-nav [data-customer-view=home]').click()
  expect(customer).to_be_visible()

  expect(page.locator('#customerAccountView')).to_be_hidden()
  page.locator('.customer-bottom-nav [data-customer-view=account]').click()
  expect(page.locator('#customerAccountView')).to_be_visible();expect(page.locator('#customerCreditSummary')).to_be_visible()
  for selector in ['#apSuggestionCustomerOpen','#apReferralsCustomer','#apProfileOpen','#customerLogoutBtn','#customerAccountView [data-customer-view=credits]']:
   expect(page.locator(selector)).to_be_visible()
  page.locator('#customerAccountView [data-customer-view=credits]').click();expect(page.locator('#customerCreditsView')).to_be_visible()
  page.locator('.customer-bottom-nav [data-customer-view=home]').click();expect(customer).to_be_visible()
  page.locator('.customer-bottom-nav [data-customer-view=catalog]').click();expect(customer).to_be_hidden()
  expect(page.locator('#customerCatalog .customer-product')).to_have_count(2)
  page.locator('.customer-bottom-nav [data-customer-view=orders]').click();expect(page.locator('#customerOrdersView')).to_be_visible()
  page.evaluate('showAdmin()');expect(page.locator('#adminSection')).to_be_visible();expect(customer).to_be_hidden()
  admin_community=page.locator('#adminAPeopleBtn')
  expect(admin_community).to_be_visible()
  assert page.locator('#adminBottomNav button:not([hidden])').nth(2).get_attribute('id')=='adminAPeopleBtn'
  for theme in ['dark','light']:
   page.evaluate("(theme)=>document.body.classList.toggle('light',theme==='light')",theme)
   expect(admin_community.locator('.ap-people-monogram')).to_have_css('width','30px')
   expect(admin_community.locator('.ap-people-letter-a')).to_have_css('fill','rgb(23, 23, 23)' if theme=='light' else 'rgb(255, 245, 217)')
   expect(admin_community.locator('.ap-people-letter-p')).to_have_css('fill','rgb(149, 104, 30)' if theme=='light' else 'rgb(251, 189, 62)')
  admin_community.click();expect(page.locator('#adminAPeopleView')).to_be_visible()
  expect(admin_community.locator('.ap-people-monogram')).to_be_visible()

  assert not errors,errors
  print('PASS',w,'guest storefront, product detail, category, cart, customer 5 tabs, account and credits, orders, admin isolation',flush=True)
  c.close()
 b.close()
