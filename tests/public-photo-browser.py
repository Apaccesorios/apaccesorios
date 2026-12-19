from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil

root = Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
fake = """
const cover=SUPABASE_PHOTO+'/draft-1c674522-c2a3-5f9e-a170-010dcbfa6dd1-01.jpg';
const alt=SUPABASE_PHOTO+'/foto-secundaria.png';
const demo={id:'11111111-1111-4111-8111-111111111111',name:'Gafas Prueba',category:'Gafas',sale_price:14000,image_url:cover};
window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})},
rpc:async(name)=>({data:name.endsWith('_gallery')?[cover,alt]:name.endsWith('_categories')?[{category:'Gafas'}]:[demo]})})};
""".replace("SUPABASE_PHOTO","'https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos'")
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for width in (320,390,1024):
        c=b.new_context(viewport={'width':width,'height':844},is_mobile=width<500,has_touch=True,service_workers='block')
        page=c.new_page(); page.set_default_timeout(5000)
        page.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=fake))
        page.route('https://*.supabase.co/**',lambda r:r.fulfill(path=root/'ap-icon-180.png',content_type='image/png') if r.request.url.endswith('/foto-secundaria.png') else r.abort())
        page.goto(f'http://127.0.0.1:{server.server_port}',wait_until='domcontentloaded')
        expect(page.locator('#apPublicCatalog')).to_be_visible()
        photo=page.get_by_role('button',name='Ver fotos de Gafas Prueba')
        photo.click()
        gal=page.locator('#apPublicGallery')
        expect(gal).to_be_visible()
        close_button=gal.get_by_role('button',name='Cerrar fotos')
        close_button.focus()
        close=close_button.bounding_box()
        title=gal.locator('header h2').bounding_box()
        stage=gal.locator('#apPublicGalleryImage').bounding_box()
        assert close['y']+close['height']+9<stage['y']
        assert title['x']+title['width']<close['x']
        back=gal.locator('header [data-ap-local-back]')
        expect(back).to_be_visible()
        assert back.bounding_box()['x'] <= stage['x']+3
        assert back.bounding_box()['y']+back.bounding_box()['height'] < stage['y']
        assert abs(stage['y']+stage['height']/2-422)<77
        gal.locator('header h2').evaluate("h=>h.textContent='Título de producto que puede seguir en varias líneas sin chocar con el cierre'")
        title=gal.locator('header h2').bounding_box()
        stage=gal.locator('#apPublicGalleryImage').bounding_box()
        assert title['y']+title['height']+8<stage['y']
        assert close_button.bounding_box()['y']+close['height']+9<stage['y']
        expect(gal.get_by_text('1 de 2')).to_be_visible()
        expect(gal.locator('img[aria-hidden]')).to_be_visible()
        page.wait_for_function("document.querySelector('#apPublicGallery img[aria-hidden]')?.naturalWidth > 0")
        gal.locator('header h2').click()
        expect(gal).to_be_visible()
        gal.locator('#apPublicNextPhoto').click()
        expect(gal.get_by_text('2 de 2')).to_be_visible()
        expect(gal.get_by_role('img',name='Gafas Prueba')).to_be_visible()
        if width<500: page.touchscreen.tap(width//2,8)
        else: page.mouse.click(width//2,8)
        expect(gal).to_be_hidden()
        expect(page.locator('#apPublicCatalog')).to_be_visible()
        photo.click()
        gal.locator('header [data-ap-local-back]').click()
        expect(gal).to_be_hidden()
        # Filtering keeps the light card preview at its normal width. The viewer uses the original.
        page.unroute('https://*.supabase.co/**')
        page.route('https://*.supabase.co/**',lambda r:r.fulfill(path=root/'ap-icon-512.png',content_type='image/png'))
        page.locator('#apPublicCategory').select_option('Gafas')
        card=page.locator('#apPublicResults article')
        expect(card).to_have_count(1)
        preview=card.locator('img')
        page.wait_for_function("document.querySelector('#apPublicResults img')?.naturalWidth > 0")
        assert preview.evaluate("i=>i.src.endsWith('-v1.webp') && i.src.includes('catalog-previews')")
        assert card.bounding_box()['width'] < page.locator('#apPublicResults').bounding_box()['width'] * .76
        photo.click()
        original=gal.get_by_role('img',name='Gafas Prueba')
        expect(original).to_be_visible()
        page.wait_for_function("document.querySelector('.ap-public-photo-frame img:not([aria-hidden])')?.naturalWidth===512")
        area=gal.locator('.ap-public-photo-frame')
        expect(area).to_have_css('touch-action','none')
        stage=gal.locator('#apPublicGalleryImage')
        assert stage.evaluate("el=>getComputedStyle(el,'::before').pointerEvents")=='none'
        assert stage.evaluate("el=>getComputedStyle(el,'::before').animationIterationCount")=='1'
        animation="document.getAnimations().find(a=>a.animationName==='ap-product-vitrina')"
        page.evaluate(f"() => {{ const a={animation}; a.pause(); a.currentTime=660; window.intro=a; }}")
        cdp=c.new_cdp_session(page)
        cdp.send('Emulation.setTouchEmulationEnabled',{'enabled':True,'maxTouchPoints':2})
        box=area.bounding_box(); x=box['x']+box['width']/2; y=box['y']+box['height']/2
        def touch(kind,points):
            cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'x':a,'y':b,'id':i} for i,(a,b) in enumerate(points)]})
        def pinch(start,end):
            touch('touchStart',[(x-start,y),(x+start,y)])
            for i in range(1,5):
                d=start+(end-start)*i/4
                touch('touchMove',[(x-d,y),(x+d,y)])
            touch('touchEnd',[])
        scale=lambda:original.evaluate("img=>new DOMMatrix(getComputedStyle(img).transform).a")
        viewport=page.evaluate("visualViewport.scale")
        pinch(20,54)
        assert 2.1 < scale() <= 3
        assert page.evaluate(f"() => ({animation})===window.intro")
        assert page.evaluate("visualViewport.scale")==viewport
        touch('touchStart',[(x,y)])
        touch('touchMove',[(x+45,y+10)])
        touch('touchEnd',[])
        assert original.evaluate("img=>new DOMMatrix(getComputedStyle(img).transform).e")>10
        pinch(54,14)
        assert scale()==1
        gal.get_by_role('button',name='Cerrar fotos').click()
        expect(gal).to_be_hidden()
        page.emulate_media(reduced_motion='reduce')
        photo.click()
        expect(gal).to_be_visible()
        assert stage.evaluate("el=>getComputedStyle(el,'::before').animationName")=='none'
        gal.get_by_role('button',name='Cerrar fotos').click()
        page.emulate_media(reduced_motion='no-preference')
        photo.click()
        expect(gal).to_be_visible()
        assert page.evaluate(f"() => !!({animation}) && ({animation})!==window.intro")
        print('OK preview (including filtered), original viewer, stable card, pinch, pan and closing',width)
        c.close()
