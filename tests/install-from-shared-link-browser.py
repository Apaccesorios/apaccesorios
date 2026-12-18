from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass

root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
pid='11111111-1111-4111-8111-111111111111'
invite='22222222-2222-4222-8222-222222222222'
fixture=f"""const p={{id:'{pid}',name:'Producto de prueba',category:'Perfumes',sale_price:100000,available:true}};
window.supabase={{createClient:()=>({{auth:{{getSession:async()=>({{data:{{session:null}}}}),onAuthStateChange:()=>({{}}),getUser:async()=>({{data:{{user:null}}}})}},
rpc:async name=>({{data:name.endsWith('_categories')?[{{category:'Perfumes'}}]:[p]}})}})}};
"""
def setup(b,ua,light=False,standalone=False):
    ctx=b.new_context(viewport={'width':320 if light else 390,'height':844},user_agent=ua,is_mobile=True,has_touch=True,service_workers='block')
    ctx.add_init_script(f"Object.defineProperty(navigator,'standalone',{{value:{str(standalone).lower()}}});localStorage.setItem('ap-tema','{'light' if light else 'dark'}');")
    ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=fixture))
    ctx.route('https://*.supabase.co/**',lambda r:r.abort())
    return ctx

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    ios='Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1'
    android='Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 Chrome/137.0.0.0 Mobile Safari/537.36'
    chrome_ios=ios.replace('Version/18.2','CriOS/137.0.0.0')
    for platform,ua in [('Safari iPhone',ios),('Chrome iPhone',chrome_ios),('Android',android)]:
        ctx=setup(b,ua,platform!='Android')
        page=ctx.new_page()
        page.goto(base+'/?referido='+invite)
        catalogue=page.locator('#apPublicCatalog')
        install=catalogue.get_by_role('button',name='Agregar AP al inicio')
        expect(install).to_be_visible()
        assert install.bounding_box()['y']<catalogue.locator('#apPublicQuery').bounding_box()['y']
        install.click()
        if platform=='Android':
            expect(catalogue.get_by_role('button',name='Cancelar')).to_be_focused()
            catalogue.get_by_role('button',name='Confirmar').click()
        expect(catalogue.locator('[data-ap-install-text]')).to_contain_text('Safari' if platform!='Android' else 'Chrome')
        if platform!='Android':
            guide=catalogue.locator('[data-ap-install-text]')
            expect(guide).to_contain_text('Chrome: toca Compartir')
            expect(guide).to_contain_text('Safari: toca Compartir')
            assert guide.text_content().startswith(platform.split()[0]+':')
            assert guide.evaluate("e=>getComputedStyle(e).whiteSpace")=='pre-line'
        assert '?referido='+invite in page.url
        catalogue.get_by_role('button',name='Entendido').click()
        expect(install).to_be_focused()
        page.goto(base+'/?producto='+pid+'&referido='+invite)
        detail=page.locator('#apProductDetail')
        expect(detail.get_by_role('heading',name='Producto de prueba')).to_be_visible()
        from_product=detail.get_by_role('button',name='Agregar AP al inicio')
        expect(from_product).to_be_visible()
        if platform=='Android':
            page.evaluate("""window.prompts=0;
              const install=new Event('beforeinstallprompt',{cancelable:true});
              install.prompt=async()=>{window.prompts++};
              install.userChoice=Promise.resolve({outcome:'accepted'});
              dispatchEvent(install);""")
            assert page.evaluate('prompts')==0
        from_product.click()
        if platform=='Android':
            expect(detail.get_by_role('button',name='Confirmar')).to_be_visible()
            assert page.evaluate('prompts')==0
            detail.get_by_role('button',name='Cancelar').click()
            expect(from_product).to_be_focused()
            expect(detail.get_by_role('button',name='Confirmar')).to_be_hidden()
            assert page.evaluate('prompts')==0
            assert 'producto='+pid in page.url and 'referido='+invite in page.url
            from_product.click()
            detail.get_by_role('button',name='Confirmar').click()
            page.wait_for_function('prompts===1')
            expect(from_product).to_be_hidden()
        else:
            expect(detail.locator('[data-ap-install-text]')).to_contain_text('Agregar a Inicio')
            expect(detail.locator('[data-ap-install-text]')).to_contain_text('Chrome: toca Compartir')
            expect(detail.locator('[data-ap-install-text]')).to_contain_text('este mismo enlace')
        assert 'producto='+pid in page.url and 'referido='+invite in page.url
        detail.get_by_role('button',name='Cerrar ficha').click()
        expect(catalogue).to_be_visible()
        if platform=='Android':expect(install).to_be_hidden()
        page.wait_for_function("""() => !new URL(location.href).searchParams.has('producto')""")
        assert '?referido='+invite in page.url
        page.evaluate("showCustomer({full_name:'Prueba'},'33333333-3333-4333-8333-333333333333')")
        expect(install).to_be_hidden()
        ctx.close();print(platform,'PASS product and referral offers, explicit tap only, referral intact')
    ctx=setup(b,ios,standalone=True)
    page=ctx.new_page()
    page.goto(base+'/?producto='+pid)
    expect(page.locator('#apProductDetail h2')).to_have_text('Producto de prueba')
    expect(page.locator('#apProductDetail [data-ap-install]')).to_be_hidden()
    expect(page.locator('#apPublicCatalog [data-ap-install]')).to_be_hidden()
    ctx.close();b.close()
    print('PASS standalone and signed-in exclusions')
