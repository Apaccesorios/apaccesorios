from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_):pass
root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
stub="""
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({})},
 rpc:async()=>({data:[]}),
 from(){const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:null}),maybeSingle:async()=>({data:null}),then:(a,b)=>Promise.resolve({data:[]}).then(a,b)};return q;}
})};
"""
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
    for width,theme in [(320,'dark'),(390,'dark'),(390,'light'),(1024,'light')]:
        ctx=browser.new_context(viewport={'width':width,'height':760},has_touch=True,is_mobile=width!=1024,service_workers='block')
        ctx.route('https://*.supabase.co/**',lambda r:r.abort())
        ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(body=stub,content_type='text/javascript'))
        page=ctx.new_page();page.goto(f'http://127.0.0.1:{server.server_port}')
        if theme=='light':page.locator('#themeBtn').tap()
        page.evaluate("showAdmin();mostrarVistaAdmin('more')")
        opener=page.locator('#apAdminPosventa')
        post=page.locator('dialog.ap-post-dialog')
        opener.tap()
        expect(post).to_be_visible()
        assert post.locator('h2').evaluate("e=>getComputedStyle(e).outlineStyle==='none'")
        post.get_by_role('button',name='Cerrar',exact=True).tap()
        expect(post).to_be_hidden()
        expect(opener).not_to_be_focused()
        # Simulate native focus restoration without moving focus with a keyboard.
        opener.evaluate('e=>e.focus({preventScroll:true})')
        assert opener.evaluate("e=>getComputedStyle(e).outlineStyle==='none'")
        opener.press('Enter')
        expect(post).to_be_visible()
        post.get_by_role('button',name='Cerrar',exact=True).press('Enter')
        expect(post).to_be_hidden()
        expect(opener).to_be_focused()
        assert opener.evaluate("e=>[getComputedStyle(e).outlineStyle,getComputedStyle(e).outlineColor]")==['solid','rgb(226, 226, 226)' if theme=='dark' else 'rgb(55, 55, 55)']
        page.locator('#apGuestSupportAdminEntry').tap()
        a=page.get_by_role('dialog',name='Ayuda de compras sin cuenta')
        a.get_by_role('button',name='Cerrar',exact=True).tap()
        expect(a).to_be_hidden()
        other=page.locator('#apGuestSupportAdminEntry')
        other.evaluate('e=>e.focus({preventScroll:true})')
        assert other.evaluate("e=>getComputedStyle(e).outlineStyle==='none'")
        page.evaluate("showCustomer({full_name:'Cuenta sintética'},'00000000-0000-4000-8000-000000000002')")
        page.locator('.customer-bottom-nav [data-customer-view=account]').tap()
        mail=page.locator('#apSuggestionCustomerOpen');mail.tap()
        box=page.locator('#apSuggestionCustomer');expect(box).to_be_visible()
        box.locator('[data-aps-close]').tap()
        expect(box).to_be_hidden();expect(mail).not_to_be_focused()
        page.evaluate("showLogin('',true)")
        page.locator('#apPublicCartCount').tap()
        cart=page.locator('#apPublicCart');expect(cart).to_be_visible()
        cart.locator('[data-ap-local-back]').tap();expect(cart).to_be_hidden()
        assert page.locator('#apPublicCartCount').evaluate("e=>getComputedStyle(e).outlineStyle==='none'")
        print('PASS',width,theme,'guest, registered, admin, touch dismissal and neutral keyboard focus',flush=True)
        ctx.close()
    browser.close()
