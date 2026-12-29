"""Shared-photo opening motion: genuine catalogue gestures only, never a gate to the detail."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
pid='11111111-1111-4111-8111-111111111111'
missing='22222222-2222-4222-8222-222222222222'
cover='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/motion-fixture.jpg'
photo='<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#d6ad55"/></svg>'
stub=f"""
const product={{id:'{pid}',name:'Producto con foto',sale_price:100000,available:true,active:true,image_url:'{cover}',category:'Perfumes',description:'Descripción de prueba'}};
const other={{...product,id:'{missing}',name:'Producto sin foto',image_url:null}};
window.supabase={{createClient:()=>({{
 auth:{{getSession:async()=>({{data:{{session:null}}}}),onAuthStateChange:()=>({{}}),getUser:async()=>({{data:{{user:null}}}})}},
 rpc:async(name,args={{}})=>{{
  if(name==='ap_public_catalogue_categories')return {{data:[{{category:'Perfumes'}}]}};
  if(name==='ap_public_catalogue_gallery')return {{data:args.p_id===product.id?[product.image_url]:[]}};
  if(name==='ap_public_catalogue_v2')return {{data:[product,other]}};
  if(name==='ap_public_catalogue_detail'){{
    if(window.detailDelay)await new Promise(r=>setTimeout(r,window.detailDelay));
    return {{data:[product,other].filter(p=>p.id===args.p_id)}};
  }}
  if(name==='ap_public_catalogue'){{
    if(window.detailDelay)await new Promise(r=>setTimeout(r,window.detailDelay));
    return {{data:[product,other].filter(p=>args.p_ids?.includes(p.id))}};
  }}
  return {{data:[]}};
 }}
}})}};
"""
spy="""
window.apMotionEvents=[];
const nativeAnimate=Element.prototype.animate;
Element.prototype.animate=function(frames,options){
 if(this.classList.contains('ap-detail-opening-layer')) {
  apMotionEvents.push({frames,duration:options.duration,aria:this.getAttribute('aria-hidden'),pointer:getComputedStyle(this).pointerEvents});
 }
 return nativeAnimate.call(this,frames,options);
};
"""
def context(browser,w,reduce=False):
    c=browser.new_context(viewport={'width':w,'height':844},is_mobile=w<500,has_touch=w<500,service_workers='block', reduced_motion='reduce' if reduce else 'no-preference')
    c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
    c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
    c.route(cover,lambda r:r.fulfill(content_type='image/svg+xml',body=photo))
    c.add_init_script(spy)
    return c
def product_button(page,id=pid):
    card=page.locator(f'#apPublicResults [data-ap-back-product="{id}"]')
    expect(card).to_be_visible()
    card.evaluate("(card)=>card.scrollIntoView({block:'center'})")
    if id==pid:
        page.wait_for_function("(id)=>{const photo=document.querySelector('#apPublicResults [data-ap-back-product=\"'+id+'\"] img');return photo?.complete&&photo.naturalWidth>0;}",arg=id)
    return card.locator('.ap-catalog-name')

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
    for w in (320,390,1024):
        c=context(b,w);page=c.new_page();page.set_default_timeout(7000)
        page.goto(base);page.locator('#apPublicCatalogTab').click()
        trigger=product_button(page)
        # The detail is opened immediately; the photo flight happens only when loaded.
        trigger.click()
        detail=page.locator('#apProductDetail')
        expect(detail).to_be_visible()
        expect(detail.locator('.ap-detail-name')).to_have_text('Producto con foto')
        page.wait_for_function('apMotionEvents.length===1')
        events=page.evaluate('apMotionEvents')
        assert events[0]['duration']==280 and events[0]['aria']=='true' and events[0]['pointer']=='none',events
        frames=events[0]['frames']
        assert float(frames[0]['width'][:-2])<float(frames[-1]['width'][:-2]),frames
        expect(detail.get_by_role('button',name='Agregar al carrito')).to_be_enabled()
        expect(detail.locator('.ap-detail-opening-layer')).to_have_count(0)
        detail.get_by_role('button',name='Cerrar ficha').click()
        expect(detail).to_be_hidden()
        # Programmatic/deep-link opens do not animate from an unrelated thumbnail.
        page.evaluate(f"apProductShare.open('{pid}')")
        expect(detail.locator('.ap-detail-name')).to_have_text('Producto con foto')
        expect(detail.locator('.ap-product-detail-photo img')).to_have_attribute('src',cover)
        assert page.evaluate('apMotionEvents.length')==1
        detail.get_by_role('button',name='Cerrar ficha').click()
        # Missing photo must not generate a decorative layer.
        product_button(page,missing).click()
        expect(detail.locator('.ap-detail-name')).to_have_text('Producto sin foto')
        expect(detail.get_by_text('Foto no disponible')).to_be_visible()
        assert page.evaluate('apMotionEvents.length')==1
        detail.get_by_role('button',name='Cerrar ficha').click()
        # Slow authoritative fetch: keep the loading state visible; never delay modal or
        # start a disorienting late animation after the original gesture is stale.
        page.evaluate('window.detailDelay=950')
        trigger=product_button(page);trigger.click()
        expect(detail).to_be_visible(timeout=300)
        expect(detail.get_by_text('Consultando producto…')).to_be_visible(timeout=300)
        expect(detail.locator('.ap-detail-name')).to_have_text('Producto con foto')
        page.wait_for_timeout(300)
        assert page.evaluate('apMotionEvents.length')==1
        detail.get_by_role('button',name='Cerrar ficha').click()
        c.close()
        print('PASS',w,'actual flight, no loading delay, direct/missing/slow paths',flush=True)
    c=context(b,390,True);page=c.new_page();page.goto(base);page.locator('#apPublicCatalogTab').click()
    product_button(page).click();detail=page.locator('#apProductDetail')
    expect(detail.locator('.ap-detail-name')).to_have_text('Producto con foto')
    page.wait_for_timeout(350)
    assert page.evaluate('apMotionEvents.length')==0
    expect(detail.locator('.ap-product-detail-photo img')).to_be_visible()
    c.close()
    # Closing early must clean up the overlay and preserve later opening behavior.
    c=context(b,390);page=c.new_page();page.goto(base);page.locator('#apPublicCatalogTab').click();product_button(page).click()
    page.wait_for_function('apMotionEvents.length===1')
    page.evaluate("document.querySelector('#apProductDetail').close()")
    expect(page.locator('#apProductDetail .ap-detail-opening-layer')).to_have_count(0)
    page.evaluate(f"apProductShare.open('{pid}')")
    expect(page.locator('#apProductDetail .ap-detail-name')).to_have_text('Producto con foto')
    expect(page.locator('#apProductDetail .ap-product-detail-photo img')).to_be_visible()
    assert page.evaluate('apMotionEvents.length')==1
    c.close();b.close()
    print('PASS reduced motion and early close',flush=True)
