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
   if(name==='ap_public_catalogue')return {data:catalog.filter(row=>p.p_ids.includes(row.id)).map(p=>({...p,available:true}))};
   APCase.calls.push(name);
   if(name==='ap_registered_cod_create'){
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
def setup_checkout(page, deferred=False):
    page.evaluate("""defer=>{
      APCase.defer=defer;
      validarCheckout=()=>{};
      window.apShipping={...window.apShipping,get:()=>({shipping_scope:'local'}),reset:()=>{},confirmed:()=>({
        delivery:{address:'Dirección de prueba',barrio:'Barrio',city:'Cartago',phone:'3000000000'},
        receiver:{name:null,mode:'anyone'}
      })};
      tipoPagoSeleccionado='contado';modalidadContadoSeleccionada='contra_entrega';
      window.confirm=()=>true;
      abrirCarrito();void confirmarPedido();
    }""",deferred)

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (320,390,1024):
        ctx=browser.new_context(viewport={'width':width,'height':800})
        ctx.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
        page=ctx.new_page()
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto(url)
        page.locator('.customer-bottom-nav [data-customer-view=catalog]').click()
        catalog=page.locator('#customerCatalog')
        count=page.locator('#cartFloatingCount')
        expect(catalog.get_by_text('Reloj edición clásica')).to_be_visible()
        search=page.get_by_role('searchbox',name='Buscar productos')
        search.fill('clasica bateria')
        expect(catalog.get_by_text('Reloj edición clásica')).to_be_visible()
        expect(catalog.get_by_text('Cable USB')).to_have_count(0)
        search.fill('inexistente')
        expect(catalog.get_by_role('button',name='Limpiar filtros')).to_be_visible()
        catalog.get_by_role('button',name='Limpiar filtros').click()
        expect(search).to_have_value('')
        category=page.get_by_role('combobox',name='Filtrar por categoría')
        expect(category.locator('option')).to_have_count(3)
        category.select_option(label='Tecnología')
        expect(catalog.get_by_text('Cable USB')).to_be_visible()
        expect(catalog.get_by_text('Anillo básico')).to_have_count(0)
        catalog.locator('article').filter(has_text='Reloj edición clásica').get_by_role('button',name='Agregar al carrito').click()
        expect(count).to_have_text('1')
        keys=page.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('ap-cart-v1:'))")
        assert len(keys)==1 and len(keys[0].split(':')[1])==64 and A not in keys[0]
        assert page.evaluate("k=>JSON.parse(localStorage.getItem(k))",keys[0])==[['00000000-0000-4000-8000-000000000011',1]]
        page.reload()
        expect(count).to_have_text('1')
        page.evaluate("APCase.user=2; showCustomer({full_name:'Client B'},'"+B+"')")
        expect(count).to_have_text('0')
        page.evaluate("APCase.user=1; showCustomer({full_name:'Client A'},'"+A+"')")
        expect(count).to_have_text('1')
        setup_checkout(page)
        expect(page.locator('#customerCartModal')).to_be_hidden()
        result=page.locator('#customerOrderResult')
        expect(result.get_by_role('status')).to_contain_text('Pendiente de confirmación')
        assert page.evaluate("k=>localStorage.getItem(k)",keys[0]) is None
        result.get_by_role('button',name='Ver pedido').click()
        target=page.locator('[data-ap-customer-order="00000000-0000-4000-8000-000000000501"]')
        expect(target.locator('.ap-order-fold > summary')).to_be_focused()
        page.get_by_role('button',name='Catálogo',exact=True).click()
        expect(catalog.get_by_text('Reloj edición clásica')).to_be_visible()
        catalog.locator('article').filter(has_text='Reloj edición clásica').get_by_role('button',name='Agregar al carrito').click()
        setup_checkout(page,deferred=True)
        page.wait_for_function("typeof APCase.finish==='function'")
        page.evaluate("APCase.authcb.forEach(cb=>cb('SIGNED_OUT')); APCase.finish()")
        expect(page.locator('#customerOrderResult')).to_have_count(0)
        expect(page.locator('#customerCartModal')).to_have_count(0)
        expect(page.locator('#customerSection')).to_be_hidden()
        assert not errors,errors
        ctx.close()
    browser.close()
print('OK: búsqueda/categorías, restablecer filtros, carrito aislado, éxito con acceso al pedido y cierre de sesión (320/390/1024 px).')
