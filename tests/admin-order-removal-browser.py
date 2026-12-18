from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from functools import partial
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os
class H(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(H,directory=str(root)))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}'
stub="""
const sale='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';const confirmed='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sample=(id,status)=>({id,status,sale_date:'2026-12-17T21:00:00Z',total:75000,payment_type:'contado',payment_mode:'contra_entrega',sale_items:[],sale_payment_proofs:[]});
window.T={sales:[sample(sale,'shipped'),sample(confirmed,'confirmed')],changes:[],fail:false};
const notes=new Map();
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'00000000-0000-4000-8000-000000000004'}}}),onAuthStateChange:()=>({})},
 from(t){const q={select:()=>q,order:()=>q,eq:()=>q,in:()=>q,is:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),then:(a,b)=>Promise.resolve({data:t==='sales'?structuredClone(T.sales):[]}).then(a,b)};return q;},
 channel(){const q={on:()=>q,subscribe:()=>q};return q},
 rpc:async(n,a={})=>{
  if(n==='ap_admin_order_archives')return T.fail?{error:{message:'offline'}}:{data:T.sales.filter(s=>s.status==='shipped'&&notes.has(s.id)).map(s=>s.id)};
  if(n==='ap_admin_order_set_archived'){T.changes.push([n,a]);if(a.p_archived)notes.set(a.p_sale_id,a.p_observacion);else notes.delete(a.p_sale_id);return {data:a.p_archived};}
  if(n==='ap_admin_order_archive_note')return {data:notes.get(a.p_sale_id)||null};
  if(n==='admin_actualizar_estado_pedido')T.changes.push([n,a]);
  return {data:[]};
 }
})}
"""
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for width in (320,390,1024):
  c=b.new_context(viewport={'width':width,'height':884},service_workers='block')
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('https://*.supabase.co/**',lambda r:r.abort())
  page=c.new_page();page.goto(base)
  page.evaluate("showAdmin()")
  page.locator('#adminBottomNav [data-admin-view=orders]').click()
  view=page.locator('#adminOrdersView')
  shipped=view.locator('[data-order-filter=shipped]')
  expect(shipped.locator('[data-order-count]')).to_have_text('1')
  shipped.click()
  card=view.locator('#ordersList article')
  expect(card.get_by_text('Pedido #aaaaaaaa')).to_be_visible()
  card.get_by_text('Eliminar de pendientes',exact=True).click()
  field=card.get_by_label('Observación (solo administración)')
  expect(field).to_be_visible()
  field.fill('   ')
  card.get_by_role('button',name='Confirmar eliminación de pendientes').click()
  assert page.evaluate('T.changes.length')==0
  field.fill('  El cliente no confirmó la entrega.  ')
  card.get_by_role('button',name='Confirmar eliminación de pendientes').click()
  expect(shipped.locator('[data-order-count]')).to_have_text('0')
  expect(card).to_have_count(0)
  assert page.evaluate('T.changes')[0][1]['p_observacion']=='El cliente no confirmó la entrega.'
  assert page.evaluate('T.sales[0].status')=='shipped'
  view.locator('#refreshOrdersBtn').click()
  expect(view.locator('#ordersMessage')).to_have_text('Pedidos consultados correctamente.')
  expect(shipped.locator('[data-order-count]')).to_have_text('0')
  view.locator('#showAllOrdersBtn').click()
  archived=card.filter(has_text='Pedido #aaaaaaaa')
  expect(archived.get_by_text('Estado: Despachado')).to_be_visible()
  archived.get_by_text('Quitado de pendientes',exact=True).click()
  archived.get_by_role('button',name='Ver observación').click()
  expect(archived.get_by_text('El cliente no confirmó la entrega.',exact=True)).to_be_visible()
  assert archived.locator('.ap-order-removal').evaluate('(x)=>x.scrollWidth<=x.clientWidth')
  archived.get_by_role('button',name='Volver a Despachados').click()
  expect(shipped.locator('[data-order-count]')).to_have_text('1')
  assert [x[0] for x in page.evaluate('T.changes')]==['ap_admin_order_set_archived']*2
  assert page.evaluate("T.sales[0].status")=='shipped'
  assert not card.filter(has_text='Pedido #bbbbbbbb').locator('.ap-order-removal').count()
  page.evaluate('T.fail=true')
  view.locator('#refreshOrdersBtn').click()
  expect(view.locator('#ordersMessage')).to_contain_text('No pudimos comprobar')
  expect(view.locator('.ap-order-removal')).to_have_count(0)
  print('PASS',width,'admin observation, persist, counts, visibility, restore, fallback and unchanged shipment state')
  c.close()
 b.close()
