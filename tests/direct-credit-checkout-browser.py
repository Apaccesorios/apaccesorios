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
{id:id(11),name:'Reloj edición clásica',description:'Batería incluida',category:'Tecnología',sale_price:100000.05,image_url:null},
{id:id(12),name:'Cable USB',description:'Trenzado',category:'Tecnologia',sale_price:10000,image_url:null},
{id:id(13),name:'Anillo básico',description:'Acero',category:'Accesorios',sale_price:17500,image_url:null}
];
window.APCase={load:0,user:1,calls:[],authcb:[],defer:false};
window.supabase={createClient:()=>({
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
   if(name==='ap_shipping_destination_context')return {data:{shipping_scope:p.p_city==='Cartago'?'local':'national',shipping_city:p.p_city,national_enabled:true}};
   if(name==='ap_checkout_direct_credit_status')return {data:APCase.overdue?{eligible:false,reason:'overdue',available_balance:0}:{eligible:true,reason:'ok',available_balance:0,has_account:false,requires_manual_review:true}};
   if(name==='ap_transfer_methods')return {data:[{id:id(700),name:'Transferencia Demo'}]};
   if(name==='ap_cotizar_solicitud_credito') {
     APCase.quoteArgs=p;
     const weekly=p.p_frequency==='weekly',n=weekly?4:2, days=weekly?7:15;
     const gross=10000005,discount=p.p_coupon?1000001:0,total=gross-discount,split=Math.round(total/n);
     return {data:{currency:'COP',terms_version:'AP-CREDITO-DIRECTO-1',terms_text:'Esta solicitud requiere aprobación manual. Sin cargos de financiación.',interest_rate:0,gross:gross/100,discount:discount/100,principal:total/100,charges:0,total:total/100,reference_date:'2026-12-18',
       installments:Array.from({length:n},(_,i)=>({number:i+1,example_due_date:new Date(Date.UTC(2026,11,18+(i+1)*days)).toISOString().slice(0,10),
       days_after_approval:(i+1)*days,amount:(APCase.corrupt?1:i===n-1?total-split*(n-1):split)/100}))}};
   }
   if(name==='ap_solicitar_compra_credito'){APCase.creditArgs=p;return {data:id(501)};}
   if(name==='confirmar_pedido_cliente_v5'){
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
  ctx=b.new_context(viewport={'width':width,'height':800},service_workers='block')
  ctx.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
  pg=ctx.new_page();errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.goto(url)
  pg.evaluate("mostrarVistaCliente('credits')")
  expect(pg.get_by_role('heading',name='Compras a crédito')).to_be_visible()
  expect(pg.locator('#creditApplicationForm')).to_have_count(0)
  expect(pg.get_by_role('button',name='Explorar catálogo')).to_be_visible()
  pg.get_by_role('button',name='Explorar catálogo').click()
  pg.locator('#customerCatalog article').first.get_by_role('button',name='Agregar al carrito').click()
  pg.locator('#customerCartFab').click()
  pg.locator('#confirmOrderBtn').click()
  for city,overdue in [('Cartago',False),('Cartago',True),('Cali',False)]:
   pg.evaluate("(v)=>{APCase.overdue=v}",overdue)
   for suffix,value in [('City',city),('Address','Calle Demo'),('Barrio','Centro'),('Phone','3000000000')]:
    pg.locator('#checkoutDelivery'+suffix).fill(value)
   pg.locator('input[name=checkoutRecipientMode][value=anyone]').check()
   pg.locator('#checkoutConfirmDelivery').click()
   expect(pg.locator('#checkoutPaymentStep')).to_be_visible()
   credit=pg.locator('input[name=checkoutPaymentType][value=credito]')
   if city=='Cali': expect(credit).to_be_hidden()
   elif overdue:
    expect(credit).to_be_disabled()
    expect(pg.locator('#checkoutCreditAvailability')).to_contain_text('cuotas vencidas')
   else:
    expect(credit).to_be_enabled()
    expect(pg.locator('#checkoutCreditAvailability')).to_contain_text('apruebe manualmente')
   pg.locator('#checkoutEditDelivery').click()
  pg.evaluate("APCase.overdue=false; cerrarCarrito();carrito.clear();cartPending.clear();storeCustomerCart();renderizarCarrito()")
  for frequency,count,bonus,amount,last,total,date in [
    ('weekly',4,False,'25.000,01','25.000,02',100000.05,'25/12/2026'),
    ('weekly',4,True,'22.500,01','22.500,01',90000.04,'25/12/2026'),
    ('biweekly',2,False,'50.000,03','50.000,02',100000.05,'02/01/2027'),
    ('biweekly',2,True,'45.000,02','45.000,02',90000.04,'02/01/2027')
  ]:
   pg.locator('#customerCatalog article').first.get_by_role('button',name='Agregar al carrito').click()
   pg.evaluate("""([freq,bonus])=>{
     validarCheckout=()=>{};
     window.apShipping={...window.apShipping,get:()=>({shipping_scope:'local'}),reset:()=>{},confirmed:()=>({
       delivery:{address:'Calle Demo',barrio:'Prueba',city:'Cartago',phone:'3000000000'},receiver:{name:null,mode:'anyone'}
     })};
     tipoPagoSeleccionado='credito';frecuenciaSeleccionada=freq;
     abrirCarrito();bonoCheckout.use=bonus; APCase.creditArgs=null; void confirmarPedido();
   }""",[frequency,bonus])
   d=pg.get_by_role('dialog',name='Revisa tu compra a crédito')
   expect(d).to_be_visible()
   expect(d.locator('li')).to_have_count(count)
   expect(d.locator('li').first).to_contain_text(amount)
   expect(d.locator('li').first).to_contain_text(date)
   expect(d.locator('li').first).to_contain_text('Primera cuota')
   expect(d.locator('li').last).to_contain_text(last)
   expect(d).to_contain_text('Teléfono: 3000000000')
   if bonus: expect(d).to_contain_text('10.000,01')
   expect(d).to_contain_text('Intereses y cargos')
   expect(d).to_contain_text('Total a pagar')
   expect(d).to_contain_text('Fechas definitivas',ignore_case=True)
   assert pg.evaluate('APCase.creditArgs===null')
   confirm=d.get_by_role('button',name='Solicitar compra a crédito')
   expect(confirm).to_be_disabled()
   d.get_by_role('checkbox').check()
   expect(confirm).to_be_enabled()
   confirm.click()
   expect(d).to_have_count(0)
   expect(pg.locator('#customerOrderResult')).to_contain_text('Solicitud de compra a crédito enviada')
   expect(pg.locator('#customerOrderResult')).to_contain_text('Solicitud recibida · Pendiente de aprobación')
   expect(pg.locator('#customerOrderResult')).to_contain_text('todavía no tienes una deuda')
   expect(pg.locator('#customerOrderResult .ap-order-motion-mark')).to_be_visible()
   pg.wait_for_function("t=>APCase.creditArgs?.p_expected_total===t && APCase.creditArgs?.p_frequency===APCase.quoteArgs?.p_frequency && APCase.creditArgs.p_accept_terms===true && APCase.creditArgs.p_terms_version==='AP-CREDITO-DIRECTO-1' && typeof APCase.creditArgs.p_request_id==='string'",arg=total)
  pg.locator('#customerCatalog article').first.get_by_role('button',name='Agregar al carrito').click()
  pg.evaluate("""() => {
    tipoPagoSeleccionado='credito'; frecuenciaSeleccionada='weekly';
    abrirCarrito(); APCase.creditArgs=null; APCase.corrupt=true; void confirmarPedido();
  }""")
  expect(pg.locator('#checkoutMessage')).to_contain_text('No pudimos obtener un plan de cuotas válido')
  expect(pg.get_by_role('dialog',name='Revisa tu compra a crédito')).to_have_count(0)
  assert pg.evaluate("APCase.creditArgs===null")
  assert not errors,errors
  ctx.close()
 b.close()
print('OK: cotización semanal/quincenal exacta en el diálogo antes de enviar, 320/390/1024px.')
