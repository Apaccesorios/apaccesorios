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
      if(name==='ap_guest_tracking_link')return {data:{secret:'a'.repeat(64)}};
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
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for width in (320,390,1024):
  c=b.new_context(viewport={'width':width,'height':800},service_workers='block')
  c.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('**/ap-public-catalog.js*',lambda r:r.fulfill(content_type='application/javascript',body=''))
  network={'state':'online'}
  def supa(r):
   if r.request.url.endswith('/ap_public_catalogue_v2'):return r.abort()
   if r.request.method=='OPTIONS':
    return r.fulfill(status=204,headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'apikey,content-profile,content-type'})
   assert r.request.url.endswith('/ap_guest_tracking_status') and r.request.post_data_json=={'p_secret':'a'*64}
   if network['state']=='offline':return r.fulfill(status=503,headers={'access-control-allow-origin':'*'})
   if network['state']=='revoked':return r.fulfill(body='null',content_type='application/json',headers={'access-control-allow-origin':'*'})
   return r.fulfill(json={'reference':'abcd1234','status':'shipped','carrier':'Envía','guide_number':'AB-12345','address':'NEVER DISPLAY'},headers={'access-control-allow-origin':'*'})
  c.route('https://edazffbsoslkwprogdiv.supabase.co/**',supa)
  fake_mode(c)
  pg=c.new_page();pg.set_default_timeout(5000);pg.goto(url);pg.evaluate('guestOpen()')
  d=pg.locator('#apGuestCheckout')
  fill(d,'Cartago');d.get_by_label('Pago contra entrega',exact=True).check()
  d.get_by_role('button',name='Confirmar pedido').click()
  done=d.locator('[data-gc-done]');expect(done.get_by_text('Guardar enlace privado',exact=True)).to_be_visible()
  expect(done.get_by_text('Guárdalo antes de cerrar esta pestaña',exact=False)).to_be_visible()
  summary=done.locator('.ap-gc-tracking summary');assert summary.bounding_box()['height']>=44
  expect(done.get_by_role('button',name='Generar enlace privado')).to_be_visible()
  expect(done.get_by_text('no permite enviar comprobantes',exact=False)).to_be_visible()
  done.get_by_role('button',name='Generar enlace privado').click()
  field=done.get_by_label('Enlace privado de seguimiento');expect(field).to_have_value(url+'/seguimiento.html#pedido='+'a'*64)
  assert d.evaluate('(e)=>e.scrollWidth<=e.clientWidth')
  saved=field.input_value();c.close()
  read_ctx=b.new_context(viewport={'width':width,'height':800},service_workers='block')
  read_ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',supa)
  read=read_ctx.new_page();read.add_init_script("Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>{window.copied=v}}})")
  read.goto(saved);expect(read.get_by_label('Número de guía')).to_have_value('AB-12345')
  read.get_by_role('button',name='Copiar guía').click();expect(read.get_by_text('Guía copiada.')).to_be_visible()
  assert read.evaluate('window.copied')=='AB-12345'
  expect(read.get_by_text('Este enlace es solo de consulta',exact=False)).to_be_visible()
  expect(read.get_by_text('NEVER DISPLAY')).to_have_count(0)
  assert read.evaluate('document.documentElement.scrollWidth===innerWidth')
  read.evaluate("() => {navigator.clipboard.writeText=async()=>{throw Error('fixture denied')}}")
  read.get_by_role('button',name='Copiar guía').click()
  expect(read.get_by_text('Seleccionamos la guía',exact=False)).to_be_visible()
  assert read.get_by_label('Número de guía').evaluate('(e)=>e.selectionStart===0&&e.selectionEnd===e.value.length')
  network['state']='offline'
  read.get_by_role('button',name='Actualizar estado').click()
  expect(read.get_by_role('button',name='Reintentar')).to_be_visible()
  expect(read.get_by_label('Número de guía')).to_be_hidden()
  expect(read.locator('#apTrackGuideNumber')).to_have_value('')
  network['state']='revoked'
  read.get_by_role('button',name='Reintentar').click()
  expect(read.get_by_text('Este enlace venció',exact=False)).to_be_visible()
  expect(read.get_by_label('Número de guía')).to_be_hidden()
  read_ctx.close();print('PASS',width,'private link, clean context, and guide hidden on offline/revoked lookup')
 b.close()
