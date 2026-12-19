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
      if(name==='ap_guest_attach_proof'){
        if(GC.proofResponse==='empty')return {data:null};
        if(GC.proofResponse==='foreign')return {data:{...result(),sale_id:id(777),state:'proof_pending'}};
        state='proof_pending';
        return GC.proofResponse==='lost'?{data:null,error:{message:'response lost'}}:{data:result()};
      }
      if(name==='ap_guest_orders')return {data:[result()]};
      if(name==='ap_guest_get_order')return {data:result()};
      if(name==='ap_guest_inbox') {
        if(!isGuest||!guestSession)throw Error('inbox requires existing guest');
        const sale=result().sale_id;
        return {data:state==='delivered'?(GC.newNotice?['confirmed','shipped','review']:['shipped','review']).map(kind=>({kind,key:kind+':'+sale,sale_id:sale,created_at:new Date().toISOString(),seen:false})):[]};
      }
      if(name==='ap_guest_inbox_seen')return {data:null};
      if(name==='ap_guest_posventa_get')return {data:GC.post||null};
      if(name==='ap_guest_posventa_create'){
        GC.post={id:id(585),sale_id:args.p_sale_id,state:'received',issue:args.p_issue,body:args.p_body};
        return {data:GC.post};
      }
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

with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
    for width,height in ((320,568),(390,844),(1024,768)):
        ctx=b.new_context(viewport={'width':width,'height':height},service_workers='block')
        ctx.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://*.supabase.co/**',lambda r:r.abort())
        ctx.route('**/ap-public-catalog.js*',lambda r:r.fulfill(body='',content_type='application/javascript'))
        fake_mode(ctx)
        pg=ctx.new_page();pg.set_default_timeout(10000)
        pg.add_init_script("""window.permissionCalls=0; window.permissionMode='denied';
        const mock={permission:'default',requestPermission:async()=>{permissionCalls++;mock.permission=permissionMode;return permissionMode;}};
        Object.defineProperty(window,'Notification',{value:mock,configurable:true});
        if(navigator.serviceWorker)Object.defineProperty(navigator.serviceWorker,'getRegistration',{value:async()=>({active:true,showNotification:async()=>{}}),configurable:true});
        """)
        pg.goto(url)
        bell=pg.locator('#apGuestInboxBell')
        bell.click()
        inbox=pg.get_by_role('dialog',name='Notificaciones de invitado')
        expect(inbox.get_by_text('sin crear cuenta',exact=False)).to_be_visible()
        assert pg.evaluate("GC.calls.length===0")
        inbox.get_by_role('button',name='Cerrar').click()
        pg.locator('#apGuestHelpEntry').click()
        expect(pg.get_by_role('dialog',name='Ayuda con mi compra').get_by_role('button',name='Abrir Mis pedidos')).to_be_visible()
        pg.get_by_role('dialog',name='Ayuda con mi compra').get_by_role('button',name='Cerrar').click()
        pg.evaluate('guestOpen()')
        d=pg.get_by_role('dialog',name='Comprar sin cuenta')
        fill(d,'Cartago')
        d.get_by_label('Pago contra entrega',exact=True).check()
        d.get_by_role('button',name='Confirmar pedido').click()
        expect(d.get_by_text('Pedido registrado')).to_be_visible()
        pg.evaluate("GC.setState('delivered')")
        d.get_by_role('button',name='Cerrar compra sin cuenta',exact=True).click()
        bell.click()
        expect(inbox.get_by_text('Tu pedido fue despachado y va en camino')).to_be_visible()
        start=inbox.get_by_role('button',name='Activar avisos con la app abierta')
        expect(start).to_be_visible()
        assert pg.evaluate('permissionCalls===0')
        start.click()
        expect(inbox.get_by_text('No se activaron los avisos del teléfono',exact=False)).to_be_visible()
        pg.evaluate("Notification.permission='default';permissionMode='granted'")
        start.click()
        expect(inbox.get_by_text('No llegan con la app cerrada',exact=False)).to_be_visible()
        assert pg.evaluate('permissionCalls===2')
        inbox.get_by_text('¿Cómo te fue con tu compra?',exact=True).click()
        expect(inbox.get_by_role('button',name='Me fue bien · Opinar en APeople')).to_be_visible()
        inbox.get_by_role('button',name='Tuve un problema · Abrir reporte privado').click()
        expect(d.locator('.ap-guest-post[open]')).to_be_visible()
        d.get_by_role('combobox',name='Motivo de la novedad').select_option('aroma')
        d.locator('.ap-guest-post textarea').fill('El aroma no era el esperado para esta prueba.')
        d.get_by_role('button',name='Enviar novedad').click()
        expect(d.locator('.ap-guest-post').get_by_text('Estado: Recibido')).to_be_visible()
        assert pg.evaluate("GC.calls.some(x=>x[0]==='ap_guest_posventa_create'&&x[1].p_sale_id===result().sale_id)&&!GC.published")
        d.get_by_role('button',name='Cerrar compra sin cuenta',exact=True).click()
        bell.click()
        clear=inbox.get_by_role('button',name='Limpiar notificaciones')
        expect(clear).to_be_enabled()
        pg.once('dialog',lambda prompt:prompt.accept());clear.click()
        expect(inbox.locator('li.ap-notice-entry')).to_have_count(0)
        expect(pg.locator('#apGuestInboxCount')).to_be_hidden()
        assert pg.evaluate("JSON.parse(sessionStorage.getItem('ap-inbox-cleared-guest-v1')).length===2")
        pg.evaluate("GC.newNotice=true")
        inbox.get_by_role('button',name='Actualizar').click()
        expect(inbox.get_by_text('Confirmamos tu pedido')).to_be_visible()
        expect(inbox.locator('li.ap-notice-entry')).to_have_count(1)
        inbox.get_by_role('button',name='Cerrar').click()
        expect(pg.locator('#apLoanLockedBenefit')).to_be_hidden()
        pg.evaluate("showCustomer({full_name:'Cliente prueba'},id(3));mostrarVistaCliente('credits')")
        expect(bell).to_be_hidden()
        loan=pg.locator('#apLoanLockedBenefit')
        loan.locator('summary').click()
        expect(loan.get_by_text('$400.000 de cupo de crédito',exact=True)).to_be_visible()
        expect(loan.get_by_text('no aprueba ni desembolsa',exact=False)).to_be_visible()
        print('OK',width,'guest-only bell, help, private posventa, and registered-only locked loans',flush=True)
        ctx.close()
    b.close()
