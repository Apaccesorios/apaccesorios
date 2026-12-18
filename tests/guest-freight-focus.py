from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os,shutil

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass

root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)))
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}'
stub=r"""
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
let guestSession=null,mode='',state='',counter=0;
const accessToken=()=>btoa('{}')+'.'+btoa(JSON.stringify({role:GC.badRole?'authenticated':'ap_guest',is_anonymous:true}))+'.test';
window.GC={enable:0,clear:0,calls:[],flag:false,decline:false,setState:s=>{state=s;}};
window.apPublicCatalog={
 enableCheckout:()=>GC.enable++,
 clearCart:()=>GC.clear++,
 showCart:()=>{GC.back=true;},
 getCart:()=>[{product_id:id(12),quantity:2,name:'Producto de prueba',sale_price:'32000.50'}]
};
window.guestOpen=()=>document.dispatchEvent(new CustomEvent('ap:guest-checkout',{detail:{items:apPublicCatalog.getCart()}}));
function result(){return {sale_id:id(90+counter),total:64001,payment_mode:mode,state,order_status:['confirmed','preparing','shipped','delivered','cancelled'].includes(state)?state:'pending',created_at:'2026-12-18T15:40:00Z',expires_at:mode==='transferencia'?new Date(Date.now()+600000).toISOString():null,
  payment_method:state==='awaiting_payment'?{id:id(5),name:'Transferencia test',entity:'Banco de prueba',account_number:'TEST-4242',account_holder:'AP prueba',account_type:'Ahorros',instructions:'Referencia de experimentación'}:null}}
window.supabase={createClient:(url,key,options)=>{
  const isGuest=options?.auth?.storageKey==='ap-guest-checkout-auth-v1';
  if(isGuest){
    const key='synthetic-receipt-storage-test';
    options.auth.storage.setItem(key,JSON.stringify({access_token:'fixture',user:{user_metadata:{ap_guest_turnstile_receipt:'synthetic'}}}));
    const saved=JSON.parse(sessionStorage.getItem(key));
    GC.calls.push(['client',saved.access_token==='fixture'&&!('ap_guest_turnstile_receipt' in saved.user.user_metadata),options.auth.detectSessionInUrl]);
    options.auth.storage.removeItem(key);
  }
  return {
    functions:{invoke:async(name,args)=>{GC.calls.push(['edge',name,args]);return GC.denyEdge?{error:{message:'Fixture denied'}}:{data:{receipt:'a'.repeat(64)}};}},
    auth:{getSession:async()=>({data:{session:isGuest?guestSession:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({}),
      signInAnonymously:async(v)=>{
        if(!isGuest)throw Error('main auth touched');
        GC.calls.push(['auth',v]);
        guestSession={user:{id:id(400),is_anonymous:true},access_token:accessToken()};
        return {data:{session:guestSession}};
      }
    },
    from(){const q={select:()=>q,order:()=>q,eq:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),single:async()=>({data:null}),then:(resolve,reject)=>Promise.resolve({data:[]}).then(resolve,reject)};return q;},
    channel(){const c={on:()=>c,subscribe:()=>c};return c;},
    storage:{from(bucket){return {upload:async(path,file,options)=>{
        GC.calls.push(['upload',bucket,path,file.size,options]);
        return {data:{path}};
    }};}},
    rpc:async(name,args)=>{
      if(name.startsWith('ap_guest_'))GC.calls.push([name,args]);
      if(name==='ap_guest_order_create'||name==='ap_guest_order_create_referred'){
        if(GC.blockTransfer)return {error:{code:'22023',message:'Ya tienes un pedido pendiente de transferir. Ábrelo en Pedidos para continuarlo o cancelarlo.'}};
        if(GC.decline)return {error:{code:'22023',message:'El total cambió'}};
        mode=args.p_payment_mode;state=mode==='transferencia'?'awaiting_payment':'pending';counter++;
        return {data:result()};
      }
      if(name==='ap_guest_order_for_attempt')return {data:null};
      if(name==='ap_guest_attach_proof'){state='proof_pending';return {data:result()};}
      if(name==='ap_guest_orders')return {data:[result()]};
      if(name==='ap_guest_get_order')return {data:result()};
      if(name==='ap_guest_confirm_receipt'){if(GC.rejectReceipt)return {data:false};state='delivered';return {data:true};}
      if(name==='ap_guest_review_items')return {data:state==='delivered'?[{sale_item_id:id(700),product_name:'Producto de prueba',published:!!GC.published}]:[]};
      if(name==='ap_guest_publish_review'){if(state!=='delivered'||args.p_public_consent!==true)return {error:{code:'42501'}};GC.published=true;return {data:id(701)};}

      return {data:[]};
    }
  };
}};
"""
def fake_mode(ctx,enabled=True,wire=True):
    if enabled:
        ctx.route('**/ap-captcha-config.js*',lambda r:r.fulfill(content_type='application/javascript',
            body="window.apCaptchaConfig={siteKey:'fixture',allowedOrigin:location.origin,guestCheckout:true,guestTransfer:"+str(wire).lower()+"};"))
    ctx.route('https://challenges.cloudflare.com/**',lambda r:r.fulfill(content_type='application/javascript',body="""window.turnstile={render(el,options){GC.calls.push(['captcha',options.action]);options.callback('mock-turnstile-token');return 1;},remove(){}};"""))
def fill(d,city):
    for title,value in [('Nombre de quien recibe','Invitada Prueba'),('Teléfono de contacto','+57 310 111 1111'),
                        ('Ciudad',city),('Barrio','Centro'),('Dirección','Carrera 1 23')]:
        d.get_by_label(title,exact=True).fill(value)
    d.get_by_label('Autorizo el uso',exact=False).check()
    d.get_by_role('button',name='Continuar al pago').click()


with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
 for w in (320,390,1024):
  for city in ('Cartago','Pereira'):
   c=b.new_context(viewport={'width':w,'height':800},service_workers='block')
   c.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
   c.route('**/ap-public-catalog.js*',lambda r:r.fulfill(content_type='application/javascript',body=''))
   c.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
   fake_mode(c);page=c.new_page();page.set_default_timeout(5000);page.goto(url);page.evaluate('guestOpen()')
   d=page.locator('#apGuestCheckout');fill(d,city)
   pay=d.locator('[data-gc-payment]')
   expect(pay.locator('[data-gc-payment-city]')).to_contain_text('Cartago, Valle del Cauca' if city=='Cartago' else 'Pereira')
   expect(pay.locator('[data-gc-product-amount]')).to_contain_text('64.001')
   expect(pay.locator('[data-gc-shipping]')).to_contain_text('gratis' if city=='Cartago' else 'No está incluido')
   expect(pay.locator('[data-gc-payee]')).to_contain_text('A AP Accesorios le pagas solo los productos')
   if city=='Pereira':expect(pay.get_by_label('Pago contra entrega',exact=True)).to_be_disabled()
   expect(d.get_by_text('TEST-4242')).to_have_count(0)
   assert d.evaluate('(e)=>e.scrollWidth<=e.clientWidth')
   pay.get_by_label('Transferencia o consignación').check();pay.get_by_role('button',name='Reservar para transferir').click()
   transfer=d.locator('[data-gc-transfer]')
   expect(transfer.locator('[data-gc-reserved-amount]')).to_contain_text('64.001')
   expect(transfer.locator('[data-gc-reserved-freight]')).to_contain_text('no lo sumes a esta transferencia')
   expect(transfer.get_by_text('TEST-4242')).to_be_visible()
   assert d.evaluate('(e)=>e.scrollWidth<=e.clientWidth')
   c.close();print('PASS',w,city,'separate products/freight/payee before and after reservation')
 b.close()
