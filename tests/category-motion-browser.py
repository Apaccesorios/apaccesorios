"""Category reveal: real guest/registered catalog render with synthetic data; no writes."""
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
const id='b636c3a7-195f-4763-9bdf-966ced4009ea';
const item={id,name:'Emeer · Presentación dorada',category:'Perfumes',description:'Descripción de prueba',sale_price:180000,available:true,image_url:'https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/ap-perfumes-dic22-emeer.jpg'};
const other={...item,id:'0f68255b-7feb-4836-b3a2-ac8028483a24',name:'Reloj de prueba',category:'Relojes',sale_price:80000};
window.fx=[item,other];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'00000000-0000-4000-8000-000000000001'}}}),onAuthStateChange:()=>({}),signOut:async()=>({})},
 from(name){let q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:{id:'00000000-0000-4000-8000-000000000002'}}),maybeSingle:async()=>({data:null}),then:(ok,bad)=>Promise.resolve({data:[]}).then(ok,bad)};return q;},
 rpc:async(n,a)=>{
  if(n==='ap_public_catalogue_categories')return {data:[{category:'Perfumes'},{category:'Relojes'}]};
  if(n==='ap_public_catalogue')return {data:fx.filter(x=>a.p_ids.includes(x.id)).map(({available,...p})=>p)};
  if(n==='ap_public_catalogue_v2'){
   if(window.apMotionRapid&&a?.p_category==='Relojes')await new Promise(resolve=>setTimeout(resolve,280));
   return {data:fx.filter(x=>!a?.p_category||x.category===a.p_category)};
  }
  if(n==='ap_public_catalogue_gallery')return {data:[item.image_url]};
  return {data:[]}
 }
})};
"""
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqbsAAAAASUVORK5CYII=')
observe="""(() => {
  const native=Element.prototype.animate;
  window.apMotionEvents=[];
  Element.prototype.animate=function(frames,options){
    const a=native.call(this,frames,options);
    if(['apPublicResults','customerCatalog'].includes(this.id)){
      const event={id:this.id,text:this.textContent,duration:options.duration,cancelled:false};
      const cancel=a.cancel.bind(a);
      a.cancel=()=>{event.cancelled=true;cancel();};
      apMotionEvents.push(event);
    }
    return a;
  };
})();"""
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width,theme,reduced in [(320,'dark',False),(390,'light',False),(390,'dark',True)]:
  c=b.new_context(viewport={'width':width,'height':844},service_workers='block',has_touch=True,reduced_motion='reduce' if reduced else 'no-preference')
  c.add_init_script(observe)
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/png',body=png) if '/storage/' in r.request.url else r.abort())
  page=c.new_page()
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(f'http://127.0.0.1:{srv.server_port}')
  if theme=='light':page.evaluate("document.body.classList.add('light')")
  guest=page.locator('#apPremiumGuest')
  expect(guest.locator('.ap-premium-tile')).to_have_count(2)
  guest.get_by_role('button',name='Relojes',exact=True).click()
  results=page.locator('#apPublicResults')
  expect(results).to_contain_text('Reloj de prueba')
  assert page.evaluate("apMotionEvents.filter(x=>x.id==='apPublicResults').length") == int(not reduced)
  page.evaluate("""() => {
   apMotionEvents.length=0;window.apMotionRapid=true;
   const select=document.getElementById('apPublicCategory');
   for(const value of ['','Relojes','Perfumes']){
    select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
   }
  }""")
  expect(results).to_contain_text('Emeer')
  page.wait_for_timeout(330)
  expect(results).not_to_contain_text('Reloj de prueba')
  actual=page.evaluate("apMotionEvents.filter(x=>x.id==='apPublicResults')")
  assert len(actual)==int(not reduced) and all(x['duration']==170 and 'Emeer' in x['text'] for x in actual),actual
  page.evaluate("showCustomer({full_name:'Cliente pruebas'},'00000000-0000-4000-8000-000000000001')")
  registered=page.locator('#apPremiumCustomer')
  expect(registered.locator('.ap-premium-tile')).to_have_count(2)
  registered.get_by_role('button',name='Relojes',exact=True).click()
  client=page.locator('#customerCatalog')
  expect(client).to_contain_text('Reloj de prueba')
  assert page.evaluate("apMotionEvents.filter(x=>x.id==='customerCatalog').length") == int(not reduced)
  result=page.evaluate("""() => {
   apMotionEvents.length=0;
   const select=document.getElementById('customerCategory');
   const list=document.getElementById('customerCatalog');
   for(const value of ['','Relojes','Perfumes']){
    select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
   }
   return list.textContent;
  }""")
  assert 'Emeer' in result and 'Reloj de prueba' not in result,result
  actual=page.evaluate("apMotionEvents.filter(x=>x.id==='customerCatalog')")
  assert len(actual)==(0 if reduced else 3) and all(x['cancelled'] for x in actual[:-1]),actual
  assert not errors,errors
  print(f'PASS {width} {theme} reduced={reduced}: category results immediate, latest wins, transition cleanup',flush=True)
  c.close()
 b.close()
