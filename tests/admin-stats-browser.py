import os, tempfile, threading, zipfile
from datetime import datetime, timezone
from openpyxl import load_workbook
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright

class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
repo=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(repo)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base='http://127.0.0.1:'+str(server.server_port)
stub=r"""
window.ALLOWED=true; window.CALLS=[];
const rows={
  sales:[
   {id:'1',sale_date:'2026-12-22T05:00:00.000Z',status:'confirmed',total:100000,sale_items:[{product_id:'p',product_name:'=2+2',quantity:2,subtotal:100000}]},
   {id:'2',sale_date:'2026-12-23T05:00:00.000Z',status:'cancelled',total:90000,sale_items:[{product_id:'x',product_name:'No vendidos',quantity:5,subtotal:90000}]},
   {id:'3',sale_date:'2026-12-22T04:59:59.999Z',status:'delivered',total:999999,sale_items:[{product_id:'old',product_name:'VENTA HISTÓRICA',quantity:7,subtotal:999999}]},
   {id:'4',sale_date:'2026-12-23T08:00:00.000Z',status:'delivered',total:110000,sale_items:[{product_id:'new',product_name:'Venta nueva',quantity:1,subtotal:110000}]}
  ],
  payments:[{id:'1',payment_date:'2026-12-23T06:00:00.000Z',amount:25000}],
  credit_applications:[{id:'1',created_at:'2026-12-23T06:00:00.000Z',requested_limit:50000,status:'pending'}],
  credit_accounts:[{id:'1',used_balance:75000}],
  installments:[
    {id:'1',amount:40000,paid_amount:20000,due_date:'2026-01-16',status:'partial',credits:{status:'active'}},
    {id:'2',amount:120000,paid_amount:0,due_date:'2026-01-13',status:'pending',credits:{status:'cancelled'}},
    {id:'3',amount:99000,paid_amount:0,due_date:'2026-01-13',status:'cancelled',credits:{status:'active'}}
  ],
  admin_obtener_productos:[{id:'p',name:'Producto bajo stock',active:true,stock:2}]
};
function chain(table) {
  const n={}, filters=[];
  for(const method of ['select','gte','lt','lte','neq','order'])n[method]=(...x)=>{CALLS.push([table,method,...x]); if(method==='gte'||method==='lt')filters.push([method,...x]);return n;};
  n.range=(a,b)=>Promise.resolve({data:(rows[table]||[]).filter(r=>filters.every(([m,k,v])=>m==='gte'?r[k]>=v:r[k]<v)).slice(a,b+1),error:null});
  return n;
}
window.supabase={createClient:()=>({
auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({}),getUser:async()=>({data:{user:null}})},
rpc:(fn)=>(fn==='is_admin'?Promise.resolve({data:ALLOWED,error:null}):chain(fn)),from:chain
})};
"""
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ['AP_CHROME'],args=['--no-sandbox'])
 for width in [390,1024]:
  ctx=browser.new_context(viewport={'width':width,'height':920},accept_downloads=True,service_workers='block')
  ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  page=ctx.new_page()
  page.clock.install(time=datetime(2026,12,23,15,tzinfo=timezone.utc))
  page.goto(base+'/')
  page.evaluate('cargarProductos=()=>{}; showAdmin()')
  page.locator('#adminBottomNav').get_by_role('button',name='Más').click()
  page.get_by_role('button',name='Estadísticas').click()
  view=page.locator('#adminStatsView')
  view.get_by_text('Producto bajo stock').wait_for()
  assert view.get_by_text('No vendidos').count()==0
  assert view.get_by_text('=2+2',exact=True).is_visible()
  assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
  assert view.locator('[data-stats-date]').get_attribute('min')=='2026-12-22'
  assert not view.get_by_text('VENTA HISTÓRICA',exact=True).is_visible()
  view.locator('[data-stats-date]').fill('2026-12-23')
  view.get_by_text('Producto bajo stock').wait_for()
  with page.expect_download() as pending:
   view.get_by_role('button',name='Descargar Excel').click()
  dl=pending.value
  with tempfile.TemporaryDirectory() as temp:
   path=Path(temp)/dl.suggested_filename
   dl.save_as(path)
   assert path.name=='AP-ACCESORIOS-2026-12-22-a-2026-12-23.xlsx'
   with zipfile.ZipFile(path) as z:
    assert z.testzip() is None
   wb=load_workbook(path,data_only=False)
   assert wb.sheetnames==['Resumen','Pedidos','Productos vendidos','Abonos verificados','Créditos y cuotas','Inventario actual']
   assert wb['Productos vendidos']['A2'].value=='=2+2'
   assert wb['Productos vendidos']['A2'].data_type=='s'
   assert wb['Productos vendidos']['A3'].value=='Venta nueva'
   assert wb['Productos vendidos']['C3'].value==110000
   assert wb['Productos vendidos']['A4'].value is None
   assert ('Pedidos',3) in [row[:2] for row in wb['Resumen'].values]
   assert ('Pedidos aprobados (no caja)',210000) in [row[:2] for row in wb['Resumen'].values]
   assert ('Cupo utilizado actual',75000) in [row[:2] for row in wb['Resumen'].values]
   assert wb['Productos vendidos']['C2'].value==100000
   assert wb['Abonos verificados']['B2'].value==25000
   assert ('Saldo cuota','Vencida',20000,'2026-01-16') in list(wb['Créditos y cuotas'].values)
   assert len([row for row in wb['Créditos y cuotas'].values if row[0]=='Saldo cuota'])==1
   assert ('Saldo de cuotas con vencimiento hasta hoy',20000) in [row[:2] for row in wb['Resumen'].values]
   assert wb['Inventario actual']['B2'].value==2
  assert page.evaluate("CALLS.some(r=>r.join('|')==='sales|gte|sale_date|2026-12-22T05:00:00.000Z')")
  assert page.evaluate("CALLS.some(r=>r.join('|')==='sales|lt|sale_date|2026-12-24T05:00:00.000Z')")
  assert page.evaluate("CALLS.some(r=>r.join('|')==='payments|gte|payment_date|2026-12-23T05:00:00.000Z')")
  view.locator('[data-stats-period]').select_option('daily')
  view.get_by_text('Venta nueva',exact=True).wait_for()
  assert not view.get_by_text('=2+2',exact=True).is_visible()
  assert page.evaluate("CALLS.some(r=>r.join('|')==='sales|gte|sale_date|2026-12-23T05:00:00.000Z')")
  view.locator('[data-stats-date]').fill('2026-12-21')
  view.get_by_text('Venta nueva',exact=True).wait_for()
  assert view.locator('[data-stats-date]').input_value()=='2026-12-23'
  assert not view.get_by_text('VENTA HISTÓRICA',exact=True).is_visible()
  page.evaluate('ALLOWED=false')
  view.get_by_role('button',name='Actualizar').click()
  view.get_by_text('No se pudieron cargar',exact=False).wait_for()
  assert view.get_by_role('button',name='Descargar Excel').is_disabled()
  assert not view.get_by_text('Producto bajo stock').is_visible()
  page.evaluate('showLogin()')
  assert not view.is_visible()
  ctx.close()
  print(f'OK {width}: navegación, rangos Colombia, totales separados, XLSX real de seis hojas sin fórmulas y rol denegado.')
 browser.close()
