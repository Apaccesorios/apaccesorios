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
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for w in (320,390):
  for light in (False,True):
   ctx=b.new_context(viewport={'width':w,'height':800},service_workers='block')
   ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
   ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
   q=ctx.new_page();q.set_default_timeout(5500);q.goto(url)
   q.evaluate("""light=>{document.documentElement.classList.toggle('light',light);document.body.classList.toggle('light',light)}""",light)
   q.locator('#customerCatalog article').first.get_by_role('button',name='Agregar al carrito').click()
   q.locator('#customerCartFab').click();q.locator('#confirmOrderBtn').click()
   out=q.evaluate("""()=>{
     const a=s=>document.querySelector(s), r=s=>{const e=a(s), b=e?.getBoundingClientRect();return b&&b.width?[b.left,b.top,b.width,b.height,b.bottom].map(n=>Math.round(n)):null};
     return {box:r('#customerCartPanel'),header:r('#customerCartHeader'),close:r('#closeCustomerCart'),delivery:r('#checkoutDeliveryStep'),firstControl:r('#checkoutDeliveryCity'),action:r('#checkoutConfirmDelivery'),overflow:a('#customerCartPanel').scrollWidth-a('#customerCartPanel').clientWidth,scroller:a('#customerCartPanel').scrollHeight>a('#customerCartPanel').clientHeight,headerPosition:getComputedStyle(a('#customerCartHeader')).position}
    }""")
   q.locator('#checkoutConfirmDelivery').scroll_into_view_if_needed()
   panel=q.locator('#customerCartPanel').bounding_box()
   close=q.locator('#closeCustomerCart').bounding_box()
   assert out['overflow']==0 and out['headerPosition']=='sticky' and out['firstControl'][3]>=44,out
   assert close['width']>=44 and close['height']>=44 and panel['y']<=close['y']<=panel['y']+panel['height']-44,(panel,close)
   q.evaluate("document.getElementById('checkoutDeliveryStep').hidden=true;document.getElementById('checkoutPaymentStep').hidden=false;")
   back=q.locator('#checkoutBackBtn')
   back.scroll_into_view_if_needed()
   submit=q.locator('#checkoutSubmitBtn')
   ba,su=back.bounding_box(),submit.bounding_box()
   assert ba['height']>=44 and ba['width']==su['width'] and abs(ba['x']-su['x'])<1
   assert ba['y']-su['y']-su['height']>=10
   visual=back.evaluate("(e)=>[getComputedStyle(e).borderTopLeftRadius,getComputedStyle(e).color,getComputedStyle(e).backgroundColor]")
   assert float(visual[0].removesuffix('px'))>=10 and visual[1]!=visual[2],visual
   back.click()
   expect(q.locator('#cartItems')).to_be_visible()
   q.locator('#closeCustomerCart').click()
   assert not q.locator('#customerCartModal').is_visible()
   print('PASS',w,light,out,'after scroll',panel,close)
   ctx.close()
 b.close()
