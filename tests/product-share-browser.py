from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright, expect
import os, shutil

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
pid='11111111-1111-4111-8111-111111111111'
inactive='22222222-2222-4222-8222-222222222222'
cover='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/preview-fixture.jpg'
poto='''<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#c9a227"/></svg>'''
stub=f"""
const product={{id:'{pid}',name:'Perfume Compartible',sale_price:100000,available:true,active:true,image_url:'{cover}',category:'Perfumes',description:'Azafrán y lavanda',purchase_price:43210,stock:98765}};
const unpublished={{...product,id:'{inactive}',name:'No publicado',active:false}};
window.calls=[];
window.supabase={{createClient:()=>({{
 auth:{{getSession:async()=>({{data:{{session:null}}}}),onAuthStateChange:()=>({{}}),getUser:async()=>({{data:{{user:null}}}})}},
 rpc:async(name,args={{}})=>{{
  calls.push([name,args]);
  if(name==='ap_public_catalogue_categories')return {{data:[{{category:'Perfumes'}}]}};
  if(name==='ap_public_catalogue_gallery')return {{data:[product.image_url]}};
  if(name==='ap_public_catalogue_v2')return {{data:args.p_query?[{{...product,available:!window.outOfStock,sale_price:window.newPrice||product.sale_price}}] :window.hideInBrowse?[]:[product]}};
  if(name==='ap_public_catalogue_detail')return {{data:args.p_id===product.id&&!window.notPublished?[window.noPhoto?{{...product,image_url:null}}:product]:[]}};
  if(name==='ap_public_catalogue'){{
    if(window.delayShare){{window.delayShare=false;await new Promise(r=>window.resolveShare=r);}}
    return {{data:args.p_ids?.includes(product.id)&&!window.notPublished?[window.noPhoto?{{...product,image_url:null}}:product]:[]}};
  }};
  if(name==='admin_obtener_productos')return {{data:[product,unpublished]}};
  return {{data:[]}};
 }}
}})}};
"""
def setup(b,w,light,native=False):
    ctx=b.new_context(viewport={'width':w,'height':844},has_touch=w<500,is_mobile=w<500,service_workers='block',permissions=['clipboard-read','clipboard-write'])
    ctx.add_init_script(f"""
        localStorage.setItem('ap-tema',{'true' if light else 'false'}?'light':'dark');
        Object.defineProperty(navigator,'share',{{value:{'(async data=>window.shareResult=data)' if native else 'undefined'},configurable:true}});
        Object.defineProperty(navigator,'canShare',{{value:{'(data=>!!data.files?.length)' if native else 'undefined'},configurable:true}});
    """)
    ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
    ctx.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/svg+xml',headers={'access-control-allow-origin':'*'},body=poto) if r.request.url==cover else r.abort())
    ctx.route('https://challenges.cloudflare.com/**',lambda r:r.abort())
    return ctx

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for w,light in [(320,False),(390,True),(1024,False)]:
        ctx=setup(browser,w,light)
        page=ctx.new_page();page.set_default_timeout(7000)
        page.goto(base+'/?referido=ignore')
        page.locator('#apPublicCatalogTab').click()
        button=page.get_by_role('button',name='Compartir producto: Perfume Compartible')
        button.click()
        sheet=page.get_by_role('dialog',name='Compartir producto')
        expect(sheet).to_be_visible()
        link=sheet.get_by_role('textbox',name='Enlace del producto').input_value()
        assert parse_qs(urlsplit(link).query)=={'producto':[pid]},link
        assert round(sheet.bounding_box()['width'])<=w
        sheet.get_by_role('button',name='Copiar enlace').click()
        expect(sheet.get_by_role('status')).to_have_text('Enlace copiado.')
        assert page.evaluate("navigator.clipboard.readText()")==link
        expect(sheet.locator('[data-card-status]')).to_have_text('Ficha lista para compartir.')
        expect(sheet.locator('[data-card-image]')).to_be_visible()
        expect(sheet.get_by_role('link',name='Guardar imagen')).to_be_visible()
        expect(sheet.get_by_role('button',name='Compartir ficha',include_hidden=True)).to_be_hidden()
        sheet.get_by_role('button',name='Copiar información').click()
        expect(sheet.get_by_role('status')).to_have_text('Información y enlace copiados.')
        caption=page.evaluate('navigator.clipboard.readText()')
        assert '100.000' in caption and 'Azafrán y lavanda' in caption and link in caption and '43210' not in caption and '98765' not in caption
        assert 'wa.me' in sheet.get_by_role('link',name='WhatsApp').get_attribute('href')
        sheet.get_by_role('button',name='Cerrar compartir producto').click()
        expect(button).to_be_focused()
        page.evaluate("showCustomer({full_name:'Cuenta de prueba'},'33333333-3333-4333-8333-333333333333')")
        page.locator('.customer-bottom-nav [data-customer-view=catalog]').click()
        expect(page.locator('#customerCatalog').get_by_role('button',name='Compartir producto: Perfume Compartible')).to_be_visible()
        page.evaluate("showAdmin(); mostrarVistaAdmin('products')")
        expect(page.locator('#productList').get_by_role('button',name='Compartir producto: Perfume Compartible')).to_be_visible()
        expect(page.locator('#productList').get_by_text('No publicado',exact=True)).to_be_visible()
        expect(page.get_by_role('button',name='Compartir producto: No publicado')).to_have_count(0)
        # Actual sharing as administrator also reads only the public row.
        page.locator('#productList').get_by_role('button',name='Compartir producto: Perfume Compartible').click()
        expect(sheet.locator('[data-card-status]')).to_have_text('Ficha lista para compartir.')
        expect(sheet.get_by_role('link',name='Guardar imagen')).to_be_visible()
        sheet.get_by_role('button',name='Cerrar compartir producto').click()
        ctx.close()

        # The recipient has a fresh, signed-out browser.
        ctx=setup(browser,w,light,native=True)
        page=ctx.new_page()
        page.goto(link)
        detail=page.get_by_role('dialog',name='Perfume Compartible')
        expect(detail.get_by_text('Azafrán y lavanda')).to_be_visible()
        expect(detail.get_by_text('100.000',exact=False)).to_be_visible()
        expect(detail.get_by_text('43.210',exact=False)).to_have_count(0)
        expect(detail.get_by_text('98765',exact=False)).to_have_count(0)
        image=detail.get_by_role('img',name='Perfume Compartible')
        expect(image).to_be_visible()
        page.wait_for_function("document.querySelector('#apProductDetail img').naturalWidth>0")
        detail.get_by_role('button',name='Ver fotos de Perfume Compartible').click()
        gallery=page.get_by_role('dialog',name='Perfume Compartible').filter(has=page.get_by_role('button',name='Cerrar fotos'))
        expect(gallery).to_be_visible()
        gallery.get_by_role('button',name='Cerrar fotos').click()
        detail=page.locator('#apProductDetail')
        detail.get_by_role('button',name='Compartir producto: Perfume Compartible').click()
        sheet=page.get_by_role('dialog',name='Compartir producto')
        expect(sheet.get_by_role('button',name='Compartir ficha')).to_be_enabled()
        expect(sheet.locator('[data-card-status]')).to_have_text('Ficha lista para compartir.')
        page.wait_for_function("document.querySelector('[data-card-image]').naturalWidth===960")
        sheet.get_by_role('button',name='Compartir ficha').click()
        assert page.evaluate('shareResult.url')==link
        assert page.evaluate("shareResult.files.length===1 && shareResult.files[0].type==='image/jpeg' && shareResult.files[0].size>1000")
        assert page.evaluate("shareResult.text.includes('100.000') && shareResult.text.includes('Azafrán y lavanda') && !shareResult.text.includes('43210') && !shareResult.text.includes('98765')")
        sheet.get_by_role('button',name='Cerrar compartir producto').click()
        page.evaluate("window.hideInBrowse=true;window.newPrice=120000")
        detail.get_by_role('button',name='Agregar al carrito').click()
        expect(detail.get_by_role('status')).to_have_text('El precio cambió. Revísalo antes de agregar el producto.')
        expect(detail.get_by_text('120.000',exact=False)).to_be_visible()
        detail.get_by_role('button',name='Agregar al carrito').click()
        cart=page.get_by_role('dialog',name='Tu carrito')
        expect(cart.get_by_text('Perfume Compartible',exact=True)).to_be_visible()
        expect(cart.get_by_text('120.000',exact=False).first).to_be_visible()
        assert page.evaluate('apPublicCatalog.getCart().length')==1
        cart.get_by_role('button',name='Seguir explorando').click()
        page.wait_for_function("!new URL(location.href).searchParams.has('producto')")
        expect(page.locator('#apPremiumGuest')).to_be_visible()
        expect(page.get_by_role('heading',name='Nuestro catálogo')).to_be_hidden()
        # A signed-in customer uses their own cart, never the guest's cart.
        page.goto(link)
        page.evaluate("showCustomer({full_name:'Cuenta de prueba'},'33333333-3333-4333-8333-333333333333')")
        page.locator('#apProductDetail').get_by_role('button',name='Agregar al carrito').click()
        expect(page.locator('#customerCartModal')).to_be_visible()
        assert page.evaluate("carrito.get('"+pid+"').quantity")==1
        assert page.evaluate('apPublicCatalog.getCart()[0].quantity')==1
        # A sold-out reference cannot be added from a shared link.
        page.goto(link)
        page.evaluate("window.outOfStock=true")
        page.locator('#apProductDetail').get_by_role('button',name='Agregar al carrito').click()
        expect(page.locator('#apProductDetail').get_by_role('button',name='Agotado')).to_be_disabled()
        # Admin can share but cannot accidentally add to a shopper cart.
        page.goto(link)
        page.evaluate("showAdmin()")
        expect(page.locator('#apProductDetail').get_by_role('button',name='Agregar al carrito',include_hidden=True)).to_be_hidden()
        page.goto(base+'/?producto='+inactive)
        expect(page.locator('#apProductDetail [role=status]')).to_have_text('Este producto ya no está disponible en el catálogo.')
        page.goto(base+'/?producto=invalid')
        expect(page.locator('#apProductDetail [role=status]')).to_have_text('El enlace del producto no es válido.')
        assert not page.evaluate("calls.some(x=>(x[0]==='ap_public_catalogue'&&x[1]?.p_ids?.includes('invalid'))||(x[0]==='ap_public_catalogue_detail'&&x[1]?.p_id==='invalid'))")
        ctx.close()
        print('PASS',w,'guest/customer/admin share, clipboard, fresh deep link and original gallery, inactive and invalid guarded')
    # Photo missing, stale requests, cancelled native share, and fallback text.
    ctx=setup(browser,390,False,native=True)
    page=ctx.new_page();page.goto(base);page.locator('#apPublicCatalogTab').click();button=page.get_by_role('button',name='Compartir producto: Perfume Compartible')
    sheet=page.get_by_role('dialog',name='Compartir producto')
    page.evaluate('window.noPhoto=true;window.delayShare=true')
    button.click();page.wait_for_function("typeof window.resolveShare==='function'")
    sheet.get_by_role('button',name='Cerrar compartir producto').click()
    page.evaluate('window.noPhoto=false;window.resolveShare()')
    expect(sheet).to_be_hidden()
    button.click();expect(sheet.locator('[data-card-status]')).to_have_text('Ficha lista para compartir.')
    page.evaluate("Object.defineProperty(navigator,'share',{value:async()=>{throw new DOMException('cancel','AbortError')},configurable:true})")
    sheet.get_by_role('button',name='Compartir ficha').click()
    expect(sheet.get_by_role('status')).to_have_text('')
    sheet.get_by_role('button',name='Cerrar compartir producto').click()
    page.evaluate('window.noPhoto=true')
    button.click();expect(sheet.locator('[data-card-status]')).to_have_text('Ficha lista, pero no fue posible cargar la foto.')
    expect(sheet.get_by_role('link',name='Guardar imagen')).to_be_visible()
    sheet.get_by_role('button',name='Cerrar compartir producto').click()
    page.evaluate('window.notPublished=true')
    button.click();expect(sheet.locator('[data-card-status]')).to_have_text('Este producto ya no está publicado o no tiene precio disponible.')
    expect(sheet.get_by_role('button',name='Compartir ficha')).to_be_disabled()
    expect(sheet.get_by_role('button',name='Copiar información')).to_be_disabled()
    print('PASS stale generation, photo unavailable, native cancellation, no unlisted product data')
    ctx.close();browser.close()
