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
   if(name==='ap_cotizar_compra_credito') {
     APCase.quoteArgs=p;
     const weekly=p.p_frequency==='weekly',n=weekly?4:2, days=weekly?7:15;
     return {data:{currency:'COP',gross:30000,discount:0,principal:30000,charges:0,total:30000,reference_date:'2026-12-18',
       installments:Array.from({length:n},(_,i)=>({number:i+1,example_due_date:i%2?'2027-01-02':'2026-12-25',days_after_approval:(i+1)*days,amount:30000/n}))}};
   }
   if(name==='ap_confirmar_compra_credito'){APCase.creditArgs=p;return {data:id(501)};}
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
  for frequency,count,amount in [('weekly',4,'7.500'),('biweekly',2,'15.000')]:
   pg.locator('#customerCatalog article').first.get_by_role('button',name='Agregar al carrito').click()
   pg.evaluate("""freq=>{
     validarCheckout=()=>{};
     window.apShipping={...window.apShipping,get:()=>({shipping_scope:'local'}),reset:()=>{},confirmed:()=>({
       delivery:{address:'Calle Demo',barrio:'Prueba',city:'Cartago',phone:'3000000000'},receiver:{name:null,mode:'anyone'}
     })};
     tipoPagoSeleccionado='credito';frecuenciaSeleccionada=freq;
     abrirCarrito();void confirmarPedido();
   }""",frequency)
   d=pg.get_by_role('dialog',name='Revisa tu compra a crédito')
   expect(d).to_be_visible()
   expect(d.locator('li')).to_have_count(count)
   expect(d.locator('li').first).to_contain_text(amount)
   expect(d).to_contain_text('Intereses y cargos')
   expect(d).to_contain_text('Total a pagar')
   expect(d).to_contain_text('Fechas definitivas',ignore_case=True)
   assert pg.evaluate("!APCase.calls.includes('ap_confirmar_compra_credito') || APCase.creditArgs.p_frequency!==APCase.quoteArgs.p_frequency")
   d.get_by_role('button',name='Confirmar compra a crédito').click()
   expect(d).to_have_count(0)
   expect(pg.locator('#customerOrderResult')).to_be_visible()
   pg.wait_for_function("APCase.creditArgs?.p_expected_total===30000 && APCase.creditArgs?.p_frequency===APCase.quoteArgs?.p_frequency")
  assert not errors,errors
  ctx.close()
 b.close()
print('OK: cotización semanal/quincenal exacta en el diálogo antes de enviar, 320/390/1024px.')
