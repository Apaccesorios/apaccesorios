from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os,base64
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
root=Path(__file__).resolve().parents[1]
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)))
Thread(target=s.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{s.server_port}'
fake=r"""
window.demoReview='00000000-0000-4000-8000-000000000001';
window.demoCalls=[];window.demoPublishedPhotos=[];
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({})},
 from(){const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,maybeSingle:async()=>({data:null}),then:(f,g)=>Promise.resolve({data:[]}).then(f,g)};return q;},
 channel(){const c={on:()=>c,subscribe:()=>c};return c;},
 storage:{from:bucket=>({upload:async(path,blob)=>{demoCalls.push({bucket,path,type:blob.type});return {};},createSignedUrl:async(path,ttl)=>{demoCalls.push({path,ttl});return {data:{signedUrl:'/ap-icon-180.png'}};}})},
 rpc:async(fn,args)=>{
   demoCalls.push({fn,args});
   if(fn==='ap_review_photo_publish'){demoPublishedPhotos=args.p_paths;return {data:true};}
   if(fn==='cliente_publicar_resena')return {data:true};
   if(fn==='ap_review_photo_feed')return {data:demoPublishedPhotos.map((storage_path,i)=>({review_id:demoReview,storage_path,position:i+1}))};
   return {data:[]};
 }
})};
"""
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX7cAAAAASUVORK5CYII=')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ['AP_CHROME'],args=['--no-sandbox'])
    ctx=browser.new_context(viewport={'width':320,'height':800},service_workers='block')
    ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url+'/') else r.abort())
    ctx.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=fake))
    page=ctx.new_page()
    page.goto(url)
    page.evaluate("abrirConfirmacionPublicarAPeople(demoReview,false)")
    dialog=page.get_by_role('dialog',name='Publicar opinión en APeople')
    upload=dialog.locator('input[type=file]')
    png=base64.b64decode(page.evaluate("document.createElement('canvas').toDataURL().split(',')[1]"))
    upload.set_input_files({'name':'producto.png','mimeType':'image/png','buffer':png})
    confirm=dialog.locator('input[type=checkbox]')
    expect(confirm).not_to_be_checked()
    dialog.get_by_role('button',name='Publicar opinión').click()
    expect(dialog.get_by_text('Confirma que quieres',exact=False)).to_be_visible()
    assert page.evaluate("!demoCalls.some(c=>c.bucket||c.fn==='ap_review_photo_publish')")
    confirm.check()
    dialog.get_by_role('button',name='Publicar opinión').click()
    expect(dialog).to_be_hidden(timeout=10000)
    assert page.evaluate("demoPublishedPhotos.length===1 && demoCalls.some(c=>c.bucket==='apeople_fotos'&&c.type==='image/jpeg')")
    # The same public feed loader is called regardless of the account's view.
    page.evaluate("""async()=>{
      const f=document.createElement('div');const card=document.createElement('article');
      card.className='apeople-feed-review';card.dataset.reviewId=demoReview;f.append(card);document.body.append(f);
      await apReviewPhotos.attachFeed(supabaseClient,f,[{id:demoReview}],()=>true,
        x=>abrirVisorFotosAPeople(x,0,{title:'Fotos del comprador'}));
    }""")
    page.get_by_role('button',name='Ver foto del comprador').click()
    expect(page.locator('#apeoplePhotoViewer img')).to_be_visible()
    assert page.evaluate("demoCalls.some(c=>c.ttl===60)")
    ctx.close();browser.close()
print('PASS 320px: files stay local until explicit opt-in; valid publish uses new private namespace; shared viewer uses 60s signed access.')
