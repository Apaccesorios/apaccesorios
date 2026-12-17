from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, shutil

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

repo=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(repo)))
Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}'
stub=r"""
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const drafts=Array.from({length:65},(_,i)=>({id:id(i+1),name:'Producto '+String(i+1).padStart(2,'0'),category:'Accesorios',cost:i===2?null:19000,reference:'REF-'+(i+1),photo_count:i===1?0:1,needs_photo:i===1,status:'draft'}));
window.draftEvents=[];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:id(401)}}}),onAuthStateChange:()=>({}),signOut:async()=>({})},
 from(){const q={select:()=>q,order:()=>q,eq:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),single:async()=>({data:{id:id(401)}}),then:(resolve,reject)=>Promise.resolve({data:[]}).then(resolve,reject)};return q},
 channel(){const c={on:()=>c,subscribe:()=>c};return c},
 rpc:async(fn,p)=>{
   if(fn==='ap_catalog_draft_list'){
     draftEvents.push([fn,p]);
     const f=drafts.filter(d=>!p.p_query||d.reference===p.p_query||d.name.includes(p.p_query));
     return {data:{items:f.slice(p.p_offset,p.p_offset+p.p_limit),total:f.length}};
   }
   if(fn==='ap_catalog_draft_get'){
     const d=drafts.find(d=>d.id===p.p_id);
     return {data:{...d,description:'Descripción de prueba',source_retail:47000,missing_photo_count:d.reference==='REF-4'?1:0,images:d.photo_count?['draft-'+d.id+'-01.jpeg']:[]}};
   }
   if(fn==='ap_catalog_draft_publish'){
     draftEvents.push([fn,p]); drafts.splice(drafts.findIndex(d=>d.id===p.p_id),1);
     return {data:id(111)};
   }
   return {data:[]};
 },
 storage:{from(bucket){return {
   createSignedUrl:async(path,ttl)=>{draftEvents.push(['sign',bucket,path,ttl]);return {data:{signedUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'}}},
   download:async(path)=>{draftEvents.push(['download',bucket,path]);return {data:new Blob([new Uint8Array([255,216,255,224,1,2,3,4,5,6,7,8,9])],{type:'image/jpeg'})}},
   upload:async(path,blob,options)=>{draftEvents.push(['upload',bucket,path,blob.size,options]);return {data:null,error:{statusCode:409,message:'The resource already exists'}}}
 }}}
})};
"""

with sync_playwright() as pw:
    engine=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (320,390,1024):
        ctx=engine.new_context(viewport={'width':width,'height':800})
        ctx.route('https://cdn.jsdelivr.net/**',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
        page=ctx.new_page()
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto(url)
        page.evaluate("showCustomer({full_name:'Cliente ficticio'})")
        expect(page.get_by_role('button',name='Borradores de productos',exact=False)).to_have_count(0)
        assert page.evaluate("draftEvents.length===0")
        page.evaluate("showAdmin(); if(innerWidth===390)document.body.classList.add('light')")
        page.get_by_role('button',name='Más',exact=True).click()
        page.get_by_role('button',name='Borradores de productos',exact=False).click()
        d=page.get_by_role('dialog',name='Borradores de productos')
        expect(d.get_by_text('1–30 de 65')).to_be_visible()
        assert d.evaluate('(e)=>e.scrollWidth<=e.clientWidth')
        d.get_by_role('button',name='Siguiente').click()
        expect(d.get_by_text('31–60 de 65')).to_be_visible()
        d.get_by_role('button',name='Siguiente').click()
        expect(d.get_by_text('61–65 de 65')).to_be_visible()
        expect(d.get_by_role('button',name='Siguiente')).to_be_disabled()
        search=d.get_by_role('searchbox')
        search.fill('REF-2')
        expect(d.get_by_text('1–1 de 1')).to_be_visible()
        d.get_by_role('button',name='Producto 02',exact=False).click()
        expect(d.get_by_text('No hay una foto confirmada.',exact=False)).to_be_visible()
        expect(d.get_by_role('button',name='Publicar',exact=True)).to_be_disabled()
        expect(d.get_by_label('Costo interno por confirmar (COP)')).to_be_hidden()
        d.get_by_role('button',name='Volver a borradores').click()
        search.fill('REF-4')
        d.get_by_role('button',name='Producto 04',exact=False).click()
        expect(d.get_by_text('Hay fotos pendientes de cargar.',exact=False)).to_be_visible()
        expect(d.get_by_role('button',name='Publicar',exact=True)).to_be_disabled()
        d.get_by_role('button',name='Volver a borradores').click()
        search.fill('REF-3')
        d.get_by_role('button',name='Producto 03',exact=False).click()
        expect(d.get_by_role('link',name='Abrir foto original 1')).to_be_visible()
        expect(d.get_by_label('Precio de venta (COP)')).to_have_value('')
        expect(d.get_by_label('Existencias')).to_have_value('')
        expect(d.get_by_label('Costo interno por confirmar (COP)')).to_have_value('')
        d.get_by_role('button',name='Publicar',exact=True).click()
        expect(d.get_by_role('button',name='Confirmar publicación')).to_be_hidden()
        d.get_by_label('Precio de venta (COP)').fill('16000')
        d.get_by_label('Existencias').fill('8')
        d.get_by_label('Costo interno por confirmar (COP)').fill('17300')
        d.get_by_role('button',name='Publicar',exact=True).click()
        expect(d.get_by_role('button',name='Confirmar publicación')).to_be_visible()
        expect(d.get_by_text('por debajo del costo interno',exact=False)).to_be_visible()
        assert page.evaluate("draftEvents.every(x=>!['upload','ap_catalog_draft_publish'].includes(x[0]))")
        d.get_by_role('button',name='Confirmar publicación').click()
        expect(d.get_by_text('Producto publicado.',exact=False)).to_be_visible()
        events=page.evaluate("draftEvents.filter(x=>['upload','download','ap_catalog_draft_publish'].includes(x[0]))")
        assert [x[0] for x in events]==['download','upload','ap_catalog_draft_publish'],events
        assert events[0][1]=='catalogo_borradores' and events[1][1]=='productos'
        assert events[0][2]==events[1][2] and events[1][3]==13
        assert events[1][4]=={'contentType':'image/jpeg','cacheControl':'3600','upsert':False}
        values=events[2][1]
        assert values['p_sale_price']==16000 and values['p_stock']==8 and values['p_cost']==17300
        assert values['p_images']==[events[0][2]]
        page.evaluate("showCustomer({full_name:'Cliente ficticio'})")
        expect(d).to_be_hidden()
        assert not errors,errors
        ctx.close()
    engine.close()
print('OK: acceso admin, búsqueda y paginación, sin foto, costo pendiente, confirmación y publicación (320/390/1024 px).')
