from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright, expect
import base64, os, shutil
from PIL import Image
from io import BytesIO
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(Path(__file__).resolve().parents[1])))
Thread(target=srv.serve_forever,daemon=True).start()
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqbsAAAAASUVORK5CYII=')
photo=BytesIO()
Image.new('RGB',(1200,900),'#95763a').save(photo,format='PNG')
png=photo.getvalue()
stub=r"""
const base='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const product=(idx,name)=>({id:id(idx),name,category:'Accesorios',description:'Prueba',sale_price:80000,purchase_price:60000,stock:13,image_url:base+id(idx*10)+'.png',is_active:true});
window.T={calls:[],uploads:[],products:[product(1,'Producto de prueba'),product(2,'Foto única')],fail:false};
const photos = item=>[item.image_url, ...(item.id===id(1)?[base+id(11)+'.png',base+id(12)+'.png']:[])];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:id(99)}}}),onAuthStateChange:()=>({})},
 from(name){const q={select:()=>q,order:()=>q,eq:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),single:async()=>({data:{id:id(99)}}),then:(resolve,reject)=>Promise.resolve({data:name==='catalogo_clientes'?T.products:[]}).then(resolve,reject)};return q},
 channel(){const c={on:()=>c,subscribe:()=>c};return c},
 rpc:async(fn,args)=>{
   if(fn==='ap_public_catalogue_v2')return {data:T.products.map(p=>({...p,available:true}))};
   T.calls.push({fn,args});
   if(fn==='admin_obtener_productos')return {data:T.products};
   if(fn==='ap_product_galleries')return {data:T.products.filter(p=>args.p_product_ids.includes(p.id)).map(p=>({product_id:p.id,image_urls:photos(p)}))};
   if(fn==='ap_product_gallery')return T.fail?{error:{message:'Temporal'}}:{data:photos(T.products[0])};
   if(fn==='admin_guardar_producto_galeria')return {data:id(77)};
   return {data:null};
 },
 storage:{from:()=>({upload:async(name,file)=>{T.uploads.push([name,file.name]);return {data:{path:name}}},getPublicUrl:name=>({data:{publicUrl:base+name}})})}
})};
"""
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
 for w,theme in [(320,'dark'),(390,'light'),(1024,'dark')]:
  ctx=b.new_context(viewport={'width':w,'height':800},is_mobile=w<600,has_touch=w<600,service_workers='block')
  ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  ctx.route('https://*.supabase.co/**',lambda r:r.fulfill(status=503,body='{}',headers={'access-control-allow-origin':'*'}))
  pg=ctx.new_page();pg.set_default_timeout(6200)
  pg.goto(f'http://127.0.0.1:{srv.server_port}')
  pg.wait_for_function("typeof showCustomer==='function' && typeof apPublicCatalog==='object'")
  pg.evaluate("(theme)=>document.body.classList.toggle('light',theme==='light')",theme)
  def activate(target):
   if w<600:target.tap()
   else:target.click()
  def outside():
   if w<600:pg.touchscreen.tap(w/2, all_y)
   else:pg.mouse.click(w/2,all_y)
  all_y=7
  guest_fab=pg.get_by_role('button',name='Abrir Ayuda AP',exact=True)
  guest_cart=pg.locator('#apPublicCartCount')
  expect(guest_fab).to_be_visible()
  l,r=guest_fab.bounding_box(),guest_cart.bounding_box()
  assert abs(l['y']-r['y'])<=1 and l['width']==r['width']
  activate(guest_fab)
  faq=pg.get_by_role('dialog',name='Ayuda AP',exact=True)
  expect(faq.get_by_role('button',name='1. Comprar sin cuenta',exact=True)).to_be_visible()
  faq.get_by_role('textbox',name='Escribir número de opción').fill('2')
  activate(faq.get_by_role('button',name='Enviar',exact=True))
  expect(faq.get_by_text('Si eliges transferencia',exact=False)).to_be_visible()
  faq.get_by_role('textbox').fill('0')
  activate(faq.get_by_role('button',name='Enviar',exact=True))
  expect(faq.get_by_role('button',name='5. Crédito',exact=True)).to_be_visible()
  outside();expect(faq).to_be_hidden()
  activate(guest_fab)
  activate(faq.get_by_role('button',name='4. Seguimiento o ayuda con un pedido',exact=True))
  activate(faq.get_by_role('button',name='Abrir Mis pedidos'))
  existing=pg.locator('#apGuestCheckout')
  expect(existing).to_be_visible()
  expect(faq).to_be_hidden()
  expect(existing.get_by_text('Mis pedidos sin cuenta',exact=True)).to_be_visible()
  outside();expect(existing).to_be_hidden()
  pg.locator('#apPublicResults article').first.get_by_role('button',name='Agregar',exact=True).click()
  activate(guest_cart)
  cart=pg.locator('#apPublicCart')
  expect(cart.locator('#apPublicCartRows')).to_contain_text('Producto de prueba')
  if w>=600:
   rect=cart.locator('#apPublicCartPanel').bounding_box()
   pg.mouse.move(w/2,rect['y']+36);pg.mouse.down();pg.mouse.move(w/2,all_y,steps=5);pg.mouse.up()
   expect(cart).to_be_visible()
  # A topmost dialog closes, the parent one stays open.
  pg.evaluate("""() => {
    const d=document.createElement('dialog');d.id='stackTest';d.textContent='Confirmación de prueba';document.body.append(d);d.showModal();
  }""")
  dialog=pg.locator('#stackTest')
  expect(dialog).to_be_visible()
  outside();expect(dialog).to_be_hidden()
  expect(cart).to_be_visible()
  # Escape-cancellation protections are honored for backdrop dismissal.
  pg.evaluate("""() => {
    const d=document.createElement('dialog');d.id='busyTest';d.textContent='Acción en curso';
    d.addEventListener('cancel',e=>{if(!d.dataset.done)e.preventDefault()});
    document.body.append(d);d.showModal();
  }""")
  expect(pg.locator('#busyTest')).to_be_visible()
  outside();expect(pg.locator('#busyTest')).to_be_visible()
  pg.evaluate("document.querySelector('#busyTest').dataset.done='1'")
  outside();expect(pg.locator('#busyTest')).to_be_hidden()
  expect(cart).to_be_visible()
  outside();expect(cart).to_be_hidden()
  activate(guest_cart);expect(cart.locator('#apPublicCartRows')).to_contain_text('Producto de prueba')
  outside();expect(cart).to_be_hidden()
  pg.evaluate("showCustomer({full_name:'Cliente de prueba'})")
  expect(guest_fab).to_be_hidden()
  customer_cart=pg.locator('#customerCartFab')
  pg.locator('#customerCatalog article').filter(has_text='Producto de prueba').first.get_by_role('button',name='Agregar al carrito').click()
  activate(customer_cart);registered=pg.locator('#customerCartModal');expect(registered).to_be_visible()
  pg.evaluate('enviandoPedido=true')
  outside();expect(registered).to_be_visible()
  pg.evaluate('enviandoPedido=false')
  outside();expect(registered).to_be_hidden()
  activate(customer_cart);expect(registered).to_contain_text('Producto de prueba')
  outside();expect(registered).to_be_hidden()
  print('OK',w,theme,'guest FAQ, cart persists, stacked modals, guest orders, guarded submission',flush=True)
  ctx.close()
 b.close()

