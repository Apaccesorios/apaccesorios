"""Exercise parallel first-page loading, API fallback and original-photo zoom."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from time import sleep
from playwright.sync_api import sync_playwright, expect
import json, os, shutil

root=Path(os.environ.get('AP_PERF_ROOT',Path(__file__).resolve().parents[1]))
class SlowApp(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
    def do_GET(self):
        if self.path.startswith('/app.js?'): sleep(.8)
        try: super().do_GET()
        except (BrokenPipeError,ConnectionResetError): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SlowApp,directory=root))
Thread(target=server.serve_forever,daemon=True).start()

photo='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/ap-perfumes-dic18-ind-01.jpg'
item=dict(id='11111111-1111-4111-8111-111111111111',name='Perfume de prueba',
          sale_price=100000,category='Perfumes',available=True,image_url=photo)
fake='''window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})},rpc:async(name,args={})=>{
if(name==='ap_public_catalogue_v2'){
if(!args.p_available_only)window.sdkCalls=(window.sdkCalls||0)+1;await new Promise(r=>setTimeout(r,650));return {data: ITEMS};
}
if(name==='ap_public_catalogue_categories')return {data:[{category:'Perfumes'}]};
return {data:[]};
}})};'''.replace('ITEMS',json.dumps([item]))
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for fail in (False, True):
        c=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,service_workers='block')
        page=c.new_page()
        count=[]
        page.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=fake))
        def first(r):
            count.append(r.request.post_data_json)
            r.fulfill(status=503 if fail else 200,json=[item],headers={'access-control-allow-origin':'*'})
        page.route('**/rest/v1/rpc/ap_public_catalogue_v2',first)
        page.route('**/storage/v1/object/public/productos/**',lambda r:r.fulfill(path=root/'ap-icon-512.png',content_type='image/png'))
        page.goto(f'http://127.0.0.1:{server.server_port}',wait_until='commit')
        card=page.locator('#apPublicResults article')
        expect(card.get_by_role('button',name='Agregar')).to_be_enabled()
        timing=page.evaluate('Math.round(performance.now())')
        baseline=os.getenv('AP_PERF_BASELINE')=='1'
        print('fallback' if fail else 'first page',timing,'ms',flush=True)
        if not baseline:
            assert count == [{'p_offset':0,'p_limit':30}]
            # Available-only home carousel requests are separate from the initial catalogue fallback.
            assert page.evaluate('window.sdkCalls||0')==int(fail)
            page.wait_for_function("document.querySelector('#apPublicResults img')?.naturalWidth > 0")
            assert '-v1.webp' in card.locator('img').get_attribute('src')
            page.locator('#apPublicCategory').select_option('Perfumes')
            expect(card.get_by_role('button',name='Agregar')).to_be_enabled()
            assert '-v1.webp' in card.locator('img').get_attribute('src')
            card.get_by_role('button',name='Ver fotos de Perfume de prueba').click()
            expect(page.locator('#apPublicGallery').get_by_role('img',name='Perfume de prueba')).to_be_visible()
        c.close()
    b.close()
