"""Premium card layout; synthetic products only, no external mutations."""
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
get_layout="""cards=>cards.map(card=>{
  const rect=el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
  const r=card.getBoundingClientRect(),img=card.querySelector('.ap-catalog-image img');
  const image=card.querySelector('.ap-catalog-image'),strip=card.querySelector('.ap-catalog-buy'),button=card.querySelector('.ap-catalog-add'),price=card.querySelector('.ap-catalog-price');
  return {card:[r.x,r.y,r.width,r.height],image:rect(image),photo:img?rect(img):null,fit:img?getComputedStyle(img).objectFit:null,
    strip:rect(strip),button:rect(button),price:rect(price),color:getComputedStyle(strip).backgroundColor,priceColor:getComputedStyle(price).color,
    scroll:card.scrollWidth-card.clientWidth};
})"""

def validate_layout(cards,width,role,page):
    for mode in ['dark','light']:
        page.evaluate("(m)=>document.body.classList.toggle('light',m==='light')",mode)
        rows=cards.evaluate_all(get_layout)
        for a in rows:
            assert a['image'][2]>=a['card'][2]-3,(role,width,rows)
            assert a['photo'] is None or (a['fit']=='cover' and abs(a['photo'][2]-a['image'][2])<1 and abs(a['photo'][3]-a['image'][3])<1),(role,width,rows)
            assert a['scroll']<=1,(role,width,rows)
            assert a['button'][2]>=44 and a['button'][3]>=44,(role,width,rows)
            assert a['color']=='rgb(227, 183, 93)' and a['priceColor']=='rgb(23, 18, 10)',(role,width,mode,rows)
            assert abs(a['strip'][1]+a['strip'][3]-a['card'][1]-a['card'][3])<2,(role,width,rows)
            same_row=[x for x in rows if abs(x['card'][1]-a['card'][1])<1]
            for x in same_row:
                assert abs(x['strip'][1]-a['strip'][1])<1 and abs(x['card'][3]-a['card'][3])<1,(role,width,rows)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(role,width,mode)

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in [320,390,430,1024]:
        ctx=b.new_context(viewport={'width':width,'height':844},has_touch=width<500,service_workers='block')
        ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/svg+xml',body=png))
        page=ctx.new_page();page.set_default_timeout(7000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{srv.server_port}')
        page.locator('#apPublicCatalogTab').click()
        guest=page.locator('#apPublicResults .ap-public-product');expect(guest).to_have_count(4)
        validate_layout(guest,width,'guest',page)
        expect(guest.nth(2).get_by_role('button',name='Agotado')).to_be_disabled()
        expect(guest.first.get_by_role('button',name='Compartir producto:',exact=False)).to_be_visible()
        expect(guest.first.get_by_role('button',name='Agregar',exact=True)).to_be_enabled()
        guest.first.get_by_role('button',name='Ver producto:',exact=False).click()
        expect(page.locator('#apProductDetail')).to_be_visible()
        expect(page.locator('#apProductDetail')).to_contain_text('Compatible con iPhone y Android')
        page.locator('#apProductDetail [data-close]').click()
        guest.first.get_by_role('button',name='Agregar',exact=True).click()
        expect(page.locator('#apPublicCartBadge')).to_have_text('1')
        assert page.evaluate("apPublicCatalog.addSharedProduct(T.products[0],3)")=='added'
        expect(page.locator('#apPublicCartBadge')).to_have_text('4')
        assert page.evaluate("apPublicCatalog.addSharedProduct(T.products[0],17)")=='quantity'
        assert page.evaluate("apPublicCatalog.addSharedProduct(T.products[0],-1)")=='quantity'
        assert page.evaluate("apPublicCatalog.addSharedProduct(T.products[2],2)")=='stock'
        expect(page.locator('#apPublicCartBadge')).to_have_text('4')
        page.locator('#apPublicCategory').select_option('Accesorios');expect(guest).to_have_count(1)
        page.locator('#apPublicQuery').fill('Manos libres');expect(guest).to_have_count(1)
        page.evaluate("showCustomer({full_name:'Comprador de prueba'},'00000000-0000-4000-8000-000000000099')")
        page.get_by_role('button',name='Catálogo',exact=True).click()
        registered=page.locator('#customerCatalog .customer-product');expect(registered).to_have_count(4)
        registered.first.scroll_into_view_if_needed()
        expect(registered.first.locator('.ap-gallery-dot')).to_have_count(3)
        validate_layout(registered,width,'customer',page)
        expect(registered.nth(2).get_by_role('button',name='Agotado')).to_be_disabled()
        expect(registered.first.get_by_role('button',name='Compartir producto:',exact=False)).to_be_visible()
        registered.first.locator('.ap-gallery-frame').first.click()
        viewer=page.locator('#apeoplePhotoViewer');expect(viewer).to_be_visible()
        viewer.get_by_role('button',name='Fotografía siguiente').click();expect(viewer.locator('#apeopleViewerCount')).to_have_text('2 / 3')
        viewer.get_by_role('button',name='Cerrar visor').click()
        registered.first.get_by_role('button',name='Ver producto:',exact=False).click()
        expect(page.locator('#apProductDetail')).to_contain_text('Compatible con iPhone y Android')
        page.locator('#apProductDetail [data-close]').click()
        registered.first.get_by_role('button',name='Agregar al carrito').click()
        expect(page.locator('#cartFloatingCount')).to_have_text('1')
        assert page.evaluate("agregarCompartidoAlCarritoCliente(T.products[0],()=>true,3)")=='added'
        expect(page.locator('#cartFloatingCount')).to_have_text('4')
        assert page.evaluate("agregarCompartidoAlCarritoCliente(T.products[0],()=>true,9997)")=='quantity'
        assert page.evaluate("agregarCompartidoAlCarritoCliente(T.products[0],()=>false,2)")=='view'
        assert page.evaluate("agregarCompartidoAlCarritoCliente(T.products[2],()=>true,2)")=='stock'
        expect(page.locator('#cartFloatingCount')).to_have_text('4')
        registered.first.get_by_role('button',name='Ver opiniones en APeople').click()
        expect(page.locator('#customerAPeopleView')).to_be_visible()
        assert not errors,errors
        ctx.close()
        print('PASS',width,'guest and customer cards, both themes, detail/viewer/share/cart/reviews, filtering and atomic quantity guards',flush=True)
    b.close()
