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
const catalog=[
{id:id(11),name:'Reloj edición clásica',description:'Batería incluida',category:'Tecnología',sale_price:30000,image_url:null},
{id:id(12),name:'Cable USB',description:'Trenzado',category:'Tecnologia',sale_price:10000,image_url:null},
{id:id(13),name:'Anillo básico',description:'Acero',category:'Accesorios',sale_price:17500,image_url:null}
];
window.APCase={load:0,user:1,calls:[],authcb:[],defer:false};
window.supabase={createClient:()=>({
 storage:{from:()=>({upload:async(path,file)=>{APCase.calls.push('upload');APCase.upload={path,size:file.size};return {data:{path}};}})},
 auth:{getSession:async()=>({data:{session:{user:{id:id(APCase.user)}}}}),getUser:async()=>({data:{user:{id:id(APCase.user)}}}),
 onAuthStateChange:cb=>{APCase.authcb.push(cb);return{}},signOut:async()=>({})},
 from(table){
   APCase.calls.push(table);
   const q={select:()=>q,order:()=>q,eq:()=>q,limit:()=>q,
    maybeSingle:async()=>({data:null}),single:async()=>({data:table==='profiles'?{full_name:'Cliente de prueba',role:'customer'}:{id:id(APCase.user)}}),
    then:(resolve,reject)=>Promise.resolve({data:table==='catalogo_clientes'?catalog:table==='sales' ? [{id:id(501),sale_date:'2026-12-18',status:'pending',total:30000,payment_type:'contado',payment_mode:'contra_entrega',sale_items:[]}]:[]}).then(resolve,reject)};
   return q;
 },
 rpc:async(name,p)=>{
   if(name==='ap_public_catalogue_v2')return {data:catalog.map(p=>({...p,available:true}))};
   APCase.calls.push(name);
   const reservation={sale_id:id(501),state:'awaiting_payment',total:30000,expires_at:new Date(Date.now()+600000).toISOString(),payment_method:{name:'Transferencia Demo',account_number:'1122334455'}};
   if(name==='ap_transfer_methods')return {data:[{id:id(700),name:'Transferencia Demo'}]};
   if(name==='ap_transfer_reserve'){
     if(APCase.malformedReserve)return {data:{...reservation,total:null,state:'desconocido'}};
     if(APCase.reserveFail)return {error:{message:'Cambió el total. No transfieras.'}};
     APCase.reserveArgs=p; return {data:reservation};
   }
   if(name==='ap_transfer_get')return {data:{...reservation,state:APCase.proof?'proof_pending':'awaiting_payment',payment_method:APCase.proof?null:reservation.payment_method}};
   if(name==='ap_transfer_overview')return {data:APCase.reserveArgs?[{sale_id:id(501),state:APCase.proof?'proof_pending':'awaiting_payment'}]:[]};
   if(name==='ap_transfer_attach_proof'){APCase.proof=p;return {data:{...reservation,state:'proof_pending',payment_method:null}};}
   if(name==='confirmar_pedido_cliente_v5'){
     if(APCase.malformedCash)return {data:{status:'unknown'}};
     if(APCase.defer)await new Promise(resolve=>{APCase.finish=resolve;});
     return {data:id(501)};
   }
   return {data:[]};
 },
 channel(){const c={on:()=>c,subscribe:()=>c};return c}
})};
"""
A='00000000-0000-4000-8000-000000000001'
B='00000000-0000-4000-8000-000000000002'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (320,390,1024):
  ctx=b.new_context(viewport={'width':width,'height':800},service_workers='block',reduced_motion='reduce' if width==320 else 'no-preference')
  ctx.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
  pg=ctx.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.goto(url)
  pg.locator('.customer-bottom-nav [data-customer-view=catalog]').click()
  pg.locator('#customerCatalog article').filter(has_text='Reloj edición clásica').get_by_role('button',name='Agregar al carrito').click()
  pg.evaluate("""()=>{
     validarCheckout=()=>{};
     window.apShipping={...window.apShipping,get:()=>({shipping_scope:'national',national_enabled:true}),reset:()=>{},confirmed:()=>({
       delivery:{address:'Calle Demo',barrio:'Prueba',city:'Bogotá',phone:'3000000000'},receiver:{name:null,mode:'anyone'}
     })};
     abrirCarrito(); checkoutAbierto=true;document.getElementById('checkoutArea').hidden=false;
     document.getElementById('checkoutPaymentStep').hidden=false;
     tipoPagoSeleccionado='contado';modalidadContadoSeleccionada='transferencia';
     void actualizarOpcionesCheckout();
  }""")
  method=pg.locator('#checkoutPaymentMethod')
  method.select_option(label='Transferencia Demo')
  expect(pg.get_by_text('1122334455')).to_have_count(0)
  assert not pg.evaluate("APCase.calls.includes('upload') || APCase.calls.includes('cliente_medios_pago_disponibles')")
  pg.evaluate("APCase.reserveFail=true; void confirmarPedido()")
  expect(pg.locator('#checkoutMessage')).to_contain_text('No transfieras')
  expect(pg.get_by_text('1122334455')).to_have_count(0)
  pg.evaluate("APCase.reserveFail=false; APCase.malformedReserve=true; void confirmarPedido()")
  expect(pg.locator('#checkoutMessage')).to_contain_text('No pudimos comprobar la reserva')
  assert pg.evaluate("carrito.size===1")
  expect(pg.get_by_role('dialog',name='Pago por transferencia')).to_have_count(0)
  pg.evaluate("APCase.malformedReserve=false; void confirmarPedido()")
  d=pg.get_by_role('dialog',name='Pago por transferencia')
  expect(d).to_be_visible()
  expect(pg.locator('.ap-order-motion-mark:visible')).to_have_count(0)
  expect(d.get_by_text('1122334455')).to_be_visible()
  expect(d).to_contain_text('El flete no está incluido')
  assert not pg.evaluate("APCase.calls.includes('upload') || !APCase.reserveArgs || APCase.reserveArgs.p_expected_total!==30000")
  visibleCTA=d.get_by_role('button',name='Ya pagué · Adjuntar foto')
  expect(visibleCTA).to_be_visible()
  assert visibleCTA.bounding_box()['height']>=44
  d.get_by_role('button',name='Cerrar').click()
  pg.locator('#customerOrdersList .ap-order-fold:not([open]) > summary').first.click()
  pg.get_by_role('button',name='Adjuntar comprobante',exact=True).click()
  expect(d).to_be_visible()
  with pg.expect_file_chooser() as picker:
   visibleCTA.click()
  picker.value.set_files({'name':'demo.png','mimeType':'application/octet-stream','buffer':bytes([137,80,78,71,13,10,26,10])})
  expect(d.get_by_role('status')).to_contain_text('Foto seleccionada')
  d.get_by_role('button',name='Enviar comprobante').click()
  expect(d).to_contain_text('Comprobante en revisión')
  expect(d.get_by_text('1122334455')).to_have_count(0)
  assert pg.evaluate("APCase.proof.p_sale_id.endsWith('000000000501') && APCase.calls.indexOf('ap_transfer_reserve')<APCase.calls.indexOf('upload')")
  expect(visibleCTA).to_have_count(0)
  d.get_by_role('button',name='Cerrar').click()
  pg.evaluate("mostrarVistaCliente('catalog')")
  pg.locator('#customerCatalog article').filter(has_text='Reloj edición clásica').get_by_role('button',name='Agregar al carrito').click()
  pg.evaluate("""()=>{
    window.apShipping={...window.apShipping,get:()=>({shipping_scope:'cartago',national_enabled:true}),confirmed:()=>({
      delivery:{address:'Calle Demo',barrio:'Prueba',city:'Cartago',phone:'3000000000'},receiver:{name:null,mode:'anyone'}
    })};
    abrirCarrito();checkoutAbierto=true;document.getElementById('checkoutArea').hidden=false;
    tipoPagoSeleccionado='contado';modalidadContadoSeleccionada='contra_entrega';
    APCase.malformedCash=true;
  }""")
  pg.once('dialog',lambda prompt:prompt.accept())
  pg.evaluate("void confirmarPedido()")
  expect(pg.locator('#checkoutMessage')).to_contain_text('No recibimos la confirmación del pedido')
  assert pg.evaluate("carrito.size===1 && APCase.calls.includes('confirmar_pedido_cliente_v5')")
  expect(pg.locator('#customerOrderResult')).to_have_count(0)
  pg.once('dialog',lambda prompt:prompt.accept())
  pg.evaluate("APCase.malformedCash=false; void confirmarPedido()")
  result=pg.locator('#customerOrderResult')
  expect(result).to_be_visible()
  expect(result.get_by_role('status')).to_contain_text('Pedido #00000000. Pendiente de confirmación.')
  mark=result.locator('.ap-order-motion-mark')
  expect(mark).to_be_visible()
  expect(mark).to_have_attribute('aria-hidden','true')
  assert mark.evaluate('e=>getComputedStyle(e).animationName')==('none' if width==320 else 'ap-order-receipt-arrive')
  result.get_by_role('button',name='Ver pedido').click()
  expect(pg.locator('#customerOrdersView')).to_be_visible()
  assert pg.evaluate("carrito.size===0")
  assert not errors,errors
  ctx.close()
 b.close()
print('OK: transferencia y contraentrega conservan carrito ante respuesta inválida; respuestas válidas completan el flujo (320/390/1024px).')
