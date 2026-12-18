from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
fixture="""const p={id:'11111111-1111-4111-8111-111111111111',name:'Perfume de prueba',category:'Perfumes',sale_price:110000,available:true};
window.calls=[];
window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({})},
rpc:async(name)=>{calls.push(name);return {data:name.endsWith('_categories')?[{category:'Perfumes'}]:[p]};}})};
"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for w,light in [(320,False),(390,True),(1024,False)]:
        c=b.new_context(viewport={'width':w,'height':844},has_touch=w<500,is_mobile=w<500,service_workers='block')
        c.add_init_script(f"localStorage.setItem('ap-tema','{'light' if light else 'dark'}');Object.defineProperty(navigator,'share',{{value:undefined,configurable:true}});")
        c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=fixture))
        c.route('https://*.supabase.co/**',lambda r:r.abort())
        p=c.new_page();p.set_default_timeout(7000);p.goto(base)
        guest=p.locator('#apPublicCatalog')
        guest.get_by_role('button',name='Compartir aplicación',exact=True).click()
        appShare=p.get_by_role('dialog',name='Compartir aplicación')
        expect(appShare).to_be_visible()
        assert appShare.get_by_role('textbox',name='Enlace público').input_value()=='https://apaccesorios.github.io/apaccesorios/'
        appShare.get_by_role('button',name='Cerrar',exact=True).click()
        fab=p.locator('#apPublicCartCount')
        fab.click()
        cart=p.get_by_role('dialog',name='Tu carrito')
        clear=cart.get_by_role('button',name='Limpiar carrito',exact=True)
        expect(clear).to_be_hidden()
        cart.get_by_role('button',name='Seguir explorando').click()
        for _ in range(2):guest.get_by_role('button',name='Agregar',exact=True).click()
        fab.click()
        expect(cart.get_by_text('220.000',exact=False)).to_be_visible()
        clear.click()
        keep=cart.get_by_role('button',name='Conservar productos')
        expect(keep).to_be_focused()
        keep.click()
        expect(cart.get_by_text('220.000',exact=False)).to_be_visible()
        clear.click()
        cart.get_by_role('button',name='Sí, limpiar carrito').click()
        expect(cart.get_by_role('status')).to_have_text('Tu carrito está vacío.')
        expect(cart.get_by_role('button',name='Continuar con mi pedido')).to_be_disabled()
        expect(p.locator('#apPublicCartBadge')).to_have_text('0')
        assert p.evaluate("localStorage.getItem('ap-public-cart-v1')")=='[]'
        p.reload()
        expect(fab).to_have_accessible_name('Abrir carrito, 0 productos')
        guest.get_by_role('button',name='Agregar',exact=True).click()
        p.evaluate("showCustomer({full_name:'Prueba'},'33333333-3333-4333-8333-333333333333')")
        p.locator('#customerCatalog').get_by_role('button',name='Agregar al carrito').click()
        p.locator('#customerCartFab').click()
        signed=p.get_by_role('dialog',name='Mi carrito de compras')
        signed.get_by_role('button',name='Limpiar carrito',exact=True).click()
        signed.get_by_role('button',name='Sí, limpiar carrito').click()
        expect(signed.get_by_role('status')).to_have_text('Carrito limpio.')
        expect(p.locator('#cartFloatingCount')).to_have_text('0')
        expect(signed.get_by_role('button',name='Continuar con la entrega')).to_be_disabled()
        assert p.evaluate("JSON.parse(localStorage.getItem('ap-public-cart-v1')).length") == 1
        assert not p.evaluate("calls.some(n=>n.includes('order_create')||n.includes('confirmar_pedido'))")
        c.close();print('PASS',w,'app share, both cart confirmations and persistence, no orders')
    b.close()
