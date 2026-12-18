from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright, expect
import base64, os, shutil
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(Path(__file__).resolve().parents[1])))
Thread(target=srv.serve_forever,daemon=True).start()
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqbsAAAAASUVORK5CYII=')
stub=r"""
const base='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const product=(idx,name)=>({id:id(idx),name,category:'Accesorios',description:'Prueba',sale_price:80000,purchase_price:60000,stock:13,image_url:base+id(idx*10)+'.png',is_active:true});
window.T={calls:[],uploads:[],products:[
 {...product(1,'AirPods Serie 3'),description:'Compatible con iPhone y Android. Incluye estuche de carga, cable y todas las funciones de la referencia. '.repeat(3)},
 {...product(2,'Bolso pequeño'),description:'Manos libres pequeño'},
 {...product(3,'Lentes Dama Colores Variados'),description:'Lentes rectangulares.'},
 {...product(4,'Island Bliss'),description:'Perfume con estuche. Consulta los detalles.'},
],fail:false};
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
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [320,390,1024]:
  ctx=b.new_context(viewport={'width':width,'height':820},has_touch=width<500,service_workers='block')
  ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.fulfill(content_type='image/png',body=png))
  page=ctx.new_page();page.set_default_timeout(6000)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(f'http://127.0.0.1:{srv.server_port}')
  page.wait_for_function("typeof apProductGallery==='object'")
  page.evaluate("showCustomer({full_name:'Comprador de prueba'})")
  cards=page.locator('.customer-product')
  expect(cards).to_have_count(4)
  expect(cards.first.locator('.ap-gallery-dot')).to_have_count(3)
  expect(cards.nth(1).locator('.ap-gallery-dot')).to_have_count(0)
  get_layout="""(cards)=>cards.map(card=>{
   const rect=sel=>{const r=card.querySelector(sel).getBoundingClientRect();return [r.y,r.height]};
   return {card:[card.getBoundingClientRect().y,card.getBoundingClientRect().height],
    image:rect('.ap-gallery-frame'),description:rect('.customer-product-description'),
    price:rect('.customer-product-price'),opinions:rect('.apeople-product-reviews-btn'),cart:rect('.add-cart-btn'),
    crop:card.querySelector('.customer-product-description').scrollHeight>
      card.querySelector('.customer-product-description').clientHeight+1};
  })"""
  for mode in ['dark','light']:
   page.evaluate("(mode)=>document.body.classList.toggle('light',mode==='light')",mode)
   result=cards.evaluate_all(get_layout)
   assert result[0]['description'][1]>result[1]['description'][1]+25,result
   assert result[0]['card'][0]==result[1]['card'][0],result
   for a in result:
    assert abs(a['image'][1]-(145 if width<650 else 180))<1,result
    assert not a['crop'],result
    same_row=[x for x in result if abs(x['card'][0]-a['card'][0])<1]
    for x in same_row:
     for field in ['card','price','opinions','cart']:
      assert all(abs(p-q)<1 for p,q in zip(x[field],a[field])),(mode, field,x,a)
  cards.first.locator('.ap-gallery-frame').first.click()
  viewer=page.locator('#apeoplePhotoViewer')
  expect(viewer).to_be_visible()
  viewer.get_by_role('button',name='Fotografía siguiente').click()
  expect(viewer.locator('#apeopleViewerCount')).to_have_text('2 / 3')
  viewer.get_by_role('button',name='Cerrar visor').click()
  cards.first.get_by_role('button',name='Agregar al carrito').click()
  expect(page.locator('#cartFloatingCount')).to_have_text('1')
  cards.first.get_by_role('button',name='Ver opiniones en APeople').click()
  expect(page.locator('#customerAPeopleView')).to_be_visible()
  assert not errors,errors
  ctx.close()
 b.close()
 print('OK: photos unchanged, text not clipped, price and both buttons align across each row, viewer/cart/APeople still work on 320/390/1024px in both themes.')
