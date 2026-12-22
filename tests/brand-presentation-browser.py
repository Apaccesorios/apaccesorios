"""Verify the selected AP logo, install assets and shared header on narrow and wide screens."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
import json, os, shutil, re

root = Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
fixture = """
const p={id:'11111111-1111-4111-8111-111111111111',name:'Producto de prueba',category:'Perfumes',sale_price:100000,available:true};
window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({}),getUser:async()=>({data:{user:null}})},
rpc:async name=>({data:name.endsWith('_categories')?[{category:'Perfumes'}]:[p]})})};
"""
manifest=json.loads((root/'manifest.webmanifest').read_text())
assert manifest['start_url']=='./index.html'
assert [i['purpose'] for i in manifest['icons']]==['any','any','maskable']
from PIL import Image
for icon in manifest['icons']:
    assert Image.open(root/urlsplit(icon['src']).path).size==tuple(map(int,icon['sizes'].split('x')))
assert Image.open(root/'ap-brand-share-v72.jpg').size==(1200,630)
worker=(root/'sw.js').read_text()
for asset in (['ap-icon-180.png?v=3','icon.svg?v=3','manifest.webmanifest?v=3']+[i['src'] for i in manifest['icons']]):
    assert repr('./'+asset) in worker
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for width in [320, 390, 430, 510, 932]:
        for light in [False,True]:
            c=browser.new_context(viewport={'width':width,'height':844},is_mobile=width<500,has_touch=width<500,service_workers='block')
            c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
            c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=fixture))
            c.add_init_script("localStorage.setItem('ap-tema', '"+('light' if light else 'dark')+"');")
            page=c.new_page();page.goto(base);expect(page.locator('#apPublicResults article')).to_be_visible()
            expect(page.locator('[data-ap-boot]')).to_be_hidden()
            page.wait_for_function("document.querySelector('.logo img').naturalWidth===192")
            assert page.locator('.logo img').get_attribute('src')=='ap-icon-192.png?v=3'
            assert page.locator('[data-ap-boot] img').get_attribute('src')=='ap-icon-192.png?v=3'
            assert page.locator('meta[property="og:image"]').get_attribute('content').endswith('/ap-brand-share-v72.jpg')
            instagram=page.locator('a.ap-brand-instagram')
            expect(instagram).to_be_visible()
            assert instagram.get_attribute('href')=='https://www.instagram.com/apaccesorioscartago/'
            assert instagram.get_attribute('target')=='_blank'
            assert instagram.get_attribute('rel')=='noopener noreferrer'
            assert instagram.bounding_box()['height']>=24
            # Confirm browser opens a separate tab at the official URL. Use a local fixture,
            # not a real Instagram session; the existing page remains on the store.
            if width==390 and not light:
                c.route('https://www.instagram.com/apaccesorioscartago/',lambda r:r.fulfill(content_type='text/html',body='Official profile fixture'))
                with page.expect_popup() as popup_info:
                    instagram.click()
                popup=popup_info.value
                popup.wait_for_load_state()
                assert popup.url=='https://www.instagram.com/apaccesorioscartago/'
                assert page.url.startswith(base)
                popup.close()
            whatsapp=page.locator('a.ap-brand-whatsapp')
            expect(whatsapp).to_be_visible()
            assert whatsapp.get_attribute('href')=='https://wa.me/573000550542'
            assert whatsapp.get_attribute('target')=='_blank'
            assert whatsapp.get_attribute('rel')=='noopener noreferrer'
            assert whatsapp.bounding_box()['height']>=24
            if width==390 and not light:
                c.route('https://wa.me/573000550542',lambda r:r.fulfill(content_type='text/html',body='WhatsApp fixture'))
                with page.expect_popup() as popup_info:
                    whatsapp.click()
                popup=popup_info.value
                popup.wait_for_load_state()
                assert popup.url=='https://wa.me/573000550542'
                assert page.url.startswith(base)
                popup.close()
            facebook=page.locator('a.ap-brand-facebook')
            expect(facebook).to_be_visible()
            assert facebook.get_attribute('href')=='https://www.facebook.com/share/1Fn5gBiM2o/?mibextid=wwXIfr'
            assert facebook.get_attribute('target')=='_blank'
            assert facebook.get_attribute('rel')=='noopener noreferrer'
            assert facebook.bounding_box()['height']>=24
            assert instagram.bounding_box()['x']+instagram.bounding_box()['width']<=facebook.bounding_box()['x']
            assert facebook.bounding_box()['x']+facebook.bounding_box()['width']<=whatsapp.bounding_box()['x']
            if width==390 and not light:
                c.route('https://www.facebook.com/share/1Fn5gBiM2o/?mibextid=wwXIfr',lambda r:r.fulfill(content_type='text/html',body='Facebook fixture'))
                with page.expect_popup() as popup_info:
                    facebook.click()
                popup=popup_info.value
                popup.wait_for_load_state()
                assert popup.url=='https://www.facebook.com/share/1Fn5gBiM2o/?mibextid=wwXIfr'
                assert page.url.startswith(base)
                popup.close()
            assert page.locator('.ap-brand-subline a').evaluate_all('(links)=>links.map(a=>a.className)')==['ap-brand-instagram','ap-brand-facebook','ap-brand-whatsapp']
            # Guest header and compact back header: no overlap or clipping.
            for back in [False,True]:
                page.evaluate("document.querySelector('#apAppBack').hidden = "+str(not back).lower())
                logo=page.locator('.logo img').bounding_box()
                brand=page.locator('.brand').bounding_box()
                actions=page.locator('.ap-header-actions').bounding_box()
                assert abs(logo['width']-logo['height'])<1,(width,logo)
                assert logo['x']>=0 and logo['x']+logo['width']<=actions['x'],(width,logo,actions)
                assert brand['x']+brand['width']<=actions['x']+1,(width,brand,actions)
                assert instagram.bounding_box()['x']+instagram.bounding_box()['width']<=facebook.bounding_box()['x']
                assert facebook.bounding_box()['x']+facebook.bounding_box()['width']<=whatsapp.bounding_box()['x']
                nav=page.locator('.ap-brand-subline').bounding_box()
                assert nav['x']<=brand['x']+1 and nav['x']+nav['width']>=actions['x']+actions['width']-1,(width,nav,brand,actions)
                assert nav['y']>=max(logo['y']+logo['height'],actions['y']+actions['height'])-1
                sizes=[a.bounding_box()['width'] for a in (instagram,facebook,whatsapp)]
                assert max(sizes)-min(sizes)<1.1,sizes
                for a in (instagram,facebook,whatsapp):
                    expect(a.locator('span')).to_be_visible()
                    assert a.bounding_box()['y']>=nav['y'] and a.bounding_box()['y']+a.bounding_box()['height']<=nav['y']+nav['height']+1
                    label=a.locator('span').bounding_box()
                    assert label['x']>=a.bounding_box()['x'] and label['x']+label['width']<=a.bounding_box()['x']+a.bounding_box()['width']+1
                assert page.locator('.topbar').bounding_box()['height']==94
                assert page.locator('.brand strong').bounding_box()['x']+page.locator('.brand strong').bounding_box()['width']<=actions['x']+1
                assert instagram.bounding_box()['height']>=24 and whatsapp.bounding_box()['height']>=24
                assert actions['x']+actions['width']<=width+1,(width,actions)
                assert page.evaluate("document.documentElement.scrollWidth")<=width+1,width
            if width==390:
                page.screenshot(path=str(root/('preview-brand-light.png' if light else 'preview-brand-dark.png')))
            c.close()
            print('PASS',width,'light' if light else 'dark')
    browser.close()
print('PASS branding, manifest, social preview, fixed widths and no logo overlap')
