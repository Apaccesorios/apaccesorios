"""Distinct public product aliases: synthetic public catalog, guest and client, no writes."""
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
const id='45226bb0-b4e7-4ce8-a42d-73ccd093e950';
const base='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/';
const item={id,name:'Bharara · King',category:'Perfumes',description:'King Eau de Parfum de prueba',sale_price:130000,available:true,image_url:base+'draft-910f0c04-59c2-5bb7-8e09-1a50bbad53b9-01.jpg'};
const other={...item,id:'cad21b7d-b374-49ed-a90b-971d810919c3',name:'Bharara King',description:'King Parfum de prueba',sale_price:150000,image_url:base+'draft-87530008-ef33-5aab-914d-6850ef961e2e-01.jpg'};
const soleil={...item,id:'1fb1b407-fb88-4937-818a-7ab7a56c29d2',name:'Bharara · King Soleil',sale_price:130000};
window.fx=[item,other,soleil];window.calls=[];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'00000000-0000-4000-8000-000000000001'}}}),onAuthStateChange:()=>({}),signOut:async()=>({})},
 from(name){let q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:{id:'00000000-0000-4000-8000-000000000002'}}),maybeSingle:async()=>({data:null}),then:(ok,bad)=>Promise.resolve({data:[]}).then(ok,bad)};return q;},
 rpc:async(n,a)=>{
  calls.push({n,a});
  if(n==='ap_public_catalogue_categories')return {data:[{category:'Perfumes'},{category:'Relojes'}]};
  if(n==='ap_public_catalogue_detail')return {data:fx.filter(x=>a.p_id===x.id)};
  if(n==='ap_public_catalogue')return {data:fx.filter(x=>a.p_ids.includes(x.id)).map(({available,...p})=>p)};
  if(n==='ap_public_catalogue_v2')return {data:fx.filter(x=>!a?.p_category||x.category===a.p_category)};
  if(n==='ap_public_catalogue_gallery')return {data:fx.filter(x=>x.id===a.p_id).map(x=>x.image_url)};
  return {data:[]}
 }
})};
"""
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqbsAAAAASUVORK5CYII=')
labels=[
 ('45226bb0-b4e7-4ce8-a42d-73ccd093e950','Bharara King con perfumero','130.000'),
 ('cad21b7d-b374-49ed-a90b-971d810919c3','Bharara King cofre de madera','150.000'),
 ('1fb1b407-fb88-4937-818a-7ab7a56c29d2','Bharara King Soleil','130.000')
]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/ap-audit-chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for w,theme in [(320,'dark'),(390,'light')]:
  c=b.new_context(viewport={'width':w,'height':844},service_workers='block',has_touch=True)
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/png',headers={'access-control-allow-origin':'*'},body=png) if '/storage/' in r.request.url else r.abort())
  pg=c.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.goto(f'http://127.0.0.1:{srv.server_port}')
  if theme=='light':pg.evaluate("document.body.classList.add('light')")
  guest=pg.locator('#apPremiumGuest')
  expect(guest.locator('.ap-premium-tile')).to_have_count(3)
  for pid,label,price in labels:
   expect(guest.get_by_role('button',name='Ver producto: '+label)).to_contain_text(price)
  pg.locator('#apPublicCatalogTab').click()
  for pid,label,price in labels:
   card=pg.locator('#apPublicResults article').filter(has=pg.get_by_role('button',name='Ver producto: '+label,exact=True))
   expect(card).to_contain_text(price)
   card.get_by_role('button',name='Ver producto: '+label,exact=True).click()
   detail=pg.locator('#apProductDetail')
   expect(detail.locator('.ap-detail-name')).to_have_text(label)
   expect(detail.locator('.ap-product-detail-price')).to_contain_text(price)
   assert pg.evaluate('calls.filter(x=>x.n==="ap_public_catalogue_detail").at(-1).a.p_id')==pid
   detail.locator('[data-close]').click()
   card.get_by_role('button',name='Compartir producto: '+label,exact=True).click()
   sheet=pg.locator('#apProductShareSheet')
   expect(sheet.locator('[data-card-image]')).to_be_visible(timeout=15000)
   href=sheet.locator('a[href^="https://wa.me/"]').get_attribute('href')
   from urllib.parse import unquote
   assert label in unquote(href) and pid in unquote(href) and price in unquote(href)
   sheet.locator('[data-close]').click()
   card.locator('.ap-catalog-add').click()
  pg.locator('#apPublicCartCount').click()
  for pid,label,price in labels:
   row=pg.locator('#apPublicCartRows [data-product-id="'+pid+'"]')
   expect(row).to_contain_text(label)
   expect(row).to_contain_text(price)
  pg.locator('#apPublicCart [data-ap-public-close]').click()
  pg.evaluate("showCustomer({full_name:'Cliente pruebas'},'00000000-0000-4000-8000-000000000001')")
  customer=pg.locator('#apPremiumCustomer')
  for pid,label,price in labels:expect(customer.get_by_role('button',name='Ver producto: '+label)).to_contain_text(price)
  pg.locator('.customer-bottom-nav [data-customer-view=catalog]').click()
  for pid,label,price in labels:
   card=pg.locator('#customerCatalog article').filter(has=pg.get_by_role('button',name='Ver producto: '+label,exact=True))
   expect(card).to_contain_text(price)
   card.locator('.ap-catalog-add').click()
  pg.locator('#customerCartFab').click()
  for pid,label,price in labels:expect(pg.locator('#cartItems [data-ap-cart-product="'+pid+'"]')).to_contain_text(label)
  assert pg.evaluate('fx.map(x=>x.name)')==['Bharara · King','Bharara King','Bharara · King Soleil']
  assert pg.evaluate("apCatalogDisplayName('9 A.M. · Presentación rosada')")=='9 AM'
  assert pg.evaluate("apCatalogDisplayName('9 P.M. · Presentación negra')")=='9 PM'
  assert pg.evaluate("apCatalogDisplayName('Emeer · Presentación dorada')")=='Emeer'
  assert pg.evaluate("apCatalogDisplayName('Cloud · Presentación azul')")=='Cloud azul'
  assert pg.evaluate("apCatalogDisplayName('Cloud · Presentación rosa')")=='Cloud rosa'
  assert not errors,errors
  print(f'PASS {w} {theme} labels guest/customer hero, catalog, exact IDs, photo share text, price and cart; original data untouched',flush=True)
  c.close()
 b.close()
