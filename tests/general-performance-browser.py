"""Compare v77 with a baseline checkout on a simulated slow mobile connection.
All account and inventory responses are synthetic. No production requests.
"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from time import sleep
from playwright.sync_api import sync_playwright, expect
import os, json
root=Path(__file__).resolve().parents[1]
baseline=Path(os.environ.get('AP_BASELINE_ROOT',root.parent/'ap-v76-header'))
class Slow(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        if '.js?' in self.path or '.css?' in self.path: sleep(.12)
        try: super().do_GET()
        except (BrokenPipeError,ConnectionResetError): pass
def serve(folder):
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Slow,directory=folder))
    Thread(target=server.serve_forever,daemon=True).start()
    return f'http://127.0.0.1:{server.server_port}/'
fixture=r"""
const pause=ms=>new Promise(r=>setTimeout(r,ms));
window.authReads=0;window.idReads=0;
const uid='00000000-0000-4000-8000-000000000001';
const cid='00000000-0000-4000-8000-000000000002';
const items=Array.from({length:360},(_,i)=>({id:'00000000-0000-4000-8000-'+String(i+100).padStart(12,'0'),name:i===359?'Producto Omega':'Producto '+String(i).padStart(3,'0'),category:'Perfumes',sale_price:100000,purchase_price:50000,stock:10,active:true}));
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({}),getUser:async()=>{authReads++;await pause(250);return {data:{user:{id:uid}}}}},
 from:table=>{const chain={select:()=>chain,eq:()=>chain,order:()=>chain,limit:()=>chain,in:()=>chain,
 single:async()=>{if(table==='customers')idReads++;await pause(250);return {data:table==='customers'?{id:cid}:null}},
 maybeSingle:async()=>{if(table==='customers')idReads++;await pause(250);return {data:table==='customers'?{id:cid}:null}},
 then:(f,g)=>Promise.resolve({data:[]}).then(f,g)};return chain;},
 rpc:async(name,args)=>{if(name==='admin_obtener_productos'){await pause(250);return {data:items}};if(name==='ap_public_catalogue_v2')return {data:items.slice(args.p_offset,args.p_offset+args.p_limit)};return {data:[]};}
})};
"""
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
    results=[]
    for folder in [baseline,root]:
        url=serve(folder);ctx=b.new_context(viewport={'width':390,'height':844},service_workers='block',is_mobile=True,has_touch=True)
        ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) else r.abort())
        ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=fixture))
        page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(url,wait_until='commit')
        page.wait_for_function("!document.querySelector('[data-ap-boot]:not([hidden])')")
        page.wait_for_load_state('load')
        start=page.evaluate("Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd)")
        js=page.evaluate("performance.getEntriesByType('resource').filter(x=>x.initiatorType==='script').length")
        page.evaluate("showAdmin({full_name:'Administrador'})")
        page.locator('#adminBottomNav [data-admin-view=products]').click()
        page.locator('#productList .product-card').first.wait_for()
        cards=page.locator('#productList .product-card').count()
        page.locator('#adminProductSearch').fill('Producto Omega')
        expect(page.locator('#productList .product-card')).to_have_count(1)
        expect(page.locator('#productList .product-card')).to_contain_text('Producto Omega')
        # Clear filter; render deep product on demand for Global Back.
        page.locator('#adminProductSearch').fill('')
        page.wait_for_timeout(250)
        if folder==root:
            page.evaluate("adminInventoryEnsure('00000000-0000-4000-8000-000000000459')")
            expect(page.locator('#productList .product-card').last).to_contain_text('Producto Omega')
        page.evaluate("showCustomer({full_name:'Prueba'},'00000000-0000-4000-8000-000000000001')")
        page.wait_for_timeout(950)
        reads=page.evaluate("({auth:authReads,id:idReads})")
        result={'version':folder.name,'startup_ms':start,'js_requests':js,'initial_inventory_cards':cards,'customer_identity_reads':reads,'errors':errors}
        print(json.dumps(result),flush=True);results.append(result)
        ctx.close()
    b.close()
    old,new=results
    assert new['js_requests']<=old['js_requests']//3,results
    assert new['initial_inventory_cards']<=48<old['initial_inventory_cards'],results
    assert not new['errors'],results
    assert new['customer_identity_reads']['auth']<old['customer_identity_reads']['auth'],results
