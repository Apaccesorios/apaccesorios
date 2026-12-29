"""v85 product-protagonist guest/customer detail, real-gallery semantics and atomic cart counts."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
pid='11111111-1111-4111-8111-111111111111'
pid2='22222222-2222-4222-8222-222222222222'
prefix='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/'
cover=prefix+'preview-fixture.jpg'; second=prefix+'detail-fixture.jpg'; last=prefix+'other-fixture.jpg'
photo='<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#d6ad55"/></svg>'
stub=f"""
const product={{id:'{pid}',name:'Emeer de prueba',sale_price:100000,available:true,active:true,image_url:'{cover}',category:'Perfumes',description:'Azafrán y lavanda'}};
const other={{...product,id:'{pid2}',name:'Otra referencia',image_url:'{last}',description:'Segundo producto'}};
window.calls=[];
window.supabase={{createClient:()=>({{
 auth:{{getSession:async()=>({{data:{{session:null}}}}),onAuthStateChange:()=>({{}}),getUser:async()=>({{data:{{user:null}}}})}},
 rpc:async(name,args={{}})=>{{
  calls.push([name,args]);
  if(name==='ap_public_catalogue_categories')return {{data:[{{category:'Perfumes'}}]}};
  if(name==='ap_public_catalogue_gallery'){{
    if(window.galleryDelay&&args.p_id===product.id)await new Promise(r=>setTimeout(r,window.galleryDelay));
    return {{data:args.p_id===product.id?[product.image_url,'{second}','{second}','https://example.com/a.jpg']:[other.image_url]}};
  }}
  if(name==='ap_public_catalogue_v2'){{
    if(args.p_query&&window.addDelay)await new Promise(r=>setTimeout(r,window.addDelay));
    return {{data:args.p_query?[{{...(args.p_query===other.name?other:product),available:!window.outOfStock,sale_price:window.newPrice||product.sale_price}}]:[product,other]}};
  }}
  if(name==='ap_public_catalogue_detail')return {{data:[product,other].filter(p=>p.id===args.p_id).map(p=>({{...p,sale_price:window.newPrice||p.sale_price}}))}};
  if(name==='ap_public_catalogue')return {{data:[product,other].filter(p=>args.p_ids?.includes(p.id)).map(p=>({{...p,sale_price:window.newPrice||p.sale_price}}))}};
  return {{data:[]}};
 }}
}})}};
"""
def setup(b,w,light):
    ctx=b.new_context(viewport={'width':w,'height':844},has_touch=w<500,is_mobile=w<500,service_workers='block')
    ctx.add_init_script(f"localStorage.setItem('ap-tema','{'light' if light else 'dark'}');")
    ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
    ctx.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/svg+xml',body=photo) if r.request.url in [cover,second,last] else r.abort())
    ctx.route('https://challenges.cloudflare.com/**',lambda r:r.abort())
    return ctx

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for w,light in [(320,False),(390,True),(1024,False)]:
        ctx=setup(browser,w,light);page=ctx.new_page();page.set_default_timeout(7000)
        page.goto(base+'/?producto='+pid)
        detail=page.locator('#apProductDetail')
        expect(detail).to_be_visible()
        expect(detail.locator('.ap-detail-name')).to_have_text('Emeer de prueba')
        expect(detail.get_by_text('Azafrán y lavanda')).to_be_visible()
        mainphoto=detail.locator('.ap-product-detail-photo')
        expect(mainphoto.locator('img')).to_have_attribute('src',cover)
        expect(detail.locator('.ap-detail-thumb')).to_have_count(2)
        expect(detail.locator('[data-ap-local-back]')).to_have_count(1)
        assert mainphoto.bounding_box()['width']>=min(w-60,600),(w,mainphoto.bounding_box(),detail.bounding_box())
        assert mainphoto.bounding_box()['height']>180
        assert page.evaluate("document.querySelector('#apProductDetail').scrollWidth <= document.querySelector('#apProductDetail').clientWidth+1")
        detail.get_by_role('button',name='Mostrar foto 2').click()
        expect(mainphoto.locator('img')).to_have_attribute('src',second)
        expect(detail.locator('.ap-detail-thumb').nth(1)).to_have_attribute('aria-current','true')
        mainphoto.press('ArrowLeft')
        expect(mainphoto.locator('img')).to_have_attribute('src',cover)
        detail.get_by_role('button',name='Mostrar foto 2').click()
        mainphoto.click()
        viewer=page.locator('#apPublicGallery')
        expect(viewer).to_be_visible();expect(page.locator('#apPublicGalleryCount')).to_have_text('2 de 2')
        page.wait_for_function(f"document.querySelector('#apPublicGalleryImage img').src === '{second}'")
        viewer.get_by_role('button',name='Cerrar fotos').click()
        expect(detail).to_be_visible()
        qty=detail.get_by_role('spinbutton',name='Cantidad de productos')
        expect(qty).to_have_value('1')
        detail.get_by_role('button',name='Agregar una unidad').click()
        detail.get_by_role('button',name='Agregar una unidad').click()
        expect(qty).to_have_value('3')
        add=detail.get_by_role('button',name='Agregar al carrito')
        page.evaluate("window.newPrice=120000")
        add.click();expect(detail.get_by_role('status')).to_have_text('El precio cambió. Revísalo antes de agregar el producto.')
        expect(qty).to_have_value('3')
        assert page.evaluate('apPublicCatalog.getCart().length')==0
        add.click();expect(page.locator('#apPublicCart')).to_be_visible()
        assert page.evaluate('apPublicCatalog.getCart()[0].quantity')==3
        assert page.evaluate('apPublicCatalog.getCart()[0].sale_price')==120000
        page.locator('#apPublicCart').get_by_role('button',name='Seguir explorando').click()
        page.evaluate("apProductShare.open('"+pid+"')")
        expect(qty).to_have_value('1')
        qty.fill('20');add.click()
        expect(detail.get_by_role('status')).to_contain_text('máximo')
        assert page.evaluate('apPublicCatalog.getCart()[0].quantity')==3, 'partial add beyond max'
        qty.fill('0');expect(add).to_be_disabled()
        qty.fill('2.5');expect(add).to_be_disabled()
        qty.fill('2');expect(add).to_be_enabled()
        detail.get_by_role('button',name='Cerrar ficha').click()

        # Unknown stale data after switching references must never replace another gallery.
        page.evaluate("window.galleryDelay=1000; apProductShare.open('"+pid+"')")
        expect(detail.locator('.ap-detail-name')).to_have_text('Emeer de prueba')
        detail.get_by_role('button',name='Cerrar ficha').click()
        page.evaluate("apProductShare.open('"+pid2+"')")
        expect(detail.locator('.ap-detail-name')).to_have_text('Otra referencia')
        page.wait_for_timeout(1200)
        expect(mainphoto.locator('img')).to_have_attribute('src',last)
        expect(detail.locator('.ap-detail-thumb')).to_have_count(0)
        detail.get_by_role('button',name='Cerrar ficha').click()

        # Customer role uses its own cart and keeps guest quantities unchanged.
        page.evaluate("showCustomer({full_name:'Cuenta de prueba'},'33333333-3333-4333-8333-333333333333')")
        page.evaluate("window.newPrice=100000;apProductShare.open('"+pid+"')")
        expect(detail.locator('.ap-detail-name')).to_have_text('Emeer de prueba')
        qty.fill('2');add.click()
        expect(page.locator('#customerCartModal')).to_be_visible()
        assert page.evaluate("carrito.get('"+pid+"').quantity")==2
        assert page.evaluate('apPublicCatalog.getCart()[0].quantity')==3
        page.evaluate("cerrarCarrito()")
        page.evaluate("apProductShare.open('"+pid+"')")
        expect(qty).to_have_value('1')
        page.evaluate('window.outOfStock=true')
        add.click();expect(detail.get_by_role('button',name='Agotado')).to_be_disabled()
        assert page.evaluate("carrito.get('"+pid+"').quantity")==2
        detail.get_by_role('button',name='Cerrar ficha').click()
        page.evaluate("window.outOfStock=false; window.addDelay=600; apProductShare.open('"+pid+"')")
        expect(qty).to_be_visible();qty.fill('2');add.click()
        detail.get_by_role('button',name='Cerrar ficha').click()
        page.wait_for_timeout(800)
        assert page.evaluate("carrito.get('"+pid+"').quantity")==2, 'closed modal mutated cart'
        page.evaluate("showAdmin();apProductShare.open('"+pid+"')")
        expect(detail.locator('.ap-detail-name')).to_have_text('Emeer de prueba')
        expect(detail.locator('.ap-detail-quantity')).to_be_hidden()
        expect(detail.locator('.ap-detail-add')).to_be_hidden()
        ctx.close()
        print('PASS',w,'large detail, actual thumbnails, selected pinch viewer, quantity/price/caps/stock, stale gallery and cart, admin guard',flush=True)
    browser.close()
