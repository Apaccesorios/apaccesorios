from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil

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
const notices=['like','comment','order','credit','credit_proof','support'].map((kind,i)=>({kind,id:'00000000-0000-4000-8000-00000000000'+(i+1),created_at:'2026-12-17T19:00:00Z',seen:false}));
const t={status:'self_service',offer:false,messages:[],guide:root};
window.T={calls:[],ready:false,t,badge:0};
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
  if(fn==='ap_admin_notices')return {data:structuredClone(notices)};
  if(fn==='ap_admin_notices_seen'){notices.forEach(n=>{if(args.p_ids.includes(n.id))n.seen=true});return {data:null};}
  if(fn==='ap_support_read')return {data:t};
  if(fn==='ap_support_inbox')return {data:[]};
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

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (320,390,1024):
        ctx=browser.new_context(viewport={'width':width,'height':800},service_workers='block')
        ctx.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.fulfill(content_type='application/json',body='{}'))
        page=ctx.new_page()
        page.goto(f'http://127.0.0.1:{srv.server_port}')
        page.wait_for_function("document.querySelector('#apNoticeBell') && T")
        page.evaluate("T.ready=true; showCustomer({full_name:'Prueba'})")
        bell=page.locator('#apNoticeBell')
        expect(bell).to_be_hidden()
        assert page.evaluate("T.calls.filter(c=>c.fn==='ap_admin_notices').length")==0
        page.evaluate("showAdmin()")
        expect(bell).to_have_attribute('aria-label','Notificaciones, 6 sin leer')
        assert page.locator('#themeBtn').bounding_box()['x']+42 <= width
        bell.click()
        dialog=page.get_by_role('dialog',name='Notificaciones')
        expect(dialog).to_be_visible()
        expect(dialog.get_by_role('button',name='Nuevo comentario en APeople. APeople. Sin leer')).to_be_visible()
        page.evaluate("document.body.classList.add('light')")
        dialog.get_by_role('button',name='Nuevo pedido por revisar. Pedidos. Sin leer').click()
        expect(dialog).to_be_hidden()
        expect(page.locator('#adminOrdersView')).to_be_visible()
        expect(bell).to_have_attribute('aria-label','Notificaciones, 5 sin leer')
        bell.click()
        dialog.get_by_role('button',name='Marcar todas como leídas').click()
        expect(bell).to_have_attribute('aria-label','Notificaciones')
        dialog.get_by_role('button',name='Cerrar notificaciones').click()
        page.evaluate("showCustomer({full_name:'Prueba'})")
        expect(bell).to_be_hidden()
        ctx.close()
    browser.close()
print('OK: mobile and desktop bell, counts, routing, mark as read and customer separation')
