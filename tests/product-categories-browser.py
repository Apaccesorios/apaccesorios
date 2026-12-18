from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from functools import partial
from playwright.sync_api import sync_playwright, expect
import base64, shutil, os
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
  {...product(1,'Audio anterior'),category:'Audífonos'},
  {...product(2,'Audio alterno'),category:'Audífonos'},
  {...product(3,'Perfume anterior'),category:'Perfumería',is_active:false}
],fail:false,inventoryFail:false};

const photos = item=>[item.image_url, ...(item.id===id(1)?[base+id(11)+'.png',base+id(12)+'.png']:[])];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:id(99)}}}),onAuthStateChange:()=>({})},
 from(name){const q={select:()=>q,order:()=>q,eq:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),single:async()=>({data:{id:id(99)}}),then:(resolve,reject)=>Promise.resolve({data:name==='catalogo_clientes'?T.products:[]}).then(resolve,reject)};return q},
 channel(){const c={on:()=>c,subscribe:()=>c};return c},
 rpc:async(fn,args)=>{
   if(fn==='ap_public_catalogue_v2')return {data:T.products.map(p=>({...p,available:true}))};
   T.calls.push({fn,args});
   if(fn==='admin_obtener_productos')return T.inventoryFail?{error:{message:'Temporal'}}:{data:T.products.slice()};
   if(fn==='ap_product_galleries')return {data:T.products.filter(p=>args.p_product_ids.includes(p.id)).map(p=>({product_id:p.id,image_urls:photos(p)}))};
   if(fn==='ap_product_gallery')return T.fail?{error:{message:'Temporal'}}:{data:photos(T.products[0])};
   if(fn==='admin_guardar_producto_galeria'){
     if(!args.p_id)T.products.push({...product(T.products.length+1,args.p_name),category:args.p_category});
     return {data:id(77)};
   }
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
  page.evaluate('T.inventoryFail=true; showAdmin()')
  page.locator('[data-admin-go="register"]:visible').click()
  retry=page.get_by_role('button',name='Volver a cargar categorías')
  option=page.locator('#productCategory')
  expect(retry).to_be_visible();expect(option).to_be_disabled()
  page.evaluate('T.inventoryFail=false')
  retry.click()
  expect(option).to_be_enabled()
  assert option.locator('option').all_text_contents()==['Selecciona una categoría','Audífonos','Perfumería','+ Crear una categoría nueva']
  new=page.get_by_label('Nombre de la categoría nueva')
  expect(new).to_be_hidden()
  page.evaluate("document.body.classList.add('light')")
  assert option.evaluate("e=>getComputedStyle(e).colorScheme")=='light'
  def save(name,choice,new_name=None):
   page.locator('#productName').fill(name)
   page.locator('#purchasePrice').fill('50000')
   page.locator('#salePrice').fill('80000')
   page.locator('#productStock').fill('4')
   option.select_option(choice)
   if new_name is not None:
    expect(new).to_be_focused()
    new.fill(new_name)
   page.locator('#productImage').set_input_files({'name':'producto.png','mimeType':'image/png','buffer':png})
   page.locator('#saveProductBtn').click()
   expect(page.locator('#adminProductsView')).to_be_visible()
   args=page.evaluate("T.calls.filter(c=>c.fn==='admin_guardar_producto_galeria').at(-1).args")
   page.locator('[data-admin-view="more"]:visible').click()
   page.locator('[data-admin-go="register"]:visible').click()
   expect(option).to_have_value('')
   expect(new).to_be_hidden()
   return args
  assert save('Audífonos nuevos','existing:Audífonos')['p_category']=='Audífonos'
  assert save('Otra referencia','new','  AUDIFONOS  ')['p_category']=='Audífonos'
  assert save('Estuche nuevo','new','  Accesorios   de viaje ')['p_category']=='Accesorios de viaje'
  expect(option.locator('option[value="existing:Accesorios de viaje"]')).to_have_count(1)
  page.evaluate("editarProducto(T.products[2])")
  expect(option).to_have_value('existing:Perfumería')
  option.select_option('new')
  new.fill('Categoría sin guardar')
  page.locator('#cancelEditBtn').click()
  expect(option).to_have_value('');expect(new).to_be_hidden()
  assert not errors,errors
  ctx.close()
 b.close()
 print('OK: inventario y recuperación, categorías existentes, duplicados con variaciones, nueva categoría, edición, reinicio y modo claro a 320/390/1024 px.')
