"""Cart 5/6/7 animation invariants; synthetic products/roles, no writes."""
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright, expect
import os, shutil

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(Path(__file__).resolve().parents[1])))
Thread(target=srv.serve_forever,daemon=True).start()
png='<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#a67b32"/></svg>'
stub=r"""
const base='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const product=(idx,name,description,category,price,available=true,photo=true)=>({id:id(idx),name,category,description,sale_price:price,image_url:photo?base+id(idx*10)+'.png':null,available});
window.T={calls:[],products:[
 product(1,'AirPods Serie 3 con estuche inalámbrico, descripción muy larga como en el catálogo','Compatible con iPhone y Android','Tecnología',180000),
 product(2,'Bolso pequeño','Manos libres pequeño','Accesorios',90000),
 product(3,'Lentes Dama Colores Variados','Lentes rectangulares.','Lentes',40000,false),
 product(4,'Perfume sin fotografía','Perfume con estuche.','Perfumes',110000,true,false),
 ]};
const photos=item=>item.image_url?[item.image_url,...(item.id===id(1)?[base+id(11)+'.png',base+id(12)+'.png']:[])]:[];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:id(99)}}}),onAuthStateChange:()=>({})},
 from(name){const q={select:()=>q,order:()=>q,eq:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),single:async()=>({data:{id:id(99)}}),then:(resolve,reject)=>Promise.resolve({data:[]}).then(resolve,reject)};return q},
 channel(){const c={on:()=>c,subscribe:()=>c};return c},
 rpc:async(fn,args={})=>{
   T.calls.push([fn,args]);
   if(fn==='ap_public_catalogue_categories')return {data:T.products.map(p=>({category:p.category}))};
   if(fn==='ap_public_catalogue_v2')return {data:T.products.filter(p=>(!args.p_category||p.category===args.p_category)&&(!args.p_query||[p.name,p.description].join(' ').includes(args.p_query))&&(!args.p_available_only||p.available))};
   if(fn==='ap_public_catalogue')return {data:T.products.filter(p=>args.p_ids?.includes(p.id))};
   if(fn==='ap_product_galleries')return {data:T.products.filter(p=>args.p_product_ids.includes(p.id)).map(p=>({product_id:p.id,image_urls:photos(p)}))};
   if(fn==='ap_product_gallery'||fn==='ap_public_catalogue_gallery')return {data:photos(T.products.find(p=>p.id===args.p_id)||T.products[0])};
   return {data:[]};
 },
 storage:{from:()=>({getPublicUrl:name=>({data:{publicUrl:base+name}})})}
})};
"""
observer=r"""(() => {
 const native=Element.prototype.animate;
 window.cartMotionRecords=[];
 Element.prototype.animate=function(frames,options){
   const animation=native.call(this,frames,options);
   const kind=this.hasAttribute('data-ap-cart-quantity')?'quantity':
     ['cartItems','apPublicCartRows'].includes(this.id)?'removed':
     ['customerCartPanel','apPublicCartPanel'].includes(this.id)?'open':null;
   if(kind){
      const row={kind,target:this.id||'number',value:this.textContent,duration:options.duration,cancelled:false};
      cartMotionRecords.push(row);
      const cancel=animation.cancel.bind(animation);
      animation.cancel=()=>{row.cancelled=true;return cancel();};
   }
   return animation;
 };
})();"""
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width,shade,reduced in [(320,'dark',False),(390,'light',False),(390,'dark',True)]:
  c=b.new_context(viewport={'width':width,'height':844},service_workers='block',has_touch=True,reduced_motion='reduce' if reduced else 'no-preference')
  c.add_init_script(observer)
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/svg+xml',body=png) if '/storage/' in r.request.url else r.abort())
  page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(f'http://127.0.0.1:{srv.server_port}')
  if shade=='light':page.evaluate("document.body.classList.add('light')")
  def records(kind):
   return page.evaluate('kind=>cartMotionRecords.filter(r=>r.kind===kind)',kind)
  def count(kind,n):assert len(records(kind))==(0 if reduced else n),records(kind)
  def reset():page.evaluate('cartMotionRecords.length=0')
  page.locator('#apPublicCatalogTab').click()
  card=page.locator('#apPublicResults .ap-public-product').filter(has_text='AirPods')
  card.get_by_role('button',name='Agregar',exact=True).click()
  page.locator('#apPublicCartCount').click()
  guest=page.locator('#apPublicCart')
  expect(guest).to_be_visible();count('open',1)
  plus=guest.locator('[data-more]')
  minus=guest.locator('[data-less]')
  number=guest.locator('[data-ap-cart-quantity]')
  reset()
  plus.click();expect(number).to_have_text('2');count('quantity',1)
  assert page.evaluate("document.querySelector('#apPublicCartBadge').textContent")=='2'
  # Execute rapidly in the same JS turn; replaced controls and totals update
  # synchronously while each prior animation is cancelled.
  page.evaluate("""() => {
    document.querySelector('#apPublicCartRows [data-more]').click();
    document.querySelector('#apPublicCartRows [data-less]').click();
  }""")
  expect(number).to_have_text('2');count('quantity',3)
  assert all(r['cancelled'] for r in records('quantity')[-2:-1]),records('quantity')
  reset()
  page.evaluate("""() => {
   for(let i=0;i<18;i++)document.querySelector('#apPublicCartRows [data-more]').click();
   document.querySelector('#apPublicCartRows [data-more]').click();
  }""")
  expect(number).to_have_text('20');expect(plus).to_be_disabled();count('quantity',18)
  page.evaluate("""() => {
   for(let i=0;i<19;i++)document.querySelector('#apPublicCartRows [data-less]').click();
  }""")
  expect(number).to_have_text('1')
  reset();minus.focus();minus.click()
  expect(guest.locator('[data-product-id]')).to_have_count(0)
  expect(page.locator('#apPublicCartBadge')).to_have_text('0')
  expect(page.locator('#apGuestBeginCheckout')).to_be_disabled()
  count('removed',1);count('quantity',0)
  expect(guest.get_by_role('button',name='Seguir explorando')).to_be_focused()
  # Close/reopen is never blocked by feedback; no replay while already open.
  guest.get_by_role('button',name='Seguir explorando').click();expect(guest).to_be_hidden()
  reset();page.locator('#apPublicCartCount').click();expect(guest).to_be_visible()
  page.evaluate('apPublicCatalog.showCart()');count('open',1)
  page.keyboard.press('Escape');expect(guest).to_be_hidden()
  page.evaluate("showCustomer({full_name:'Cliente pruebas'},'00000000-0000-4000-8000-000000000099')")
  page.locator('.customer-bottom-nav [data-customer-view=catalog]').click()
  card=page.locator('#customerCatalog .customer-product').filter(has_text='AirPods')
  card.locator('.ap-catalog-add').click()
  page.locator('#customerCartFab').click()
  customer=page.locator('#customerCartModal');expect(customer).to_be_visible()
  count('open',2)
  number=customer.locator('[data-ap-cart-quantity]')
  plus=customer.locator('[data-action=increase]')
  minus=customer.locator('[data-action=decrease]')
  reset();plus.focus();plus.click()
  expect(number).to_have_text('2');expect(plus).to_be_focused();count('quantity',1)
  page.evaluate("""() => {
    document.querySelector('#cartItems [data-action=increase]').click();
    document.querySelector('#cartItems [data-action=decrease]').click();
  }""")
  expect(number).to_have_text('2');count('quantity',3)
  # Reach existing customer limit without repeated clicks; a rejected increment
  # does not mutate state or produce animation.
  page.evaluate('agregarAlCarrito(T.products[0],CART_QUANTITY_LIMIT-2)')
  reset();plus.click()
  expect(number).to_have_text('10000');count('quantity',0)
  reset();customer.locator('[data-action=remove]').focus();customer.locator('[data-action=remove]').click()
  expect(customer.locator('.cart-item')).to_have_count(0);count('removed',1);count('quantity',0)
  expect(page.locator('#cartFloatingCount')).to_have_text('0')
  expect(page.locator('#confirmOrderBtn')).to_be_disabled()
  expect(page.locator('#closeCustomerCart')).to_be_focused()
  page.locator('#closeCustomerCart').click();expect(customer).to_be_hidden()
  reset();page.locator('#customerCartFab').click();expect(customer).to_be_visible()
  page.evaluate('abrirCarrito()');count('open',1)
  page.mouse.click(2,2);expect(customer).to_be_hidden()
  assert all(120<=r['duration']<=180 for r in page.evaluate('cartMotionRecords'))
  assert not errors,errors
  assert not page.evaluate("T.calls.some(([fn])=>fn.includes('order_create')||fn.includes('confirmar_pedido'))")
  print(f'PASS {width}/{shade} reduced={reduced}: guest & customer mutation first, limits, focus, rapid cancellation, totals, entry/exit',flush=True)
  c.close()
 b.close()
