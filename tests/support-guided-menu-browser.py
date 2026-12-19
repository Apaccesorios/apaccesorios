from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, re, shutil

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(Path(__file__).resolve().parents[1])))
Thread(target=srv.serve_forever,daemon=True).start()

stub=r"""
const user='00000000-0000-4000-8000-000000000001';
const root={text:'¿Sobre qué tema necesitas ayuda?\n1. Pedidos y domicilios\n2. Créditos y cuotas',options:[
  {number:1,label:'Pedidos y domicilios'},{number:2,label:'Créditos y cuotas'}]};
const delivery={text:'Pedidos y domicilios:\n1. ¿Cuánto falta para que llegue mi pedido?\n0. Volver al menú principal',options:[
  {number:1,label:'¿Cuánto falta para que llegue mi pedido?'},{number:0,label:'Volver al menú principal'}]};
const t={status:'self_service',offer:false,messages:[],guide:root};
const pending={id:'00000000-0000-4000-8000-000000000003',customer_name:'Caso pendiente',status:'pending'};
const active={id:'00000000-0000-4000-8000-000000000004',customer_name:'Caso en atención',status:'active'};
const resolved={id:'00000000-0000-4000-8000-000000000005',customer_name:'Caso resuelto antiguo',status:'resolved'};
window.T={calls:[],ready:false,t,badge:0,inbox:[pending,active,resolved]};
const ask=(body,kind)=>({id:t.messages.length+1,kind,body,created_at:new Date().toISOString()});
window.supabase={createClient:()=>({
 auth:{
 getSession:async()=>({data:{session:T.ready?{user:{id:user}}:null}}),
 getUser:async()=>({data:{user:{id:user}}}),onAuthStateChange:()=>({})
 },
 from(){const q={select:()=>q,order:()=>q,eq:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),
 single:async()=>({data:{id:user}}),then:(resolve,reject)=>Promise.resolve({data:[]}).then(resolve,reject)};return q},
 channel(){const c={on:()=>c,subscribe:()=>c};return c},
 rpc:async(fn,args)=>{
  T.calls.push({fn,args});
  if(fn==='ap_support_read')return {data:args?.p_thread?{...t,status:pending.status,messages:[]}:t};
  if(fn==='ap_support_inbox')return {data:T.inbox};
  if(fn==='ap_support_resolve'){pending.status='resolved';return {data:{...t,status:'resolved'}};}
  if(fn==='ap_support_send'){
   const msg=args.p_body;
   t.messages.push(ask(msg,'customer'));
   if(msg==='Menú'||msg==='0'){t.guide=root;t.offer=false;t.messages.push(ask(root.text,'assistant'))}
   else if(msg==='1'&&t.guide===root){t.guide=delivery;t.messages.push(ask(delivery.text,'assistant'))}
   else if(msg==='1'&&t.guide===delivery){t.guide=null;t.messages.push(ask('Tu pedido de prueba está en camino.','assistant'))}
   else {t.guide=null;t.offer=true;t.messages.push(ask('Toca «Hablar con un asesor».','assistant'))}
   return {data:t};
  }
  if(fn==='ap_support_escalate'){t.status='pending';t.offer=false;t.guide=null;return {data:t}}
  return {data:[]};
 }
})};
"""
# Chromium cannot expose an iPhone home indicator; exercise the installed
# portrait iOS rule with a simulated safe area in addition to the normal CSS.
stylesheet=(Path(__file__).resolve().parents[1]/'styles.css').read_text()
ios_nav=re.search(r'@media \(display-mode: standalone\) and \(orientation: portrait\) \{\s*@supports \(-webkit-touch-callout: none\) \{\s*:root \{([^}]+)\}',stylesheet)[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (320,390,1024):
        ctx=browser.new_context(viewport={'width':width,'height':800},service_workers='block')
        ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.fulfill(content_type='application/json',body='{}'))
        page=ctx.new_page()
        page.set_default_timeout(6500)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{srv.server_port}')
        page.wait_for_function("document.querySelector('#apSupportFab') && T")
        page.evaluate("T.ready=true; showCustomer({full_name:'Prueba'})")
        fab=page.get_by_role('button',name='Abrir servicio al cliente')
        cart=page.get_by_role('button',name='Abrir mi carrito')
        expect(cart).to_be_visible()
        nav=page.locator('.customer-bottom-nav')
        def aligned():
            left,right,bar=fab.bounding_box(),cart.bounding_box(),nav.bounding_box()
            size,gap=(44,7) if width<=600 else (54,10)
            return abs(left['y']-right['y'])<0.5 and left['width']==right['width']==size and left['height']==right['height']==size and abs(left['x']-(width-right['x']-right['width']))<0.5 and gap-1 <= bar['y']-left['height']-left['y'] <= gap+1
        assert aligned(), width
        def compact(n, count, reserved=0):
            assert n.locator('button').count()==count
            rect=n.bounding_box()
            assert rect['height'] <= 48+reserved and abs(rect['y']+rect['height']-800)<1, (width,rect)
            ratios=n.evaluate("""bar => {
              const rgb=v=>(v.match(/[0-9.]+/g)||[]).map(Number);
              const lum=a=>a.slice(0,3).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4)
                .reduce((r,n,i)=>r+n*[.2126,.7152,.0722][i],0);
              return [...bar.querySelectorAll('button')].map(b=>{
                const btn=rgb(getComputedStyle(b).backgroundColor);
                const bg=lum(btn[3]===0?rgb(getComputedStyle(bar).backgroundColor):btn);
                const contrast=node=>{const fg=lum(rgb(getComputedStyle(node).color));return (Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05)};
                return [contrast(b.querySelector('small')),contrast(b.querySelector('svg')),b.classList.contains('active'),getComputedStyle(b).color];
              });
            }""")
            assert all(c[0]>=4.5 and c[1]>=3 for c in ratios), (width,ratios)
            assert any(c[2] for c in ratios) and len({c[3] for c in ratios})>1, ratios
            for button in n.locator('button').all():
                b=button.bounding_box()
                icon=button.locator('svg').bounding_box()
                label=button.locator('small').bounding_box()
                assert b['height'] >= 44 and icon['width'] >= 24 and label['height']>=10
                assert rect['y'] <= icon['y'] and icon['y']+icon['height'] <= label['y']
                assert b['width'] >= 44
                assert label['y']+label['height'] <= rect['y']+rect['height']-reserved
                expect(button.locator('small')).to_be_visible()
        compact(nav,6)
        page.evaluate("document.body.classList.add('light')")
        compact(nav,6)
        page.add_style_tag(content=':root.simulated-ios {'+ios_nav+'}')
        page.evaluate("document.documentElement.style.setProperty('--nav-device-inset','34px')")
        compact(nav,6,34)
        normal_top=nav.bounding_box()['y']
        page.evaluate("document.documentElement.classList.add('simulated-ios')")
        compact(nav,6,20)
        assert nav.bounding_box()['y']-normal_top==14
        page.evaluate("document.documentElement.style.setProperty('--nav-device-inset','12px')")
        compact(nav,6,12)
        page.evaluate("document.documentElement.style.setProperty('--nav-device-inset','34px')")
        page.wait_for_function("""() => {
          const help=document.querySelector('#apSupportFab').getBoundingClientRect();
          const cart=document.querySelector('#customerCartFab').getBoundingClientRect();
          const nav=document.querySelector('.customer-bottom-nav').getBoundingClientRect();
          return Math.abs(help.y-cart.y)<.5 && nav.top-help.bottom>=6;
        }""")
        assert aligned(), width
        cart.click()
        expect(page.locator('#customerCartModal')).to_be_visible()
        page.get_by_role('button',name='Cerrar carrito').click()
        expect(page.locator('#customerCartModal')).to_be_hidden()
        assert aligned(), width
        fab.click()
        dialog=page.locator('#apSupport')
        expect(dialog).to_be_visible()
        expect(dialog.get_by_text('¿Sobre qué tema necesitas ayuda?',exact=False)).to_be_visible()
        draft=dialog.get_by_role('textbox',name='Escribe un mensaje')
        draft.fill('Borrador')
        draft.press('End'); draft.press('Enter'); draft.press('A')
        expect(draft).to_have_value('Borrador\nA')
        assert page.evaluate("T.calls.filter(c=>c.fn==='ap_support_send').length")==0
        choices=dialog.get_by_role('list',name='Opciones numeradas')
        expect(choices.get_by_text('Pedidos y domicilios',exact=True)).to_be_visible()
        expect(choices.locator('li').first.locator('strong')).to_have_text('1')
        expect(choices.get_by_role('button',name='1 Pedidos y domicilios',exact=True)).to_be_visible()
        expect(dialog.get_by_role('button',name='Ver opciones')).to_have_count(0)
        expect(draft).to_have_attribute('inputmode','numeric')
        send=dialog.get_by_role('button',name='Enviar mensaje')
        choices.get_by_role('button',name='1 Pedidos y domicilios',exact=True).click()
        expect(draft).to_have_value('Borrador\nA')
        expect(choices.get_by_text('¿Cuánto falta para que llegue mi pedido?',exact=True)).to_be_visible()
        expect(choices.get_by_role('button',name='0 Volver al menú principal',exact=True)).to_be_visible()
        draft.fill('1')
        dialog.get_by_role('button',name='Cerrar servicio al cliente').click()
        expect(dialog).to_be_hidden()
        fab.click()
        expect(draft).to_have_value('1')
        send.click()
        expect(dialog.get_by_text('Tu pedido de prueba está en camino.')).to_be_visible()
        expect(choices).to_have_count(0)
        expect(dialog.get_by_text('Escribe 0 para volver al menú.')).to_be_visible()
        draft.fill('0');send.click()
        expect(choices.get_by_text('Pedidos y domicilios',exact=True)).to_be_visible()
        draft.fill('no entiendo');send.click()
        expect(choices).to_have_count(0)
        dialog.get_by_role('button',name='Hablar con un asesor').click()
        expect(dialog.get_by_text('Esperando asesor')).to_be_visible()
        expect(draft).to_have_attribute('inputmode','text')
        assert page.evaluate("T.calls.filter(c=>c.fn==='ap_support_send').map(c=>c.args.p_body)")==['1','1','0','no entiendo']
        draft.fill('Borrador anterior')
        dialog.get_by_role('button',name='Cerrar servicio al cliente').click()
        page.evaluate("Object.assign(T.t, {chat_start_id:25,status:'self_service',messages:[],offer:false,guide:{text:'Nuevo chat', options:[{number:1,label:'Pedidos y domicilios'}]}})")
        fab.click()
        expect(dialog.get_by_text('Nuevo chat',exact=False)).to_be_visible()
        expect(draft).to_have_value('')
        dialog.get_by_role('button',name='Cerrar servicio al cliente').click()
        page.evaluate("showAdmin()")
        admin_nav=page.locator('#adminBottomNav')
        expect(admin_nav).to_be_visible()
        compact(admin_nav,5,20)
        page.evaluate("document.body.classList.remove('light')")
        compact(admin_nav,5,20)
        admin_nav.get_by_role('button',name='Pedidos').click()
        expect(page.locator('#adminOrdersView')).to_be_visible()
        compact(admin_nav,5,20)
        page.get_by_role('button',name='Abrir servicio al cliente',exact=False).click()
        expect(dialog.get_by_role('button',name='Caso pendiente',exact=False)).to_be_visible()
        expect(dialog.get_by_role('button',name='Caso en atención',exact=False)).to_be_visible()
        expect(dialog.get_by_role('button',name='Caso resuelto antiguo',exact=False)).to_have_count(0)
        dialog.get_by_role('button',name='Caso pendiente',exact=False).click()
        dialog.get_by_role('button',name='Marcar como resuelto').click()
        expect(dialog.get_by_role('heading',name='Chats de soporte')).to_be_visible()
        expect(dialog.get_by_role('button',name='Caso pendiente',exact=False)).to_have_count(0)
        expect(dialog.get_by_role('button',name='Caso en atención',exact=False)).to_be_visible()
        assert not errors,errors
        ctx.close()
    browser.close()
print('OK: barras compactas, área segura y botones alineados; menú, borrador y traspaso a asesor.')
