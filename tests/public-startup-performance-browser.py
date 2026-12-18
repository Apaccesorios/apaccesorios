"""Verify public catalogue renders before slow, unrelated admin code and before revalidation on a repeat visit."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from time import sleep
from playwright.sync_api import sync_playwright, expect
import os, shutil

ROOT = Path(os.environ.get("AP_PERF_ROOT") or Path(__file__).resolve().parents[1])
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
    def do_GET(self):
        if self.path.startswith('/ap-cod.js?'):
            sleep(2.1)
        try: super().do_GET()
        except (BrokenPipeError, ConnectionResetError): pass

server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=ROOT))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
fixture=r"""
let issued=0;
const item={id:'11111111-1111-4111-8111-111111111111',name:'Perfume de prueba',sale_price:100000,category:'Perfumes',available:true};
window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})},
rpc:async(name,args)=>{
 if(name==='ap_public_catalogue_categories')return {data:[{category:'Perfumes'}]};
 if(name==='ap_public_catalogue')return {data:[item]};
 if(name==='ap_public_catalogue_v2'){
   issued=performance.now();window.catalogStarted=issued;
   await new Promise(resolve=>setTimeout(resolve,1100));
   window.catalogArrived=performance.now();
   return {data:[{...item,sale_price:sessionStorage.getItem('changed-price')?120000:100000}]};
 }
 return {data:[]};
}})};
const measure=new MutationObserver(()=>{
 const row=document.querySelector('#apPublicResults .ap-public-product');
 if(row&&!window.firstProductPaint){
  requestAnimationFrame(()=>{window.firstProductPaint ||= performance.now()});
 }
});
measure.observe(document.getElementById('apPublicResults'),{childList:true});
"""
baseline=os.environ.get("AP_PERF_BASELINE")=="1"
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    ctx=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,service_workers='block')
    ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=fixture))
    ctx.route('https://*.supabase.co/**',lambda r:r.abort())
    page=ctx.new_page()
    card=page.locator('#apPublicResults .ap-public-product')
    add=card.get_by_role('button',name='Agregar')
    page.goto(base,wait_until='commit')
    expect(card).to_be_visible()
    expect(add).to_be_enabled()
    page.wait_for_function('window.firstProductPaint')
    cold=page.evaluate('({request:Math.round(catalogStarted),paint:Math.round(firstProductPaint)})')
    print('cold',cold)
    if not baseline:
        assert cold['paint'] < 2000, cold
    page.evaluate("sessionStorage.setItem('changed-price','true')")
    page.reload(wait_until='commit')
    expect(card).to_be_visible()
    page.wait_for_function('window.firstProductPaint')
    repeat=page.evaluate('({request:Math.round(catalogStarted),paint:Math.round(firstProductPaint)})')
    print('repeat',repeat)
    if not baseline:
        expect(add).to_be_disabled()
        expect(card).to_contain_text('100.000')
        assert page.evaluate('!window.catalogArrived')
        expect(card).to_contain_text('120.000')
        expect(add).to_be_enabled()
        assert repeat['paint'] < 800, repeat
    ctx.close();browser.close()
