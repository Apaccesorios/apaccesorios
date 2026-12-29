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
window.APCase={load:0,user:Number(sessionStorage.getItem('QAUser')||1),calls:[],authcb:[],defer:false,mode:'success',coupons:1};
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
   if(name==='ap_public_catalogue')return {data:catalog.filter(x=>p.p_ids.includes(x.id)).map(x=>({...x,available:true}))};
   if(name==='ap_public_catalogue_categories')return {data:[{category:'Tecnología'}]};
   if(name==='ap_shipping_destination_context')return {data:{shipping_scope:'local',national_enabled:true}};
   if(name==='ap_checkout_direct_credit_status')return {data:{eligible:true,available_balance:100000}};
   if(name==='ap_referrals_checkout_balance')return {data:{coupons:APCase.coupons,reserved:0}};
   APCase.calls.push({name,p});
   const ledgerKey='QA-ledger-'+APCase.user, ledger=JSON.parse(sessionStorage.getItem(ledgerKey)||'{}');
   const key=p?.p_request_id;
   if(name==='ap_registered_cod_status')return {data:ledger[key]?.sale||null};
   if(name==='ap_registered_cod_abandon'){
     if(APCase.abandonFail)return {error:{message:'Network failed'}};
     if(ledger[key]?.sale)return {data:ledger[key].sale};
     ledger[key]={abandoned:true};sessionStorage.setItem(ledgerKey,JSON.stringify(ledger));return {data:null};
   }
   if(name==='ap_registered_cod_create'){
     if(ledger[key]?.abandoned)return {error:{code:'22023',message:'AP_COD_REQUEST_ABANDONED: rejected'}};
     if(ledger[key]?.sale){
       if(JSON.stringify(ledger[key].p)!==JSON.stringify(p))return {error:{code:'22023',message:'AP_COD_REQUEST_CONFLICT: different intent'}};
       return {data:ledger[key].sale};
     }
     if(APCase.mode==='uncertain'){return {error:{message:'Network failed'}}}
     if(APCase.mode==='price'||APCase.mode==='parallel-price'){
       if(APCase.mode==='parallel-price'){ledger[key]={sale:id(590),p};sessionStorage.setItem(ledgerKey,JSON.stringify(ledger));}
       catalog[0].sale_price=40000;APCase.coupons=0;APCase.mode='success';
       return {error:{code:'22023',message:'AP_COD_PRICE_CHANGED: amount'}};
     }
     if(APCase.defer)await new Promise(resolve=>{APCase.finish=resolve;});
     ledger[key]={sale:id(501+Object.keys(ledger).length),p};sessionStorage.setItem(ledgerKey,JSON.stringify(ledger));
     if(APCase.mode==='lost')return {error:{message:'Network response lost'}};
     return {data:ledger[key].sale};
   }
   return {data:[]};
 },
 channel(){const c={on:()=>c,subscribe:()=>c};return c}
})};
"""
A='00000000-0000-4000-8000-000000000001'
B='00000000-0000-4000-8000-000000000002'
def setup(pg, address='Calle Demo 123', coupon=False, add=True):
  pg.locator('.customer-bottom-nav [data-customer-view=catalog]').click()
  if add:pg.locator('#customerCatalog article').filter(has_text='Reloj edición clásica').get_by_role('button',name='Agregar al carrito').click()
  pg.locator('#customerCartFab').click()
  pg.locator('#confirmOrderBtn').click()
  for suffix,value in [('City','Cartago'),('Address',address),('Barrio','Centro'),('Phone','3000000000')]:
   pg.locator('#checkoutDelivery'+suffix).fill(value)
  pg.locator('input[name=checkoutRecipientMode][value=anyone]').check()
  pg.locator('#checkoutConfirmDelivery').click()
  pg.locator('input[name=checkoutCashMode][value=contra_entrega]').check()
  if coupon:pg.locator('#apCheckoutCoupon input').check()
  expect(pg.locator('#checkoutSubmitBtn')).to_be_enabled()
def send(pg):
 pg.once('dialog',lambda d:d.accept())
 pg.locator('#checkoutSubmitBtn').click()
def rpc_calls(pg,name):return pg.evaluate('(n)=>APCase.calls.filter(x=>x.name===n).map(x=>x.p)',name)
def attempts(pg):
 return pg.evaluate("Object.keys(localStorage).filter(k=>k.endsWith(':cod-request')).map(k=>JSON.parse(localStorage.getItem(k)))")
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/ap-audit-chromium'),args=['--no-sandbox'])
 for w in (320,390):
  ctx=b.new_context(viewport={'width':w,'height':844},service_workers='block')
  ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  ctx.route('https://*.supabase.co/**',lambda r:r.abort())
  pg=ctx.new_page();pg.set_default_timeout(6000);pg.goto(url)
  setup(pg,coupon=True)
  pg.evaluate("APCase.mode='lost';APCase.defer=true")
  pg.once('dialog',lambda d:d.accept())
  pg.evaluate("void confirmarPedido();void confirmarPedido()")
  pg.wait_for_function("typeof APCase.finish==='function'")
  assert len(rpc_calls(pg,'ap_registered_cod_create'))==1
  first=rpc_calls(pg,'ap_registered_cod_create')[0]
  assert first['p_expected_merchandise']==30000 and first['p_expected_total']==27000 and first['p_use_coupon']
  stored=attempts(pg);assert len(stored)==1 and stored[0]['id']==first['p_request_id']
  assert 'Calle Demo' not in str(stored) and '3000000000' not in str(stored)
  pg.evaluate('APCase.finish()')
  expect(pg.locator('#checkoutMessage')).to_contain_text('No recibimos la confirmación')
  pg.reload()
  # Coupon may be gone after the first server commit; retry still uses the old
  # agreed coupon and amounts even if the current UI balance changed.
  pg.evaluate('APCase.coupons=0;catalog[0].sale_price=40000')
  setup(pg,add=False,coupon=False)
  send(pg)
  expect(pg.locator('#customerOrderResult')).to_be_visible()
  retry=rpc_calls(pg,'ap_registered_cod_create')[0]
  assert retry==first,(first,retry)
  assert not attempts(pg)
  assert pg.evaluate("Object.keys(JSON.parse(sessionStorage.getItem('QA-ledger-1'))).length")==1
  # An uncertain attempt whose operation was not committed cannot be replaced
  # when delivery changed, or by a different rail; resolve explicitly.
  setup(pg)
  pg.evaluate("APCase.mode='uncertain'")
  send(pg);expect(pg.locator('#checkoutMessage')).to_contain_text('No recibimos')
  before=len(rpc_calls(pg,'ap_registered_cod_create'))
  pg.locator('#checkoutEditDelivery').click()
  pg.locator('#checkoutDeliveryAddress').fill('Otra dirección 999')
  pg.locator('#checkoutConfirmDelivery').click()
  pg.locator('input[name=checkoutCashMode][value=contra_entrega]').check()
  pg.locator('#checkoutSubmitBtn').click()
  expect(pg.locator('#checkoutMessage')).to_contain_text('Este carrito o entrega cambió')
  assert len(rpc_calls(pg,'ap_registered_cod_create'))==before
  assert len(rpc_calls(pg,'ap_registered_cod_status'))>=1
  pg.once('dialog',lambda d:d.accept())
  pg.locator('#apRegisteredCodPending button').last.click()
  expect(pg.locator('#apRegisteredCodPending')).to_be_hidden()
  assert not attempts(pg)
  assert len(rpc_calls(pg,'ap_registered_cod_abandon'))==1
  # New price + no bonus server rejection requires refresh and explicit new click.
  pg.evaluate("APCase.mode='price';APCase.coupons=1")
  send(pg);expect(pg.locator('#checkoutMessage')).to_contain_text('Revisa el nuevo total')
  reject=rpc_calls(pg,'ap_registered_cod_create')[-1]
  assert rpc_calls(pg,'ap_registered_cod_abandon')[-1]['p_request_id']==reject['p_request_id']
  assert not attempts(pg)
  expect(pg.locator('#checkoutSummaryTotal')).to_contain_text('40.000')
  pg.wait_for_timeout(100)
  assert rpc_calls(pg,'ap_registered_cod_create')[-1]==reject
  send(pg);expect(pg.locator('#customerOrderResult')).to_be_visible()
  fresh=rpc_calls(pg,'ap_registered_cod_create')[-1]
  assert fresh['p_request_id']!=reject['p_request_id'] and fresh['p_expected_total']==40000
  # Account switch must not share a pending key.
  setup(pg);pg.evaluate("APCase.mode='uncertain'");send(pg)
  expect(pg.locator('#checkoutMessage')).to_contain_text('No recibimos')
  pending=attempts(pg)[0]
  pg.evaluate("APCase.user=2;showCustomer({full_name:'Prueba B'},'00000000-0000-4000-8000-000000000002')")
  setup(pg);pg.evaluate("APCase.mode='success'");send(pg);expect(pg.locator('#customerOrderResult')).to_be_visible()
  assert rpc_calls(pg,'ap_registered_cod_create')[-1]['p_request_id']!=pending['id']
  assert attempts(pg)==[pending]
  # New COD cannot reach server unless its key was durably stored.
  setup(pg)
  pg.evaluate("()=>{window.qaSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(String(k).endsWith(':cod-request'))throw Error('blocked');return qaSet.call(this,k,v)};}")
  before=len(rpc_calls(pg,'ap_registered_cod_create'))
  send(pg);expect(pg.locator('#checkoutMessage')).to_contain_text('No pudimos guardar la confirmación segura')
  assert len(rpc_calls(pg,'ap_registered_cod_create'))==before
  pg.evaluate('()=>{Storage.prototype.setItem=qaSet;}')
  # Force removal failure after a verified success; old request remains and
  # status recovery stays available even though the cart count is zero.
  pg.evaluate("()=>{window.qaRemove=Storage.prototype.removeItem;Storage.prototype.removeItem=function(k){if(String(k).endsWith(':cod-request'))throw Error('blocked');return qaRemove.call(this,k)};}")
  send(pg);expect(pg.locator('#customerOrderResult')).to_contain_text('No pudimos cerrar el registro local')
  assert len(attempts(pg))==2
  expect(pg.locator('#cartFloatingCount')).to_have_text('0')
  pg.evaluate('()=>{Storage.prototype.removeItem=qaRemove;}')
  pg.locator('#customerCartFab').click();expect(pg.locator('#apRegisteredCodPending')).to_be_visible()
  pg.locator('#apRegisteredCodPending button').first.click()
  expect(pg.locator('#customerOrderResult')).to_be_visible()
  assert attempts(pg)==[pending]
  # Committed lost reply with changed cart: recovery preserves unrelated selection.
  setup(pg);pg.evaluate("APCase.mode='lost'");send(pg)
  expect(pg.locator('#checkoutMessage')).to_contain_text('No recibimos')
  pg.locator('#checkoutBackBtn').click()
  pg.locator('#closeCustomerCart').click()
  pg.locator('#customerCatalog article').filter(has_text='Cable USB').get_by_role('button',name='Agregar al carrito').click()
  pg.locator('#customerCartFab').click();pg.locator('#apRegisteredCodPending button').first.click()
  expect(pg.locator('#customerOrderResult')).to_contain_text('carrito actual se conservó')
  assert pg.evaluate('carrito.size===2')
  assert attempts(pg)==[pending]
  assert not pg.evaluate("APCase.calls.some(x=>['confirmar_pedido_cliente_v5','confirmar_pedido_cliente_v6'].includes(x.name))")
  print('PASS',w,'lost response reload exact retry, double tap, changed delivery/status/abandon, changed price and coupon, account isolation',flush=True)
  ctx.close()
 # If the rejection cannot be tombstoned, retain it. If another tab
 # committed before tombstoning, publish the verified prior sale, not a new one.
 ctx=b.new_context(viewport={'width':390,'height':844},service_workers='block')
 ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
 ctx.route('https://*.supabase.co/**',lambda r:r.abort())
 pg=ctx.new_page();pg.set_default_timeout(6000);pg.goto(url)
 setup(pg);pg.evaluate("APCase.mode='price';APCase.abandonFail=true")
 send(pg);expect(pg.locator('#checkoutMessage')).to_contain_text('no pudimos resolver el intento anterior')
 first=attempts(pg)[0]
 assert rpc_calls(pg,'ap_registered_cod_abandon')[-1]['p_request_id']==first['id']
 assert len(rpc_calls(pg,'ap_registered_cod_create'))==1
 pg.evaluate('APCase.abandonFail=false')
 pg.once('dialog',lambda d:d.accept());pg.locator('#apRegisteredCodPending button').last.click()
 expect(pg.locator('#apRegisteredCodPending')).to_be_hidden()
 assert not attempts(pg)
 pg.evaluate("APCase.mode='parallel-price'")
 send(pg);expect(pg.locator('#customerOrderResult')).to_be_visible()
 assert not attempts(pg)
 assert len(rpc_calls(pg,'ap_registered_cod_create'))==2
 print('PASS rejected intent tombstone fails safely and concurrent committed sale recovered',flush=True)
 ctx.close();b.close()
