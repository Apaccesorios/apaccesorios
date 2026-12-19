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
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in [320,390,1024]:
  ctx=b.new_context(viewport={'width':width,'height':820},has_touch=True,is_mobile=width<650,service_workers='block')
  ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.fulfill(content_type='image/png',body=png))
  page=ctx.new_page();page.set_default_timeout(6000)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(f'http://127.0.0.1:{srv.server_port}')
  page.wait_for_function("typeof apProductGallery==='object'")
  cdp=ctx.new_cdp_session(page)
  cdp.send('Emulation.setTouchEmulationEnabled',{'enabled':True,'maxTouchPoints':2})
  def touch(kind, points):
   cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'x':x,'y':y,'id':i} for i,(x,y) in enumerate(points)]})
  def pinch(box, initial, final):
   x=box['x']+box['width']/2;y=box['y']+box['height']/2
   for step in range(7):
    d=initial+(final-initial)*step/6
    touch('touchStart' if step==0 else 'touchMove',[(x-d,y),(x+d,y)])
    page.wait_for_timeout(20)
   touch('touchEnd',[])
  def scale():
   return page.locator('#apeopleViewerImage').evaluate("img=>new DOMMatrix(getComputedStyle(img).transform).a")
  page.evaluate("showCustomer({full_name:'Comprador de prueba'})")
  for role in ('customer','admin'):
   if role=='admin':
    page.evaluate("showAdmin(); mostrarVistaAdmin('products');")
   card=page.locator('.customer-product' if role=='customer' else '.product-card').filter(has_text='Producto de prueba').first
   expect(card.locator('.ap-gallery-frame')).to_have_count(3)
   frame=card.locator('.ap-gallery-frame').first
   frame.click(position={'x':35,'y':24})
   modal=page.locator('#apeoplePhotoViewer')
   expect(modal).to_be_visible()
   assert modal.locator('#apeopleViewerZoomIn,#apeopleViewerZoomOut,#apeopleViewerZoomLevel').count()==0
   area=modal.locator('.apeople-viewer-image-area')
   expect(area).to_have_css('touch-action','none')
   assert area.evaluate("el=>getComputedStyle(el,'::before').pointerEvents")=='none'
   assert area.evaluate("el=>getComputedStyle(el,'::before').animationIterationCount")=='1'
   animation="document.getAnimations().find(a=>a.animationName==='ap-product-vitrina')"
   page.evaluate(f"() => {{ const a={animation}; a.pause(); a.currentTime=660; window.intro=a; }}")
   page.wait_for_function("document.querySelector('#apeopleViewerImage').naturalWidth===1200")
   image=page.locator('#apeopleViewerImage')
   assert abs(image.evaluate("img=>img.offsetWidth/img.offsetHeight")-4/3)<0.04
   box=area.bounding_box()
   back=modal.locator('.apeople-viewer-header [data-ap-local-back]')
   expect(back).to_be_visible()
   assert modal.locator(':scope > *').count()==1
   button=back.bounding_box()
   assert button['x'] <= box['x'] + 3 and button['y']+button['height'] < box['y']
   assert abs(box['y']+box['height']/2-410)<75
   assert scale()==1
   viewport_before=page.evaluate("visualViewport.scale")
   pinch(box,21,55)
   assert 2.3<scale()<=3,(role,width,scale())
   assert page.evaluate(f"() => ({animation})===window.intro")
   assert page.evaluate("visualViewport.scale")==viewport_before
   x=box['x']+box['width']/2; y=box['y']+box['height']/2
   touch('touchStart',[(x,y)])
   touch('touchMove',[(x+43,y+12)])
   touch('touchMove',[(x+55,y+17)])
   touch('touchEnd',[])
   assert abs(image.evaluate("img=>new DOMMatrix(getComputedStyle(img).transform).e"))>15
   expect(modal.locator('#apeopleViewerCount')).to_have_text('1 / 3')
   pinch(box,55,14)
   assert scale()==1,(role,width,scale())
   touch('touchStart',[(x+47,y)])
   touch('touchMove',[(x+10,y)])
   touch('touchMove',[(x-61,y)])
   touch('touchEnd',[])
   expect(modal.locator('#apeopleViewerCount')).to_have_text('2 / 3')
   assert page.evaluate(f"() => ({animation})===window.intro")
   page.wait_for_function("document.querySelector('#apeopleViewerImage').naturalWidth===1200")
   pinch(box,21,58)
   assert scale()>2
   modal.get_by_role('button',name='Fotografía siguiente').click()
   expect(modal.locator('#apeopleViewerCount')).to_have_text('3 / 3')
   assert scale()==1
   modal.get_by_role('button',name='Cerrar visor').click()
   expect(modal).to_have_count(0)
   assert page.evaluate("visualViewport.scale")==viewport_before
   assert frame.evaluate("e=>getComputedStyle(e).touchAction")!='none'
   frame.click(position={'x':35,'y':24})
   expect(modal).to_be_visible()
   bounds=modal.bounding_box()
   # An inside tap and a drag from inside to the backdrop must not dismiss.
   area.tap()
   expect(modal).to_be_visible()
   page.mouse.move(bounds['x']+bounds['width']/2,bounds['y']+bounds['height']/2)
   page.mouse.down()
   page.mouse.move(1,2,steps=5)
   page.mouse.up()
   expect(modal).to_be_visible()
   # The real touch event on the dark backdrop dismisses only the viewer.
   page.touchscreen.tap(1,2)
   expect(modal).to_have_count(0)
   expect(card).to_be_visible()
  single=page.locator('.product-card').filter(has_text='Foto única').first
  single.locator('.ap-gallery-frame').first.click()
  expect(page.locator('.apeople-viewer-controls')).to_be_hidden()
  page.locator('#apeoplePhotoViewer .apeople-viewer-header [data-ap-local-back]').click()
  expect(page.locator('#apeoplePhotoViewer')).to_have_count(0)
  page.evaluate("abrirVisorFotosAPeople([{url:T.products[0].image_url}])")
  expect(page.get_by_role('button',name='Ampliar imagen')).to_be_visible()
  assert page.locator('#apeoplePhotoViewer .apeople-viewer-image-area').evaluate("el=>getComputedStyle(el,'::before').animationName")=='none'
  page.get_by_role('button',name='Ampliar imagen').click()
  assert scale()==1.5
  page.get_by_role('button',name='Cerrar visor').click()
  assert not errors,errors
  ctx.close()
 b.close()
 print('OK: two-finger zoom in/out, image-only panning, gallery swipe/reset, intact page zoom and APeople controls, customer/admin on 320/390/1024px.')
