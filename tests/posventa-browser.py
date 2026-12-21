from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
root=Path(__file__).resolve().parents[1]
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=srv.serve_forever,daemon=True).start()
stub="""
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
window.testSale={id:id(1),status:'delivered',delivered_at:new Date().toISOString(),sale_date:new Date().toISOString(),sale_items:[{id:id(2),product_name:'Perfume prueba',quantity:1,unit_price:10000}],total:10000};
window.fixture={c:null,calls:[],upload:null,reads:[],reviewCalls:0};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:fixture.own?{user:{id:id(3)}}:null}}),getUser:async()=>({data:{user:{id:id(3)}}}),onAuthStateChange:()=>({})},
 from(table){const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:{id:id(3)}}),then:(ok,bad)=>Promise.resolve({data:table==='sales'&&fixture.dynamic?[testSale]:[]}).then(ok,bad)};return q;},
 storage:{from:bucket=>({
  upload:async (path,file)=>{fixture.upload={bucket,path,size:file.size};return {data:{path}};},
  download:async path=>({data:new Blob(['image'],{type:'image/png'})})
 })},
 rpc:async(name,args)=>{
  if(name==='ap_customer_inbox')return {data:(fixture.newNotice?['confirmed','shipped','review']:['shipped','review']).map(kind=>({kind,key:kind+':'+testSale.id,sale_id:testSale.id,created_at:new Date().toISOString(),seen:fixture.reads.includes(kind+':'+testSale.id)}))};
  if(name==='ap_customer_inbox_seen'){fixture.reads.push(...args.p_keys);return {data:null};}
  if(/publicar|crear_resena/.test(name))fixture.reviewCalls++;
  if(name==='ap_posventa_mios'||name==='ap_posventa_admin_listar')return {data:fixture.c?[fixture.c]:[]};
  if(name==='ap_posventa_crear'){
   fixture.calls.push(args);fixture.c={id:id(8),sale_id:args.p_sale_id,sale_item_id:args.p_item_id,issue:args.p_issue,body:args.p_body,photo_path:args.p_photo_path,state:'received',updated_at:new Date().toISOString()};
   return {data:fixture.c};
  }
  if(name==='ap_posventa_admin_responder'){
   fixture.c={...fixture.c,state:args.p_state,reply:args.p_reply};
   return {data:fixture.c};
  }
  if(name==='ap_admin_notices')return {data:fixture.c?[{id:id(9),kind:'posventa',created_at:new Date().toISOString(),seen:false}]:[]};
  return {data:[]};
 }
})};
window.customerTest=()=>{
 fixture.own=true;showCustomer({full_name:'Cliente prueba'},id(3));
 mostrarVistaCliente('orders');
};
window.seedCards=()=>{
 document.querySelector('#customerOrdersList').replaceChildren(
 crearTarjetaPedidoCliente(testSale),
 crearTarjetaPedidoCliente({...testSale,id:id(6),status:'shipped'}),
 crearTarjetaPedidoCliente({...testSale,id:id(7),delivered_at:new Date(Date.now()-96*3600000).toISOString()})
 );
};
"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
    for w,h,theme in [(320,568,'dark'),(390,844,'light'),(1024,768,'dark')]:
        ctx=b.new_context(viewport={'width':w,'height':h},service_workers='block')
        ctx.route('https://*.supabase.co/**',lambda r:r.abort())
        ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
        ctx.add_init_script("if ('Notification' in window) Object.defineProperty(Notification,'permission',{configurable:true,get:()=> 'denied'});")
        pg=ctx.new_page();pg.set_default_timeout(6500)
        pg.goto(f'http://127.0.0.1:{srv.server_port}/')
        if theme=='light':pg.locator('#themeBtn').click()
        pg.evaluate('customerTest()')
        pg.wait_for_function('typeof cargandoPedidosCliente==="boolean"&&!cargandoPedidosCliente')
        pg.evaluate('seedCards()')
        for summary in pg.locator('#customerOrdersList .ap-order-fold > summary').all(): summary.click()
        entries=pg.get_by_role('button',name='Seguimiento posventa')
        expect(entries).to_have_count(2)
        entries.last.click()
        d=pg.get_by_role('dialog',name='Seguimiento posventa',exact=False)
        expect(d.get_by_role('button',name='Abrir Ayuda AP')).to_be_visible()
        expect(d.get_by_role('button',name='Enviar novedad')).to_have_count(0)
        d.get_by_role('button',name='Cerrar').click()
        entries.first.click()
        expect(d.get_by_role('combobox',name='Producto',exact=True)).to_have_value('00000000-0000-4000-8000-000000000002')
        d.get_by_role('combobox',name='¿Qué pasó?').select_option('aroma')
        d.get_by_label('Cuéntanos qué pasó',exact=False).fill('El aroma no era el esperado en esta prueba.')
        d.get_by_label('Adjuntar una foto',exact=False).set_input_files({'name':'foto.png','mimeType':'image/png','buffer':bytes([137,80,78,71,13,10,26,10])})
        d.get_by_role('button',name='Enviar novedad').click()
        expect(d.get_by_text('Estado: Recibido')).to_be_visible()
        assert d.evaluate('e=>e.scrollWidth<=e.clientWidth')
        assert pg.evaluate("fixture.calls.length===1&&fixture.upload.bucket==='ap_posventa_fotos'&&fixture.calls[0].p_photo_path===fixture.upload.path")
        pg.evaluate("showAdmin()")
        expect(d).to_be_hidden()
        pg.locator('#apNoticeBell').click()
        pg.get_by_role('button',name='Un cliente reportó una novedad.',exact=False).click()
        expect(d.get_by_text('El aroma no era el esperado en esta prueba.')).to_be_visible()
        d.get_by_role('button',name='Pasar a revisión').click()
        expect(d.get_by_text('Estado: En revisión')).to_be_visible()
        d.get_by_role('button',name='Resolver caso').click()
        expect(d.get_by_text('Escribe una respuesta',exact=False)).to_be_visible()
        d.get_by_label('Respuesta para el cliente',exact=False).fill('Ya te contactamos sobre esta novedad.')
        d.get_by_role('button',name='Resolver caso').click()
        history=d.locator('details').filter(has_text='Casos resueltos')
        expect(history.locator('summary')).to_have_text('Casos resueltos (1)')
        expect(d.get_by_text('No hay casos pendientes.')).to_be_visible()
        expect(d.get_by_text('Estado: Resuelto')).to_be_hidden()
        history.locator('summary').click()
        expect(history.get_by_text('Estado: Resuelto')).to_be_visible()
        d.get_by_role('button',name='Cerrar').click()
        pg.evaluate('customerTest()')
        pg.wait_for_function('!cargandoPedidosCliente')
        pg.evaluate('seedCards()')
        pg.locator('#customerOrdersList .ap-order-fold > summary').first.click()
        entries.first.click()
        expect(d.get_by_text('Ya te contactamos sobre esta novedad.')).to_be_visible()
        expect(d.get_by_role('button',name='Enviar novedad')).to_have_count(0)
        d.get_by_role('button',name='Cerrar').click()
        pg.locator('#apCustomerInboxBell').click()
        expect(pg.locator('#customerSection [data-ap-push]')).to_have_count(0)
        inbox=pg.get_by_role('dialog',name='Mis notificaciones')
        expect(inbox.locator('[data-ap-push-account=customer]')).to_have_count(1)
        expect(inbox.get_by_text('Tu pedido fue despachado y va en camino')).to_be_visible()
        inbox.get_by_role('button',name='¿Cómo te fue con tu compra?',exact=False).click()
        expect(inbox.get_by_text('Solo se publica en APeople',exact=False)).to_be_visible()
        expect(inbox.get_by_role('button',name='Tuve un problema · Abrir reporte privado')).to_be_visible()
        inbox.get_by_role('button',name='Me fue bien · Opinar en APeople').click()
        expect(inbox).to_be_hidden()
        assert pg.evaluate("apeoplePedidoFiltro===testSale.id&&fixture.reads.includes('review:'+testSale.id)&&fixture.reviewCalls===0")
        pg.evaluate('fixture.dynamic=true')
        pg.locator('#apCustomerInboxBell').click()
        inbox.get_by_role('button',name='¿Cómo te fue con tu compra?',exact=False).click()
        inbox.get_by_role('button',name='Tuve un problema · Abrir reporte privado').click()
        expect(d.get_by_text('Ya te contactamos sobre esta novedad.')).to_be_visible()
        d.get_by_role('button',name='Cerrar').click()
        pg.locator('#apCustomerInboxBell').click()
        clear=inbox.get_by_role('button',name='Limpiar notificaciones')
        expect(clear).to_be_enabled()
        pg.once('dialog',lambda prompt:prompt.dismiss());clear.click()
        expect(inbox.get_by_text('Tu pedido fue despachado y va en camino')).to_be_visible()
        pg.once('dialog',lambda prompt:prompt.accept());clear.click()
        expect(inbox.locator('li.ap-notice-entry')).to_have_count(0)
        expect(pg.locator('#apCustomerInboxCount')).to_be_hidden()
        assert pg.evaluate("JSON.parse(localStorage.getItem('ap-inbox-cleared-customer:'+id(3))).length===2")
        pg.evaluate("fixture.newNotice=true")
        inbox.get_by_role('button',name='Actualizar').click()
        expect(inbox.get_by_text('Confirmamos tu pedido')).to_be_visible()
        expect(inbox.locator('li.ap-notice-entry')).to_have_count(1)
        pg.evaluate("showLogin('',true)")
        expect(pg.locator('#apCustomerInboxBell')).to_be_hidden()
        print('OK',w,theme,'delivered-only, three days, photo, bell and status loop',flush=True)
        ctx.close()
    b.close()
