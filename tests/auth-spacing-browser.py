from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil

root=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
stub="""
window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),
onAuthStateChange:()=>({})},rpc:async()=>({data:[]})})};
"""
def balanced(before, after, minimum=13, maximum=17):
    a,b=before.bounding_box(),after.bounding_box()
    assert a and b
    assert minimum<=b['y']-a['y']-a['height']<=maximum,(a,b)
    assert abs(a['x']-b['x'])<1 and abs(a['width']-b['width'])<1,(a,b)
def sane(form):
    assert form.evaluate('f => f.scrollWidth <= f.clientWidth + 1')
    assert form.locator('button[type=submit]').bounding_box()['height']>=44

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for w in (320,390,1024):
        for light in (False,True):
            c=browser.new_context(viewport={'width':w,'height':815},has_touch=w<500,is_mobile=w<500,service_workers='block')
            c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
            c.route('https://*.supabase.co/**',lambda r:r.abort())
            page=c.new_page();page.set_default_timeout(6000)
            page.goto(base,wait_until='domcontentloaded')
            expect(page.get_by_role('heading',name='Nuestro catálogo')).to_be_visible()
            theme=page.locator('#themeBtn')
            if light: theme.click()
            page.locator('#apPublicCredit').click()
            expect(page.locator('#registerForm')).to_be_hidden()
            expect(page.locator('#apCreditIntro')).to_be_visible()
            page.locator('#apCreditContinue').click()
            register=page.locator('#registerForm')
            expect(register).to_be_visible(); sane(register)
            balanced(page.locator('[data-ap-register-back]'),register)
            balanced(register.locator('#registerCity'),register.locator('#registerBtn'))
            page.locator('#backToLoginBtn').click()
            login=page.locator('#loginForm')
            expect(login).to_be_visible();sane(login)
            balanced(page.locator('#apPublicCatalogOpen'),login)
            balanced(login.locator('#forgotPasswordBtn'),login.locator('button[type=submit]'))
            page.evaluate('showResetPassword()')
            reset=page.locator('#resetPasswordForm')
            expect(reset).to_be_visible();sane(reset)
            balanced(reset.locator('#confirmNewPassword'),reset.locator('button[type=submit]'))
            c.close()
            print('PASS spacing/alignment: register, sign-in, password reset;',w,'light' if light else 'dark')
