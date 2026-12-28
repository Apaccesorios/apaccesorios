from os import environ
from pathlib import Path
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from functools import partial
import threading
from playwright.sync_api import sync_playwright,expect
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(Path(__file__).resolve().parents[1])))
threading.Thread(target=srv.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{srv.server_port}'
stub=r"""
window.T={role:'customer',available:50000,paid:0,paidNext:0,submissions:[],rpc:[],listeners:[], onlyCancelled:false};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:T.role==='customer'?'buyer-1':'admin-1'}}}),onAuthStateChange:()=>({})},
 from(name){
  const filters={}; const list=()=>{
   const datasets={customers:[{id:'customer-1',user_id:'buyer-1',full_name:'Cliente de prueba'}],
    credit_accounts:[{customer_id:'customer-1',approved_limit:100000,available_balance:T.available,used_balance:100000-T.available,account_status:'active'}],
    credits:[
      {customer_id:'customer-1',created_at:'2026-12-16',status:'active',installments:[
        {id:'annulled-child',installment_number:1,due_date:'2026-12-20',amount:30000,paid_amount:0,status:'canceled'},
        ...(!T.onlyCancelled?[
          {id:'installment-1',installment_number:1,due_date:'2027-01-01',amount:25000,paid_amount:T.paid,status:T.paid?'paid':'pending'},
          {id:'installment-2',installment_number:2,due_date:'2027-01-16',amount:25000,paid_amount:T.paidNext,status:T.paidNext>=25000?'paid':T.paidNext?'partial':'pending'}]:[])
      ]},
      {customer_id:'customer-1',created_at:'2026-12-14',status:'cancelled',installments:[
        {id:'annulled-parent',installment_number:1,due_date:'2026-12-18',amount:90000,paid_amount:0,status:'pending'}]}
    ],
    payment_submissions:T.submissions};
   return (datasets[name]||[]).filter(x=>Object.entries(filters).every(([k,v])=>x[k]===v));
  };
  const q={select:()=>q,eq:(k,v)=>(filters[k]=v,q),order:()=>q,limit:()=>q,
    maybeSingle:async()=>({data:list()[0]||null}),single:async()=>({data:list()[0]||null}),
    then:(resolve,reject)=>Promise.resolve({data:list()}).then(resolve,reject)};
  return q;
 },
 storage:{from:bucket=>({
   upload:async(path,file)=>({data:{path}}),
   createSignedUrl:async()=>({data:{signedUrl:'https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/sign/fake'}})
 })},
 channel(){const c={on:(type,filter,cb)=>(T.listeners.push(cb),c),subscribe:()=>c};return c;},
 removeChannel:async()=>{T.listeners=[];},
 async rpc(fn,args){
  T.rpc.push({fn,args});
  if(fn==='cliente_medios_pago_disponibles')return {data:[{id:'bank-1',name:'Medio de prueba',entity:'Banco de prueba',account_number:'00000001',account_holder:'Titular de prueba'}]};
  if(fn==='ap_cliente_registrar_cuota'){
   T.submissions.unshift({id:'proof-'+(T.submissions.length+1),customer_id:'customer-1',customers:{full_name:'Cliente de prueba'},status:'pending',amount:args.p_expected_amount,payment_method:'Medio de prueba',proof_path:args.p_path,reference:args.p_reference,created_at:'2026-12-17T14:00:00Z'});
   return {data:T.submissions[0].id};
  }
  if(fn==='ap_admin_verificar_cuota'){
   T.submissions[0].status='verified';T.available+=T.submissions[0].amount;T.paid=25000;T.paidNext=T.submissions[0].amount-25000;
   return {data:{success:true,available_balance:T.available}};
  }
  if(fn==='admin_rechazar_comprobante_pago'){
   T.submissions[0].status='rejected';T.submissions[0].admin_observations=args.p_observaciones;
   return {data:{success:true}};
  }
  return {data:[]};
 }
})};
"""
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=environ['AP_CHROME'],args=['--no-sandbox'])
 for width,theme in [(320,'dark'),(390,'light'),(1024,'dark')]:
  ctx=browser.new_context(viewport={'width':width,'height':915},service_workers='block',timezone_id='America/Bogota')
  ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.fulfill(content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="gold"/></svg>'))
  page=ctx.new_page()
  errors=[]
  page.set_default_timeout(5000)
  page.on('pageerror',lambda e:(errors.append(str(e)),print(str(e),flush=True)))
  page.goto(base)
  page.wait_for_function("typeof apCreditPayments==='object'")
  page.evaluate("""theme => {
    if(theme==='light') aplicarTemaAP(true);
    cargarCatalogoClientes=()=>{}; cargarCreditosCliente=()=>{}; cargarProductos=()=>{};
    showCustomer({full_name:'Comprador de prueba'});
  }""",theme)
  page.locator('#customerCreditProgress').evaluate("(e)=>e.scrollIntoView()")
  expect(page.locator('#customerCreditProgress')).to_have_attribute('style',__import__('re').compile(r'width: 50%'))
  page.locator('.customer-bottom-nav [data-customer-view=account]').click()
  page.locator('[data-customer-view=credits]').first.click()
  panel=page.locator('#customerPaymentPanel')
  expect(panel).to_contain_text('1 de enero de 2027')
  expect(panel).not_to_contain_text('30.000')
  expect(panel).not_to_contain_text('90.000')
  expect(panel.locator('.ap-pay-balance')).to_contain_text('50.000')
  panel.get_by_text('Pagar cuota',exact=True).click()
  amount_field=panel.get_by_label('Monto a pagar')
  expect(amount_field).to_have_value('25000')
  amount_field.fill('24000')
  assert not amount_field.evaluate('(el)=>el.checkValidity()')
  amount_field.fill('50001')
  assert not amount_field.evaluate('(el)=>el.checkValidity()')
  panel.get_by_role('button',name='Pagar toda la deuda').click()
  expect(amount_field).to_have_value('50000')
  amount=50000 if width==390 else 35000
  amount_field.fill(str(amount))
  panel.get_by_label('Medio de pago').select_option('bank-1')
  expect(panel).to_contain_text('00000001')
  panel.get_by_label('Referencia de la transferencia').fill('PRUEBA-1')
  panel.get_by_label('Foto del comprobante').set_input_files({'name':'proof.png','mimeType':'image/png','buffer':b'a fixture'})
  panel.get_by_role('button',name='Enviar comprobante').click()
  expect(panel).to_contain_text('Tu comprobante está en revisión')
  expect(panel).to_contain_text('No hagas otra transferencia')
  expect(panel.get_by_text('Pagar cuota',exact=True)).to_have_count(0)
  expect(panel.locator('.ap-pay-balance')).to_contain_text('50.000')
  assert page.evaluate("T.available") == 50000
  assert page.evaluate("T.rpc.find(x=>x.fn==='ap_cliente_registrar_cuota').args.p_installment") == 'installment-1'
  assert page.evaluate("T.rpc.find(x=>x.fn==='ap_cliente_registrar_cuota').args.p_expected_amount") == amount
  page.evaluate("()=>{T.role='admin';showAdmin()}")
  page.locator('#adminBottomNav').get_by_role('button',name='Más').click()
  page.locator('#adminMoreView [data-admin-go=payments]').click()
  admin=page.locator('#adminPaymentsView')
  expect(admin).to_contain_text('Cliente de prueba')
  card=admin.locator('.ap-pay-admin-card')
  expect(card.get_by_role('button',name='Aprobar pago')).to_be_disabled()
  card.get_by_role('button',name='Ver comprobante').click()
  expect(card.locator('img')).to_be_visible()
  checkbox=card.get_by_role('checkbox',name='Confirmo que recibí el valor de la cuota')
  label=card.get_by_text('Confirmo que recibí el valor de la cuota',exact=True)
  cb,text_rect,card_rect=checkbox.bounding_box(),label.bounding_box(),card.bounding_box()
  assert 18<=cb['width']<=24 and 18<=cb['height']<=24, cb
  assert text_rect['x']>cb['x']+cb['width'] and text_rect['x']+text_rect['width']<=card_rect['x']+card_rect['width'], text_rect
  assert text_rect['width']>120 and text_rect['height']<75, text_rect
  label.click()
  expect(checkbox).to_be_checked()
  expect(card.get_by_role('button',name='Aprobar pago')).to_be_enabled()
  card.get_by_role('button',name='Aprobar pago').click()
  expect(admin.locator('#adminPaymentFeedback')).to_contain_text('100.000' if amount==50000 else '85.000')
  admin.get_by_role('button',name='Verificados').click()
  expect(admin).to_contain_text('PRUEBA-1')
  page.evaluate("()=>{T.role='customer';showCustomer({full_name:'Cliente de prueba'})}")
  expect(page.locator('#customerCreditProgress')).to_have_attribute('style',__import__('re').compile(r'width: 100%' if amount==50000 else r'width: 85%'))
  page.locator('.customer-bottom-nav [data-customer-view=account]').click()
  page.locator('[data-customer-view=credits]').first.click()
  if amount==50000:
   expect(panel).to_contain_text('Estás al día con tus cuotas')
   expect(panel.locator('.ap-pay-balance')).to_contain_text('0')
  else:
   expect(panel).to_contain_text('16 de enero de 2027')
   expect(panel).to_contain_text('15.000')
   expect(panel.locator('.ap-pay-balance')).to_contain_text('15.000')
   expect(panel.get_by_text('Pagar cuota',exact=True)).to_be_visible()
  page.locator('[data-customer-view=catalog]').first.click()
  page.evaluate("()=>{T.available=100000;T.listeners.forEach(fn=>fn({}));}")
  expect(page.locator('#customerCreditProgress')).to_have_attribute('style',__import__('re').compile(r'width: 100%'))
  assert errors == [], errors
  print(f'PASS {width}px {theme}: cuota y fecha; transferencia; evidencia; aprobación con confirmación; histórico; barra vía Realtime')
  page.evaluate("()=>{T.available=60000; T.onlyCancelled=true; T.listeners.forEach(f=>f());}")
  page.locator('.customer-bottom-nav [data-customer-view=account]').click()
  page.locator("[data-customer-view=credits]").first.click()
  expect(panel).to_contain_text('No pudimos verificar una cuota vigente')
  expect(panel).to_contain_text('No transfieras por ahora')
  expect(panel.get_by_text('Pagar cuota',exact=True)).to_have_count(0)
  ctx.close()
 browser.close()
