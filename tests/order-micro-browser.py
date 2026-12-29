from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import os
root=Path(__file__).resolve().parents[1]
tests=root/'tests'
registered=(tests/'audit-transfer-browser.py').read_text().split('\nwith sync_playwright() as pw:')[0]
exec(compile(registered,__file__,'exec'))
reg_url=url
reg_stub=stub.replace("status:'pending',total:30000","status:APCase.orderStatus||'pending',total:30000").replace("then:(resolve,reject)=>Promise.resolve({data:table===","then:(resolve,reject)=>Promise.resolve(table==='sales'&&APCase.orderFailure?{error:{message:'Fixture read failure'}}:{data:table===")
guest=(tests/'guest-status-focus.py').read_text().split('\ncases=[')[0]
exec(compile(guest,__file__,'exec'))
guest_url=url
guest_stub=stub
init="""
window.orderMotion={pulse:0,expand:0};
const animate0=Element.prototype.animate;
Element.prototype.animate=function(keyframes,options){
 if(options?.duration===150)orderMotion.expand++;
 return animate0.call(this,keyframes,options);
};
new MutationObserver(records=>{
 for(const r of records)if(r.target.classList?.contains('ap-order-status-flash')&&!(r.oldValue||'').split(' ').includes('ap-order-status-flash'))orderMotion.pulse++;
}).observe(document,{subtree:true,attributes:true,attributeFilter:['class'],attributeOldValue:true});
"""
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for width,reduce in [(320,False),(1024,False),(390,True)]:
  c=b.new_context(viewport={'width':width,'height':844},service_workers='block',reduced_motion='reduce' if reduce else 'no-preference')
  c.add_init_script(init)
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=reg_stub))
  c.route('https://*.supabase.co/**',lambda r:r.abort())
  pg=c.new_page();pg.goto(reg_url)
  pg.locator('#customerSection').wait_for()
  pg.locator('[data-customer-view="orders"]').click()
  card=pg.locator('#customerOrdersList [data-ap-customer-order]').first
  summary=card.locator('summary');expect(summary).to_be_visible()
  summary.scroll_into_view_if_needed()
  summary.click()
  expect(card.locator('.ap-order-details')).to_be_visible()
  if not reduce:pg.wait_for_function('orderMotion.expand===1')
  else:assert pg.evaluate('orderMotion.expand')==0
  summary.click();expect(card.locator('.ap-order-details')).to_be_hidden()
  summary.click();expect(card.locator('.ap-order-details')).to_be_visible()
  if not reduce:pg.wait_for_function('orderMotion.expand===2')
  summary.scroll_into_view_if_needed()
  assert pg.evaluate('orderMotion.pulse')==0
  def update(status):
   pg.evaluate("(s)=>{APCase.orderStatus=s;void cargarPedidosCliente()}",status)
   pg.wait_for_function('!cargandoPedidosCliente')
  update('confirmed')
  expect(summary).to_contain_text('Confirmado')
  if not reduce:pg.wait_for_function('orderMotion.pulse===1')
  else:assert pg.evaluate('orderMotion.pulse')==0
  for status in ['confirmed','pending','confirmed']:update(status)
  assert pg.evaluate('orderMotion.pulse')==(0 if reduce else 1)
  pg.evaluate("APCase.orderFailure=true;void cargarPedidosCliente()")
  pg.wait_for_function('!cargandoPedidosCliente')
  assert pg.evaluate('orderMotion.pulse')==(0 if reduce else 1)
  pg.evaluate("APCase.orderFailure=false;const overlay=document.createElement('dialog');overlay.id='orderMotionTestOverlay';document.body.append(overlay);overlay.showModal()")
  update('preparing')
  pg.evaluate("document.getElementById('orderMotionTestOverlay').remove()")
  update('preparing')
  assert pg.evaluate('orderMotion.pulse')==(0 if reduce else 1)
  pg.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true})")
  update('shipped')
  pg.evaluate("delete document.hidden")
  update('shipped')
  assert pg.evaluate('orderMotion.pulse')==(0 if reduce else 1)
  print('PASS registered',width,'reduced' if reduce else 'normal','actual fold repeat and checked status changes; no pulse on unchanged/backward/error')
  c.close()
  c=b.new_context(viewport={'width':width,'height':844},service_workers='block',reduced_motion='reduce' if reduce else 'no-preference')
  c.add_init_script(init)
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=guest_stub))
  c.route('**/ap-public-catalog.js*',lambda r:r.fulfill(content_type='application/javascript',body=''))
  c.route('https://*.supabase.co/**',lambda r:r.abort())
  fake_mode(c)
  pg=c.new_page();pg.goto(guest_url);pg.evaluate('guestOpen()')
  d=pg.locator('#apGuestCheckout');fill(d,'Cartago')
  d.get_by_label('Pago contra entrega',exact=True).check();d.get_by_role('button',name='Confirmar pedido').click()
  expect(d.get_by_role('heading',name='Pedido registrado')).to_be_visible()
  d.get_by_role('button',name='Ver mis pedidos',exact=True).click()
  h=d.locator('[data-gc-history]');card=h.locator('.ap-gc-order-overview');expect(card).to_contain_text('Pendiente de confirmación')
  assert pg.evaluate('orderMotion.pulse')==0
  pg.evaluate("GC.syntheticOrder={payment_mode:'contra_entrega',state:'shipped',order_status:'shipped'}")
  h.get_by_role('button',name='Actualizar').click()
  expect(card).to_contain_text('En camino')
  if not reduce:pg.wait_for_function('orderMotion.pulse===1')
  else:assert pg.evaluate('orderMotion.pulse')==0
  h.get_by_role('button',name='Actualizar').click()
  expect(card).to_contain_text('En camino')
  assert pg.evaluate('orderMotion.pulse')==(0 if reduce else 1)
  h.get_by_role('button',name='Ver pedido #',exact=False).click()
  detail=d.locator('[data-gc-done]');expect(detail).to_be_visible()
  if not reduce:pg.wait_for_function('orderMotion.expand===1')
  else:assert pg.evaluate('orderMotion.expand')==0
  assert pg.evaluate("GC.calls.every(x=>x[0]!=='ap_guest_confirm_receipt')")
  print('PASS guest',width,'reduced' if reduce else 'normal','authoritative update and detail; no extra writes')
  c.close()
 b.close()
