from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os,shutil
from datetime import datetime, timezone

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
      if(name==='ap_shipping_destination_context'){
        const local=args.p_city==='Cartago';
        return {data:{shipping_scope:local?'local':'national',shipping_city:args.p_city,national_enabled:true}};
      }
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
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (320,390,1024):
        ctx=browser.new_context(viewport={'width':width,'height':800},service_workers='block')
        ctx.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
        ctx.route('**/ap-public-catalog.js*',lambda r:r.fulfill(content_type='application/javascript',body=''))
        page=ctx.new_page()
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        fake_mode(ctx,enabled=width!=1024)
        page.clock.set_fixed_time(datetime(2026,12,21,20,tzinfo=timezone.utc))
        page.goto(url)
        if width==320:
            result=page.evaluate('''async () => {
              const box=document.createElement('div');box.id='apShippingCheckout';document.body.append(box);
              const destination={city:'Cartago',address:'Calle de prueba',barrio:'Centro',phone:'3101111111'};
              await apShipping.checkout(destination,{name:'Cliente de prueba'});
              const local=box.textContent;
              await apShipping.checkout({...destination,city:'Pereira'}, {});
              const national=box.textContent;
              const showJan=apHolidayDeliveryMessage(Date.UTC(2026,11,26,5));
              const expired=apHolidayDeliveryMessage(Date.UTC(2027,0,2,5));
              box.remove();
              return {local,national,showJan,expired};
            }''')
            assert '25 de diciembre ni el 1 de enero' in result['local']
            assert '1 de enero' not in result['national'] and 'flete' in result['national']
            assert '1 de enero' in result['showJan'] and '25 de diciembre' not in result['showJan']
            assert result['expired']==''
        page.evaluate('guestOpen()')
        d=page.get_by_role('dialog',name='Comprar sin cuenta')
        expect(d).to_be_visible()
        assert d.evaluate('(e)=>e.scrollWidth<=e.clientWidth')
        if width==1024:
            expect(d.get_by_text('La compra sin cuenta todavía no está disponible.',exact=False)).to_be_visible()
            assert page.evaluate('GC.enable===0 && GC.calls.length===0')
            assert not errors,errors
            ctx.close()
            continue
        expect(d.get_by_label('Ciudad')).to_be_visible()
        if width<600:
            group=d.locator('[data-gc-delivery] .ap-gc-fields')
            address=d.get_by_label('Dirección',exact=True)
            assert abs(group.bounding_box()['width']-address.bounding_box()['width'])<2
            consent=d.locator('[data-gc-delivery] .ap-gc-check')
            assert consent.bounding_box()['height']>=44
            check=consent.locator('input')
            assert check.bounding_box()['height']==18

        assert page.evaluate('GC.enable===1 && GC.calls.length===0')
        expect(d.get_by_text('TEST-4242')).to_have_count(0)
        if width==320:
            d.get_by_role('button',name='Usar Cartago, Valle del Cauca').click()
            expect(d.get_by_label('Ciudad',exact=True)).to_have_value('Cartago, Valle del Cauca')
        if width==390:
            d.get_by_label('Nombre de quien recibe').fill('Prueba 123')
            d.get_by_label('Teléfono de contacto').fill('+57 310 111 1111')
            d.get_by_label('Ciudad',exact=True).fill('Pereira')
            d.get_by_label('Barrio').fill('Centro')
            d.get_by_label('Dirección').fill('Carrera 1 23')
            d.get_by_label('Autorizo el uso',exact=False).check()
            d.get_by_role('button',name='Continuar al pago').click()
            expect(d.get_by_text('Escribe el nombre de quien recibe, sin números ni símbolos especiales.')).to_be_visible()
            assert page.evaluate('GC.calls.length===0')
        fill(d,'Cartago Valle Colombia' if width==320 else 'Pereira')
        expect(d.get_by_text('TEST-4242')).to_have_count(0)
        notice=d.locator('[data-gc-holiday]')
        if width==320:
            expect(notice).to_be_visible()
            expect(notice).to_contain_text('25 de diciembre ni el 1 de enero')
        else:
            expect(notice).to_be_hidden()
        if width==320:
            d.get_by_label('Pago contra entrega',exact=True).check()
            d.get_by_role('button',name='Confirmar pedido').click()
            expect(d.get_by_role('heading',name='Pedido registrado')).to_be_visible()
            expect(d.get_by_role('button',name='Ya pagué · Adjuntar foto')).to_be_hidden()
            assert page.evaluate('GC.clear===1')
            assert page.evaluate("GC.calls.find(x=>x[0]==='ap_guest_order_create')[1].p_delivery.city")== 'Cartago, Valle del Cauca'
            d.get_by_role('button',name='Cerrar compra sin cuenta').click()
            page.evaluate("GC.setState('shipped'); document.dispatchEvent(new Event('visibilitychange'))")
            banner=page.locator('#apGuestShipmentNotice')
            expect(banner.get_by_role('status')).to_contain_text('Tu pedido va en camino')
            page.evaluate("GC.setState('pending')")
            banner.get_by_role('button',name='Ver mis pedidos').click()
            history=d.locator('[data-gc-history]')
            progress=history.get_by_role('list',name='Progreso del pedido')
            expect(progress.locator('[aria-current=step]')).to_contain_text('Pendiente')
            expect(history.get_by_text('Recibido · Pendiente de confirmación',exact=False)).to_be_visible()
            expect(history.get_by_role('button',name='Confirmar recepción')).to_have_count(0)
            for phase,label in [('confirmed','Confirmado'),('preparing','En proceso de envío'),('shipped','Despachado')]:
                page.evaluate("(state)=>GC.setState(state)",phase)
                history.get_by_role('button',name='Actualizar').click()
                expect(progress.locator('[aria-current=step]')).to_contain_text(label)
            expect(history.get_by_text('Pendiente de entrega',exact=False)).to_be_visible()
            expect(history.locator('[data-gc-history-alert]')).to_contain_text('confirma la entrega solo cuando lo tengas')
            expect(history.locator('.ap-gc-order-card').get_by_text('confirma la entrega solo cuando lo tengas',exact=False)).to_be_visible()
            d.get_by_role('button',name='Cerrar compra sin cuenta').click()
            banner=page.locator('#apGuestShipmentNotice')
            expect(banner.get_by_role('status')).to_contain_text('Tu pedido va en camino')
            banner.get_by_role('button',name='Ver mis pedidos').click()
            assert progress.evaluate('(e)=>e.scrollWidth<=e.clientWidth')
            page.evaluate('window.confirm=()=>false;')
            history.get_by_role('button',name='Confirmar recepción').click()
            assert page.evaluate("GC.calls.filter(x=>x[0]==='ap_guest_confirm_receipt').length")==0
            page.evaluate('window.confirm=()=>true;GC.rejectReceipt=true;')
            history.get_by_role('button',name='Confirmar recepción').click()
            expect(d.get_by_text('No se pudo confirmar la recepción.',exact=False)).to_be_visible()
            expect(progress.locator('[aria-current=step]')).to_contain_text('Despachado')
            page.evaluate('GC.rejectReceipt=false;')
            history.get_by_role('button',name='Ver pedido #',exact=False).click()
            d.get_by_role('button',name='Confirmar recepción').click()
            expect(d.locator('[data-gc-receipt]')).to_contain_text('Entregado')
            expect(d.locator('[data-gc-progress] [aria-current=step]')).to_contain_text('Entregado')
            expect(d.get_by_role('button',name='Confirmar recepción')).to_be_hidden()
            assert page.evaluate("GC.calls.every(c=>c[0]!=='ap_guest_publish_review')")
            d.get_by_role('button',name='Opinar en APeople').click()
            review=page.get_by_role('dialog',name='Tu opinión en APeople')
            review.get_by_role('button',name='Opinar',exact=True).click()
            for caption,option in [('Calificación','5'),('Rapidez de entrega','Normal'),('Estado del producto','Bueno'),('¿Cumplió tus expectativas?','true')]:
                review.get_by_label(caption,exact=True).select_option(option)
            review.get_by_label('Opinión (opcional)').fill('Sí, me llegó muy bien.')
            review.get_by_role('button',name='Ver antes de publicar').click()
            expect(review.get_by_text('Compra de invitado',exact=True)).to_be_visible()
            publish=review.get_by_role('button',name='Publicar opinión')
            expect(publish).to_be_disabled()
            assert page.evaluate("GC.calls.every(c=>c[0]!=='ap_guest_publish_review')")
            review.get_by_role('checkbox').check()
            publish.click()
            expect(review.get_by_role('status')).to_have_text('Tu opinión se publicó en APeople.')
            assert page.evaluate("GC.calls.filter(c=>c[0]==='ap_guest_publish_review').length")==1
            review.get_by_role('button',name='Cerrar',exact=True).click()
            d.get_by_role('button',name='Ver mis pedidos').click()
            page.evaluate("GC.setState('cancelled')")
            history.get_by_role('button',name='Actualizar').click()
            expect(history.get_by_text('Este pedido fue cancelado.')).to_be_visible()
            expect(progress).to_have_count(0)
        else:
            expect(d.locator('[data-gc-cod] input')).to_be_disabled()
            expect(d.locator('[data-gc-cod-hint]')).to_be_visible()
            expect(d.locator('[data-gc-payment-city]')).to_contain_text('Pereira')
            correction=d.get_by_role('button',name='¿La entrega es en Cartago? Corrige la ciudad')
            expect(correction).to_be_visible()
            correction.click()
            expect(d.get_by_label('Ciudad',exact=True)).to_be_focused()
            expect(d.get_by_label('Dirección',exact=True)).to_have_value('Carrera 1 23')
            d.get_by_role('button',name='Usar Cartago, Valle del Cauca').click()
            d.get_by_role('button',name='Continuar al pago').click()
            expect(d.get_by_label('Pago contra entrega',exact=True)).to_be_enabled()
            expect(d.get_by_label('Pago contra entrega',exact=True)).not_to_be_checked()
            expect(correction).to_be_hidden()
            assert page.evaluate('GC.calls.length===0')
            d.get_by_role('button',name='Editar entrega').click()
            d.get_by_label('Ciudad',exact=True).fill('Cartago, Costa Rica')
            d.get_by_role('button',name='Continuar al pago').click()
            expect(d.get_by_label('Pago contra entrega',exact=True)).to_be_disabled()
            d.get_by_role('button',name='Editar entrega').click()
            d.get_by_label('Ciudad',exact=True).fill('Pereira')
            d.get_by_role('button',name='Continuar al pago').click()
            d.get_by_label('Transferencia o consignación').check()
            page.evaluate('GC.blockTransfer=true')
            d.get_by_role('button',name='Reservar para transferir').click()
            expect(d.get_by_text('Ya tienes una transferencia pendiente.',exact=False)).to_be_visible()
            expect(d.locator('[data-gc-payment-orders]')).to_be_visible()
            expect(d.get_by_text('TEST-4242')).to_have_count(0)
            page.evaluate('GC.blockTransfer=false;GC.decline=true')
            d.get_by_role('button',name='Reservar para transferir').click()
            expect(d.get_by_text('El precio cambió.',exact=False)).to_be_visible()
            expect(d.get_by_text('TEST-4242')).to_have_count(0)
            page.evaluate('GC.decline=false')
            d.get_by_role('button',name='Reservar para transferir').click()
            expect(d.get_by_text('TEST-4242')).to_be_visible()
            expect(d.get_by_text('Esta reserva quedó por transferencia.',exact=False)).to_be_visible()
            expect(d.get_by_role('button',name='Cancelar reserva')).to_be_visible()
            assert page.evaluate("GC.calls.filter(x=>x[0]==='ap_guest_cancel_transfer').length")==0
            photo=d.get_by_label('Foto del comprobante')
            photo.evaluate("e=>e.addEventListener('click',event=>{event.preventDefault();window.guestPhotoPicked=true},{once:true})")
            d.get_by_role('button',name='Ya pagué · Adjuntar foto').click()
            assert page.evaluate('window.guestPhotoPicked===true')
            photo.set_input_files({'name':'prueba.jpg','mimeType':'image/jpeg','buffer':bytes([255,216,255,224])})
            for response in ('empty','foreign'):
                page.evaluate("r=>GC.proofResponse=r",response)
                d.get_by_role('button',name='Enviar comprobante').click()
                expect(d.get_by_text('no realices otro pago',exact=False)).to_be_visible()
                expect(d.get_by_text('Comprobante en revisión',exact=True)).to_have_count(0)
                assert photo.evaluate('e=>e.files.length')==1
            page.evaluate("GC.proofResponse='lost'")
            d.get_by_role('button',name='Enviar comprobante').click()
            expect(d.get_by_text('Comprobante en revisión',exact=True)).to_be_visible()
            assert page.evaluate("GC.calls.filter(x=>x[0]==='upload').length") == 1
            assert page.evaluate("new Set(GC.calls.filter(x=>x[0]==='ap_guest_attach_proof').map(x=>x[1].p_proof_path)).size") == 1
            expect(d.get_by_text('TEST-4242')).to_have_count(0)
            events=page.evaluate("GC.calls.filter(c=>c[0]==='ap_guest_order_create')")
            assert len(events)==3 and len({e[1]['p_request_id'] for e in events})==1
        events=page.evaluate('GC.calls')
        names=[x[0] for x in events]
        assert names.count('captcha')==names.count('edge')==names.count('auth')==1
        assert events[names.index('captcha')][1]=='guest_checkout'
        assert events[names.index('edge')][1:]==['ap-guest-challenge',{'body':{'token':'mock-turnstile-token'}}]
        assert events[names.index('auth')][1]=={'options':{'data':{'ap_guest_turnstile_receipt':'a'*64}}}
        assert events[names.index('client')][1:]==[True,False]
        args=events[names.index('ap_guest_order_create')][1]
        assert args['p_expected_total']==64001 and args['p_payment_method_id'] is None
        assert args['p_products']==[{'product_id':'00000000-0000-4000-8000-000000000012','quantity':2}]
        assert 'cedula' not in args and 'cedula' not in args['p_delivery'] and args['p_recipient_name']=='Invitada Prueba'
        assert page.evaluate("!Object.values(localStorage).some(v=>v.includes('Invitada Prueba'))")
        page.evaluate("showAdmin()")
        expect(d).to_be_hidden()
        assert not errors,errors
        ctx.close()
    for denial in ('denyEdge','badRole'):
        ctx=browser.new_context(viewport={'width':390,'height':800},service_workers='block')
        ctx.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
        ctx.route('**/ap-public-catalog.js*',lambda r:r.fulfill(content_type='application/javascript',body=''))
        fake_mode(ctx)
        page=ctx.new_page()
        page.goto(url)
        page.evaluate(f'GC.{denial}=true;guestOpen()')
        dialog=page.get_by_role('dialog',name='Comprar sin cuenta')
        fill(dialog,'Cartago')
        dialog.get_by_label('Pago contra entrega',exact=True).check()
        dialog.get_by_role('button',name='Confirmar pedido').click()
        expect(dialog.get_by_role('button',name='Confirmar pedido')).to_be_enabled()
        calls=page.evaluate('GC.calls.map(x=>x[0])')
        assert 'edge' in calls and 'ap_guest_order_create' not in calls,calls
        assert ('auth' in calls)==(denial=='badRole'),calls
        ctx.close()
    for opted in (False, True):
        ctx=browser.new_context(viewport={'width':390,'height':800},service_workers='block')
        ctx.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
        ctx.route('**/ap-public-catalog.js*',lambda r:r.fulfill(content_type='application/javascript',body=''))
        fake_mode(ctx)
        page=ctx.new_page()
        invitation='f0000000-0000-4000-8000-000000000001'
        page.goto(url+'/?referido='+invitation)
        page.evaluate('guestOpen()')
        d=page.get_by_role('dialog',name='Comprar sin cuenta')
        fill(d,'Cartago')
        consent=d.get_by_label('Usar el enlace de invitación',exact=False)
        expect(consent).to_be_visible();expect(consent).not_to_be_checked()
        if opted: consent.check()
        d.get_by_label('Pago contra entrega',exact=True).check()
        d.get_by_role('button',name='Confirmar pedido').click()
        expect(d.get_by_text('Pedido registrado',exact=True)).to_be_visible()
        calls=page.evaluate("GC.calls.filter(x=>x[0].startsWith('ap_guest_order_create'))")
        assert len(calls)==1,calls
        assert calls[0][0]==('ap_guest_order_create_referred' if opted else 'ap_guest_order_create')
        assert calls[0][1].get('p_referral')==(invitation if opted else None)
        ctx.close()
    browser.close()
print('OK: compra anónima aislada, contra entrega Cartago, transferencia reservada y comprobante, bandera desactivada por defecto (320/390/1024 px).')
