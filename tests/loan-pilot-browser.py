from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)))
Thread(target=server.serve_forever,daemon=True).start()

stub="""
const user='00000000-0000-4000-8000-000000000001';
window.calls=[];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}), getUser:async()=>({data:{user:{id:user}}}),onAuthStateChange:()=>({}),signOut:async()=>({})},
 from(table){calls.push('table:'+table);const q={select:()=>q,order:()=>q,eq:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),
 single:async()=>({data:{id:user}}),then:(resolve,reject)=>Promise.resolve({data:[]}).then(resolve,reject)};return q},
 channel(){const c={on:()=>c,subscribe:()=>c};return c},
 rpc:async(fn)=>{calls.push('rpc:'+fn);return {data:[]}}
})};
"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (320,390,1024):
        context=browser.new_context(viewport={'width':width,'height':800})
        context.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        context.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
        page=context.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.evaluate("showCustomer({full_name:'Cliente ficticio'})")
        page.get_by_role('button',name='Créditos',exact=True).click()
        expect(page.get_by_role('button',name='Abrir Préstamos')).to_be_hidden()
        page.evaluate("showAdmin()")
        page.get_by_role('button',name='Más',exact=True).click()
        page.get_by_role('button',name='Préstamos',exact=False).click()
        admin=page.frame_locator('#apLoanFrameSlot iframe')
        expect(admin.get_by_role('heading',name='Vista de administrador')).to_be_visible()
        expect(page.locator('#apLoanFrameSlot iframe')).to_have_attribute('sandbox','allow-scripts allow-forms')
        assert admin.locator('body').evaluate("(e) => e.scrollWidth <= innerWidth")
        page.get_by_role('button',name='Mostrar prueba en Créditos de cliente').click()
        admin.get_by_role('button',name='Aumento por autorizar').click()
        admin.get_by_role('button',name='Autorizar aumento de $50.000').click()
        expect(admin.locator('#balance')).to_have_text('$400.000')
        page.get_by_role('button',name='Cerrar Préstamos').click()
        page.evaluate("document.body.classList.add('light'); showCustomer({full_name:'Cliente ficticio'})")
        page.get_by_role('button',name='Créditos',exact=True).click()
        page.get_by_role('button',name='Abrir Préstamos').click()
        client=page.frame_locator('#apLoanFrameSlot iframe')
        expect(client.get_by_role('heading',name='Vista de cliente')).to_be_visible()
        expect(client.locator('html')).to_have_class('light')
        expect(client.get_by_role('button',name='Administrador',exact=True)).to_be_hidden()
        client.get_by_label('Frecuencia').select_option('14')
        client.get_by_role('checkbox').check()
        client.get_by_role('button',name='Enviar solicitud de prueba').click()
        expect(client.get_by_text('Por revisar',exact=True)).to_be_visible()
        expect(client.locator('#balance')).to_have_text('$400.000')
        page.get_by_role('button',name='Cerrar Préstamos').click()
        page.evaluate("showAdmin()")
        page.get_by_role('button',name='Más',exact=True).click()
        page.get_by_role('button',name='Préstamos',exact=False).click()
        expect(admin.get_by_text('Por revisar',exact=True)).to_be_visible()
        expect(admin.get_by_text('$101.000',exact=True)).to_be_visible()
        admin.get_by_role('button',name='Aprobar solicitud').click()
        expect(admin.locator('#balance')).to_have_text('$299.000')
        admin.get_by_role('button',name='Registrar desembolso simulado').click()
        expect(admin.locator('#balance')).to_have_text('$299.000')
        admin.get_by_role('button',name='Verificar pago de la próxima cuota').click()
        expect(admin.locator('#balance')).to_have_text('$349.500')
        admin.get_by_role('button',name='Verificar pago de la próxima cuota').click()
        expect(admin.locator('#balance')).to_have_text('$400.000')
        expect(admin.get_by_text('Pagado',exact=True)).to_be_visible()
        assert not any('loan' in c or 'prestam' in c for c in page.evaluate('calls'))
        page.evaluate("showCustomer({full_name:'Cliente ficticio'})")
        expect(page.locator('#apLoanPilot')).to_be_hidden()
        assert not errors, errors
        context.close()
    browser.close()
print('OK: prueba de cliente desde Créditos, flujo de administrador, aislamiento, cupo y cierre (320/390/1024 px).')
