from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil

root=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
fixture="""
const p={id:'11111111-1111-4111-8111-111111111111',name:'Perfume de prueba',category:'Perfumes',sale_price:110000};
window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})},
rpc:async(name)=>({data:name.endsWith('_categories')?[{category:'Perfumes'}]:[p]})})};
"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for width in (320,390,1024):
        ctx=browser.new_context(viewport={'width':width,'height':825},has_touch=width<500,is_mobile=width<500,service_workers='block')
        ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=fixture))
        ctx.route('**/ap-captcha-config.js*',lambda r:r.fulfill(content_type='text/javascript',body=(root/'ap-captcha-config.js').read_text().replace('https://apaccesorios.github.io',base)))
        ctx.route('https://*.supabase.co/**',lambda r:r.abort())
        ctx.route('https://challenges.cloudflare.com/**',lambda r:r.abort())
        p=ctx.new_page(); p.set_default_timeout(6500)
        errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(base,wait_until='domcontentloaded')
        expect(p.get_by_role('heading',name='Nuestro catálogo')).to_be_visible()
        expect(p.get_by_text('Perfume de prueba')).to_be_visible()
        expect(p.locator('#loginForm')).to_be_hidden()
        nav=p.get_by_role('navigation',name='Opciones de la tienda')
        expect(nav).to_be_visible()
        assert abs(nav.bounding_box()['y']+nav.bounding_box()['height']-825)<2
        fab=p.locator('#apPublicCartCount')
        expect(fab).to_have_accessible_name('Abrir carrito, 0 productos')
        for theme in ('dark','light'):
            if theme=='light': p.locator('#themeBtn').click()
            for inset in (0,20,34):
                p.evaluate("(n)=>document.documentElement.style.setProperty('--nav-bottom-space',n+'px')",inset)
                p.wait_for_function("""() => {
                  const nav=document.querySelector('.ap-public-bottom').getBoundingClientRect();
                  const fab=document.querySelector('#apPublicCartCount').getBoundingClientRect();
                  return Math.abs(nav.top-fab.bottom-10)<1;
                }""")
                box=nav.bounding_box()
                cartBox=fab.bounding_box()
                assert abs(box['height']-(47+inset))<=1, (width,theme,inset,box)
                assert cartBox['width']==cartBox['height']==54
                assert abs(cartBox['x']+54-(width-18))<1
                icons=nav.locator('svg').evaluate_all("els => els.map(e=>e.getBoundingClientRect().top)")
                assert max(icons)-min(icons)<1
                assert nav.get_by_role('button').count()==4
        p.evaluate("document.documentElement.style.removeProperty('--nav-bottom-space')")
        p.locator('#themeBtn').click()
        p.evaluate("document.querySelector('#apPublicResults').style.minHeight='1500px'")
        p.evaluate("window.scrollTo(0,450)")
        p.wait_for_function("scrollY>=400")
        before=fab.bounding_box()
        nav.get_by_role('button',name='Catálogo',exact=True).click()
        p.wait_for_function('scrollY===0')
        assert before==fab.bounding_box(), (before,fab.bounding_box())
        p.get_by_role('button',name='Agregar',exact=True).click()
        p.get_by_role('button',name='Abrir carrito, 1 producto',exact=True).click()
        cart=p.get_by_role('dialog',name='Tu carrito')
        expect(cart).to_contain_text('110.000')
        expect(cart.get_by_role('button',name='Continuar con mi pedido')).to_be_enabled()
        cart.get_by_role('button',name='Continuar con mi pedido').click()
        guest=p.get_by_role('dialog',name='Comprar sin cuenta')
        expect(guest.get_by_role('heading',name='Datos de entrega')).to_be_visible()
        expect(guest.get_by_label('Ciudad')).to_be_visible()
        close=guest.get_by_role('button',name='Cerrar compra sin cuenta')
        assert close.evaluate("""b=>{
          b.focus();
          const css=getComputedStyle(b);
          return css.outlineWidth==='2px'&&css.outlineColor==='rgb(241, 213, 140)';
        }""")

        guest.get_by_role('button',name='Volver al carrito').click()
        expect(cart.get_by_text('Perfume de prueba')).to_be_visible()
        cart.get_by_role('button',name='Seguir explorando').click()
        p.locator('#themeBtn').click()
        p.locator('#apPublicQuery').focus()
        assert p.locator('#apPublicQuery').evaluate("e=>getComputedStyle(e).outlineColor")== 'rgb(111, 80, 26)'
        assert p.locator('body').evaluate("e=>getComputedStyle(e).accentColor")== 'rgb(130, 93, 29)'
        p.locator('#themeBtn').click()
        nav.get_by_role('button',name='Iniciar sesión').click()
        expect(p.locator('#email')).to_be_visible()
        expect(fab).to_be_hidden()
        p.get_by_role('button',name='Volver al catálogo').click()
        expect(p.get_by_role('button',name='Abrir carrito, 1 producto',exact=True)).to_be_visible()
        orders=nav.get_by_role('button',name='Mis pedidos',exact=True)
        expect(orders).to_be_visible()
        assert orders.bounding_box()['width']>=44
        orders.click()
        expect(guest.get_by_text('Gestiona aquí los pedidos que hiciste en esta pestaña.',exact=False)).to_be_visible()
        expect(guest.get_by_text('No vemos pedidos en esta pestaña.')).to_be_visible()
        guest.get_by_role('button',name='Cerrar compra sin cuenta').click()
        nav.get_by_role('button',name='Solicitar crédito').click()
        expect(p.locator('#registerSection')).to_be_visible()
        expect(fab).to_be_hidden()
        back=p.locator('#registerSection').get_by_role('button',name='Volver al catálogo',exact=True)
        expect(back).to_have_count(1)
        button_box=back.bounding_box()
        expect(p.locator("#registerForm")).to_be_hidden()
        expect(p.locator("#apCreditIntro")).to_be_visible()
        form_box=p.locator("#apCreditIntro").bounding_box()
        assert 13 <= form_box["y"]-(button_box["y"]+button_box["height"]) <= 17
        back.click()
        title=p.get_by_role('heading',name='Nuestro catálogo')
        assert title.evaluate("e=>document.activeElement===e && getComputedStyle(e).outlineStyle==='none'")
        expect(p.get_by_role('heading',name='Nuestro catálogo')).to_be_visible()
        expect(p.locator('#loginForm')).to_be_hidden()
        expect(p.get_by_role('button',name='Abrir carrito, 1 producto',exact=True)).to_be_visible()
        assert not errors,errors
        ctx.close()
        print('PASS catalogue-first, bottom navigation, cart and checkout',width)
