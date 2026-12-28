"""The visual storefront changes on each visit, uses live available products and full-bleed pictures."""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os,base64
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*_):pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=Path(__file__).resolve().parents[1]))
Thread(target=srv.serve_forever,daemon=True).start()
stub=r"""
const categories=['Perfumes','Relojes','Tecnología'];
const img='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/';
const rows=categories.flatMap((category,c)=>Array.from({length:12},(_,i)=>({
 id:'12345678-1234-4123-8123-'+String(c*100+i).padStart(12,'0'),
 name:category+' de prueba '+i,category,description:'Ficha de prueba',sale_price:40000+i*1000,
 available:i!==11,image_url:img+'fixture-'+c+'-'+i+'.jpg'
})));
window.rows=rows;window.calls=[];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'12345678-1234-4123-8123-000000000999'}}}),onAuthStateChange:()=>({})},
 from(name){let q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:{id:'12345678-1234-4123-8123-000000000998'}}),maybeSingle:async()=>({data:null}),then:(ok,bad)=>Promise.resolve({data:[]}).then(ok,bad)};return q;},
 rpc:async(n,a)=>{
  calls.push({n,a});
  if(n==='ap_public_catalogue_categories')return {data:categories.map(category=>({category}))};
  if(n==='ap_public_catalogue')return {data:rows.filter(x=>a.p_ids?.includes(x.id))};
  if(n==='ap_public_catalogue_v2'){
   let result=rows.filter(x=>!a?.p_category||x.category===a.p_category).filter(x=>!a?.p_available_only||x.available);
   if(a?.p_sort?.endsWith('desc'))result.reverse();
   return {data:result.slice(a?.p_offset||0,(a?.p_offset||0)+(a?.p_limit||30))};
  }
  return {data:[]};
 }
})};
"""
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqbsAAAAASUVORK5CYII=')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for w in [320,390,430,1024]:
  c=b.new_context(viewport={'width':w,'height':844},service_workers='block',has_touch=w<500)
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/png',body=png) if '/storage/' in r.request.url else r.abort())
  page=c.new_page();page.set_default_timeout(7000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(f'http://127.0.0.1:{srv.server_port}')
  tiles=page.locator('#apPremiumGuest .ap-premium-tile');expect(tiles).to_have_count(6)
  def selection():
   return tiles.evaluate_all("xs=>xs.map(x=>x.getAttribute('aria-label'))")
  first=selection();assert len(set(first))==6 and not any(x.endswith('11') for x in first)
  for theme in ['dark','light']:
   page.evaluate("(theme)=>document.body.classList.toggle('light',theme==='light')",theme)
   image=tiles.first.locator('img');expect(image).to_have_css('object-fit','cover')
   assert image.evaluate("e=>{const a=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect();return Math.abs(a.width-b.width)<1&&Math.abs(a.height-b.height)<1}"),w
   cards=tiles.evaluate_all("""xs=>xs.map(x=>{const photo=x.querySelector('.ap-premium-tile-photo'), name=x.querySelector('.ap-premium-tile-name'), price=x.querySelector('.ap-premium-tile-price');const r=x.getBoundingClientRect(), p=price.getBoundingClientRect(), f=photo.getBoundingClientRect(), n=name.getBoundingClientRect();return {top:p.top,bottom:p.bottom,covered:Math.abs(f.top-r.top-1)<1.5 && Math.abs(f.width-r.width+2)<1.5 && Math.abs(p.width-r.width+2)<1.5 && Math.abs(p.bottom-r.bottom+1)<1.5 && Math.abs(n.bottom-p.top)<1.5,bg:getComputedStyle(price).backgroundColor,color:getComputedStyle(price).color,overflow:getComputedStyle(x).overflow,border:getComputedStyle(x).borderTopWidth}})""")
   assert all(x['covered'] and x['bg']=='rgb(227, 183, 93)' and x['color']=='rgb(23, 18, 10)' and x['overflow']=='hidden' and x['border']=='1px' for x in cards),(w,theme,cards)
   assert max(x['top'] for x in cards)-min(x['top'] for x in cards)<1.5,(w,theme,cards)
  # No rotation on ordinary category/render updates; only on a new app entry.
  page.locator('#apPremiumGuestHome').click();assert selection()==first
  page.reload();expect(tiles).to_have_count(6)
  second=selection();assert set(first)!=set(second),(first,second)
  assert not set(first)&set(second),(first,second)
  assert all(not x.endswith('11') for x in second)
  page.locator('#apPublicCatalogTab').click();expect(page.locator('#apPremiumGuest')).to_be_hidden()
  page.locator('#apPremiumGuestHome').click()
  page.wait_for_function("(first)=>{const rows=[...document.querySelectorAll('#apPremiumGuest .ap-premium-tile')].map(x=>x.getAttribute('aria-label'));return rows.length===6&&rows.some(x=>!first.includes(x));}",arg=second)
  third=selection();assert not set(second)&set(third)
  page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'))")
  page.wait_for_function("(prior)=>[...document.querySelectorAll('#apPremiumGuest .ap-premium-tile')].some(x=>!prior.includes(x.getAttribute('aria-label')))",arg=third)
  third=selection()
  page.evaluate("showCustomer({full_name:'Cliente de prueba'},'12345678-1234-4123-8123-000000000999')")
  client=page.locator('#apPremiumCustomer .ap-premium-tile');expect(client).to_have_count(6)
  page.wait_for_function("(prior)=>[...document.querySelectorAll('#apPremiumCustomer .ap-premium-tile')].some(x=>!prior.includes(x.getAttribute('aria-label')))",arg=third)
  assert not errors,errors
  print('PASS',w,'full-bleed both themes, new app entry/return rotates, no unavailable or duplicate cards, client also rotates',flush=True)
  c.close()
 b.close()
