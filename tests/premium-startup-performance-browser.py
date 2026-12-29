"""Showcase startup performance: cold/warm/retry, synthetic controlled API latency.
All backend responses and storage images are intercepted with synthetic fixtures; no writes.
"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, base64

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass

srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=Path(__file__).resolve().parents[1]))
Thread(target=srv.serve_forever,daemon=True).start()
stub=r"""
const cats=['Perfumes','Relojes','Lentes','Audífonos','Billeteras'];
const img='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/';
const rows=cats.flatMap((category,c)=>Array.from({length:8},(_,i)=>({
 id:'12345678-1234-4123-8123-'+String(c*100+i).padStart(12,'0'),
 name:category+' de prueba '+i, category, description:'Ficha de prueba', sale_price:40000+i*1000,
 available:i!==7,image_url:img+'fixture-'+c+'-'+i+'.jpg'
})));
window.calls=[];window.fixture=rows;
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:window.fxRegistered?{user:{id:'12345678-1234-4123-8123-000000000999'}}:null}}),getUser:async()=>({data:{user:{id:'12345678-1234-4123-8123-000000000999'}}}),onAuthStateChange:()=>({}),signOut:async()=>({})},
 from(name){let q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:name==='profiles'?{role:'customer',full_name:'Cliente prueba'}:{id:'12345678-1234-4123-8123-000000000998'}}),maybeSingle:async()=>({data:null}),then:(ok,bad)=>Promise.resolve({data:[]}).then(ok,bad)};return q;},
 rpc:async(n,a)=>{
  calls.push({n,a,t:performance.now()});
  if(n==='ap_public_catalogue_categories'){await new Promise(r=>setTimeout(r,650));return {data:cats.map(category=>({category}))};}
  if(n==='ap_public_catalogue')return {data:rows.filter(x=>a.p_ids?.includes(x.id))};
  if(n==='ap_public_catalogue_v2'){
   if(a?.p_available_only){
    if(window.fxFail)return {error:{code:'fixture-offline'}};
    if(window.fxEmpty)return {data:[]};
    if(window.fxTimeout&&!a?.p_category)return new Promise(()=>{});
    await new Promise(r=>setTimeout(r,a?.p_category==='Relojes'?2100:650));
   }else await new Promise(r=>setTimeout(r,950));
   let result=rows.filter(x=>!a?.p_category||x.category===a.p_category).filter(x=>!a?.p_available_only||x.available);
   if(a?.p_sort?.endsWith('desc'))result.reverse();
   return {data:result.slice(a?.p_offset||0,(a?.p_offset||0)+(a?.p_limit||30))};
  }
  return {data:[]};
 }
})};
"""
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqbsAAAAASUVORK5CYII=')

import statistics,re
baseline=os.getenv('AP_PREMIUM_BASELINE')
clock=r"""(() => {
 window.measure={};
 const watch=()=>{
  for(const id of ['apPremiumGuest','apPremiumCustomer']){
   const root=document.getElementById(id);
   if(!root||root.closest('[hidden]'))continue;
   const data=measure[id]??={visible:performance.now()};
   const hero=root.querySelector('.ap-premium-hero img');
   const tiles=Array.from(root.querySelectorAll('.ap-premium-tile-price'));
   if(hero?.classList.contains('ap-premium-product-image')&&!data.hero)data.hero=performance.now();
   if(tiles.length&&!data.first)data.first=performance.now();
   if(tiles.length&&tiles.every(el=>el.textContent!=='Ver precio')&&!data.confirmed)data.confirmed=performance.now();
  }
  requestAnimationFrame(watch);
 };
 requestAnimationFrame(watch);
})();"""
def install(c,old,registered=False):
 c.add_init_script('window.fxRegistered='+str(registered).lower())
 c.add_init_script(clock)
 c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
 c.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/png',body=png) if '/storage/' in r.request.url else r.abort())
 if old:c.route('**/ap-premium.js*',lambda r:r.fulfill(content_type='application/javascript',body=Path(baseline).read_text()))
def entry(context,root):
 page=context.new_page();page.goto(f'http://127.0.0.1:{srv.server_port}')
 page.wait_for_function("root=>!!measure[root]?.confirmed",arg=root,timeout=15000)
 data=page.evaluate('root=>measure[root]',root)
 return page,round(data['confirmed']-data['visible']),round(data['hero']-data['visible'])
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for registered,root in [(False,'apPremiumGuest'),(True,'apPremiumCustomer')]:
  before=[]
  if baseline:
   for _ in range(2):
    c=b.new_context(viewport={'width':390,'height':844},service_workers='block',reduced_motion='reduce')
    install(c,True,registered);page,ms,hero=entry(c,root);before.append(ms);c.close()
  after=[]
  for _ in range(2):
   c=b.new_context(viewport={'width':390,'height':844},service_workers='block',reduced_motion='reduce')
   install(c,False,registered);page,ms,hero=entry(c,root);after.append(ms)
   assert ms<1450,(root,ms)
   assert hero<1450,(root,hero)
   page.wait_for_function("root=>document.getElementById(root).querySelectorAll('.ap-premium-hero-dot').length>=4",arg=root,timeout=10000)
   c.close()
  print(root,'confirmed median ms',round(statistics.median(before)) if before else '-', '→',round(statistics.median(after)),flush=True)
 # Warm preview is public visuals only, no stale price; on failure user can retry.
 c=b.new_context(viewport={'width':390,'height':844},service_workers='block',reduced_motion='reduce')
 install(c,False);page,ms,_=entry(c,'apPremiumGuest')
 cached=page.evaluate("JSON.parse(localStorage.getItem('ap-premium-visual-preview-v1'))")
 assert all(set(row)=={'id','name','category','image_url'} for row in cached['rows'])
 page.add_init_script("window.fxFail=true")
 page.reload()
 expect(page.locator('#apPremiumGuest .ap-premium-tile-price').first).to_have_text('Ver precio')
 expect(page.locator('#apPremiumGuest [data-ap-premium-retry]')).to_be_visible()
 page.evaluate('window.fxFail=false')
 page.locator('#apPremiumGuest [data-ap-premium-retry]').click()
 page.wait_for_function("Array.from(document.querySelectorAll('#apPremiumGuest .ap-premium-tile-price')).some(e=>e.textContent!=='Ver precio')")
 print('PASS public visuals-only warm cache and recover from error',flush=True)
 c.close()
 # Cold timeout has visible retry. Navigation is not delayed by the request.
 c=b.new_context(viewport={'width':390,'height':844},service_workers='block',reduced_motion='reduce')
 install(c,False);c.add_init_script('window.fxTimeout=true')
 page=c.new_page();page.goto(f'http://127.0.0.1:{srv.server_port}')
 page.locator('#apPublicCatalogTab').click();expect(page.locator('#apPublicResults')).to_be_visible()
 page.locator('#apPremiumGuestHome').click()
 expect(page.locator('#apPremiumGuest [data-ap-premium-retry]')).to_be_visible(timeout=7500)
 page.evaluate('window.fxTimeout=false')
 page.locator('#apPremiumGuest [data-ap-premium-retry]').click()
 page.wait_for_function("Array.from(document.querySelectorAll('#apPremiumGuest .ap-premium-tile-price')).some(e=>e.textContent!=='Ver precio')")
 print('PASS bounded cold timeout, uninterrupted catalog navigation, retry',flush=True)
 c.close()
 # A genuinely empty successful response must clear all preview art, never
 # display stale prices or claim stock. An expired cache must not be reused.
 c=b.new_context(viewport={'width':390,'height':844},service_workers='block',reduced_motion='reduce')
 install(c,False);c.add_init_script("window.fxEmpty=true")
 page=c.new_page();page.goto(f'http://127.0.0.1:{srv.server_port}')
 page.wait_for_function("calls.some(x=>x.a?.p_available_only)")
 expect(page.locator('#apPremiumGuest .ap-premium-tile')).to_have_count(0)
 expect(page.locator('#apPremiumGuest [data-ap-premium-retry]')).to_have_count(0)
 assert page.evaluate("!localStorage.getItem('ap-premium-visual-preview-v1')")
 c.close();b.close()
 print('PASS genuinely empty available catalogue produces no phantom stock',flush=True)
