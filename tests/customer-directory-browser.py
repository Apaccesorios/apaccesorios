from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_):pass
root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
stub="""
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const list=[{id:id(10),user_id:id(1),full_name:'Cliente ficticio aprobado'},{id:id(11),user_id:id(2),full_name:'Cliente ficticio sin cupo'},{id:id(12),user_id:id(3),full_name:'Compra de invitado'}];
window.dirFixture={flags:[{id:id(10),kind:'registered',hidden:false,credit_active:true},{id:id(11),kind:'registered',hidden:false,credit_active:false},{id:id(12),kind:'guest',hidden:false,credit_active:false}],writes:[],fail:false};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:dirFixture.logged?{user:{id:id(99)}}:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({})},
 rpc:async(n,args)=>{
   if(n==='ap_admin_customer_directory_flags')return dirFixture.fail?{error:{message:'controlled failure'}}:{data:dirFixture.flags.map(r=>({...r}))};
   if(n==='ap_admin_customer_directory_set'){
     dirFixture.writes.push(args);
     const r=dirFixture.flags.find(a=>a.id===args.p_customer_id);r.hidden=args.p_hidden;return {data:{...r}};
   }
   return {data:[]};
 },
 from(n){const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),then:(a,b)=>Promise.resolve({data:n==='customers'?list:[]}).then(a,b)};return q;}
})};
"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
    for w,h in [(320,568),(390,844),(1024,768)]:
        ctx=b.new_context(viewport={'width':w,'height':h},service_workers='block')
        ctx.route('https://*.supabase.co/**',lambda r:r.abort())
        ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(body=stub,content_type='text/javascript'))
        pg=ctx.new_page();pg.goto(f'http://127.0.0.1:{server.server_port}')
        pg.evaluate("dirFixture.logged=true;showAdmin();mostrarVistaAdmin('customers')")
        view=pg.locator('#adminCustomersView')
        expect(view.get_by_text('Cliente ficticio aprobado',exact=True)).to_be_visible()
        expect(view.get_by_text('Compra de invitado',exact=True)).to_have_count(0)
        f=pg.locator('#apDirectoryFilter');f.select_option('credit')
        expect(view.get_by_text('Cliente ficticio sin cupo',exact=True)).to_have_count(0)
        f.select_option('guest')
        guest=view.locator('article').filter(has_text='Compra de invitado')
        guest.get_by_role('button',name='Ver ficha').click()
        section=pg.locator('#adminCustomerDetail')
        section.get_by_text('Quitar del directorio',exact=True).click()
        section.get_by_label('Motivo interno').fill('Dato de prueba')
        section.get_by_role('button',name='Cancelar').click()
        assert pg.evaluate('dirFixture.writes.length')==0
        section.get_by_text('Quitar del directorio',exact=True).click()
        section.get_by_label('Motivo interno').fill('Pedido de prueba')
        section.get_by_role('button',name='Confirmar: quitar del directorio').click()
        expect(view.get_by_text('Ficha quitada del directorio.',exact=False)).to_be_visible()
        expect(guest).to_have_count(0)
        f.select_option('hidden')
        clean=view.get_by_role('button',name='Limpiar lista',exact=True)
        expect(clean).to_be_visible()
        pg.once('dialog',lambda d:d.dismiss())
        clean.click()
        expect(guest).to_be_visible()
        pg.once('dialog',lambda d:d.accept())
        clean.click()
        expect(guest).to_have_count(0)
        assert pg.evaluate("dirFixture.writes.length===1 && JSON.parse(localStorage.getItem('ap-dir-cleared-v1:'+id(99))).includes(id(12))")
        view.get_by_role('button',name='Actualizar lista').click()
        show=view.get_by_role('button',name='Ver fichas ocultas (1)',exact=True)
        expect(show).to_be_visible()
        expect(guest).to_have_count(0)
        show.click()
        expect(guest).to_be_visible()
        expect(view.get_by_role('button',name='Ocultar estas fichas',exact=True)).to_be_visible()
        guest.get_by_role('button',name='Ver ficha').click()
        section.get_by_text('Restaurar ficha al directorio',exact=True).click()
        section.get_by_role('button',name='Confirmar restauración').click()
        expect(view.get_by_text('Ficha restaurada',exact=False)).to_be_visible()
        assert pg.evaluate('dirFixture.writes.length===2&&dirFixture.writes[0].p_reason==="Pedido de prueba"&&dirFixture.writes[1].p_hidden===false')
        pg.evaluate('dirFixture.fail=true')
        view.get_by_role('button',name='Actualizar lista').click()
        expect(view.get_by_text('No pudimos cargar el directorio',exact=False)).to_be_visible()
        pg.evaluate("showLogin('',true)")
        expect(view).to_be_hidden()
        assert pg.locator('#adminCustomersList').inner_text()==''
        print('PASS',w,'default registered, guest separate, credit, cancel, hide, restore, fail closed & logout',flush=True)
        ctx.close()
    b.close()
