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
   if(fn==='admin_obtener_productos')return {data:Array.from({length:16},(_,i)=>product(40+i,'Inventario de prueba '+i))};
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
 for width in (320,390,1024):
  for theme in ('dark','light'):
   ctx=b.new_context(viewport={'width':width,'height':800},is_mobile=width<600,has_touch=True,service_workers='block')
   ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
   ctx.route('https://*.supabase.co/**',lambda r:r.fulfill(status=503,body='{}',headers={'access-control-allow-origin':'*'}))
   pg=ctx.new_page()
   pg.add_init_script("""(() => {
     const v=new EventTarget(); let delta=0, scale=1;
     Object.defineProperties(v,{height:{get:()=>document.documentElement.clientHeight-delta},offsetTop:{get:()=>delta === -65 ? -65 : 0},scale:{get:()=>scale}});
     Object.defineProperty(window,'visualViewport',{value:v});
     window.resizeTestViewport=(d,s=1)=>{delta=d;scale=s;v.dispatchEvent(new Event('resize'));};
   })()""")
   pg.goto(f'http://127.0.0.1:{srv.server_port}')
   pg.wait_for_function("typeof showCustomer==='function' && typeof apPublicCatalog==='object'")
   pg.evaluate("(theme)=>document.body.classList.toggle('light',theme==='light')",theme)
   for role,navSel,cartSel in (('guest','.ap-public-bottom','#apPublicCartCount'),('customer','.customer-bottom-nav','#customerCartFab'),('admin','#adminBottomNav',None)):
    if role=='customer':
     pg.evaluate("showCustomer({full_name:'Cliente de prueba con un nombre más largo'})")
     pg.locator('.customer-bottom-nav [data-customer-view=account]').click()
     actions=pg.locator('#customerSection .ap-profile-buttons > button')
     expect(actions).to_have_count(3)
     boxes=[el.bounding_box() for el in actions.all()]
     assert max(b['y'] for b in boxes)-min(b['y'] for b in boxes)<1
     assert all(b['height']>=44 and b['x']+b['width']<=width for b in boxes)
     assert [label.strip() for label in actions.all_text_contents()]==['Editar perfil','Compartir','Cerrar sesión']
     assert all(el.evaluate("e=>e.scrollWidth<=e.clientWidth+1 && getComputedStyle(e).whiteSpace==='nowrap'") for el in actions.all())
     pg.locator('.customer-bottom-nav [data-customer-view=home]').click()
    if role=='admin': pg.evaluate("showAdmin();mostrarVistaAdmin('products');")
    nav=pg.locator(navSel)
    expect(nav).to_be_visible()
    if cartSel:expect(pg.locator(cartSel)).to_be_visible()
    expect(pg.locator('#apSupportFab')).to_be_visible() if role!='guest' else None
    expect(nav).to_have_css('position','fixed')
    assert nav.evaluate("el=>getComputedStyle(el,'::before').content")=='none'
    if role!='admin':
     sel='#apPublicResults' if role=='guest' else '#customerCatalog'
     expect(pg.locator(sel+' article').first).to_be_visible()
     # Add scroll length without using a real account, network writes or orders.
     pg.evaluate("""sel=>{
       const wrap=document.querySelector(sel);
       for(let i=0;i<5;i++) wrap.append(wrap.firstElementChild.cloneNode(true));
     }""",sel)
    pg.evaluate("window.scrollTo(0,360)")
    pg.wait_for_function("scrollY>100")
    def edge(offset):
     pg.wait_for_function("([sel,o])=>Math.abs(document.querySelector(sel).getBoundingClientRect().bottom - (innerHeight-o)) < 2",arg=[navSel,offset])
     if cartSel:
      pg.wait_for_function("([sel,c])=>{const nav=document.querySelector(sel).getBoundingClientRect(),fab=document.querySelector(c).getBoundingClientRect();return nav.top-fab.bottom>=4 && nav.top-fab.bottom<20}",arg=[navSel,cartSel])
    edge(0)
    if width<1024:assert pg.evaluate("getComputedStyle(document.documentElement).overscrollBehaviorY")== 'none'
    pg.evaluate("resizeTestViewport(65)");edge(0)
    pg.evaluate("resizeTestViewport(-65)");edge(0)
    pg.evaluate("window.scrollTo(0,0)");edge(0)
    pg.evaluate("resizeTestViewport(65,1.3)");edge(0)
    pg.evaluate("resizeTestViewport(0)");edge(0)
    if role=='guest':
     pg.locator(cartSel).click()
     expect(pg.locator('#apPublicCart')).to_be_visible()
     pg.locator('#apPublicCart [data-ap-public-close]').click()
    elif role=='customer':
     pg.locator(cartSel).click()
     expect(pg.locator('#customerCartModal')).to_be_visible()
     pg.evaluate("cerrarCarrito()")
   ctx.close()
   print('OK fixed dock, no strip, floating controls, simulated viewport change:',width,theme,flush=True)
 b.close()

