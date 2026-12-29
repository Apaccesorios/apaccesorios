"""Test the actual Champagne share JPEG with synthetic product rows; no production writes."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright,expect
from PIL import Image
import base64,io,os
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_):pass
root=Path(__file__).resolve().parents[1]
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/'
pid='11111111-1111-4111-8111-111111111111'
cover='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/share-card-fixture.jpg'
photo=(root/'catalog-previews/draft-da2310a4-5631-5267-a24f-c25f1cf7e73b-01.jpg-v1.webp').read_bytes()
stub=r"""
const p={id:'11111111-1111-4111-8111-111111111111',name:'9 A.M. · Presentación rosada',sale_price:110000,active:true,available:true,category:'Perfumes',description:'Perfil de referencia de Afnan: 9 AM Pour Femme combina mandarina, bergamota y toronja con grosella negra y frambuesa, y cierra con ámbar.',image_url:'https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/share-card-fixture.jpg',purchase_price:12345,stock:54321};
window.supabase={createClient:()=>({
auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({}),getUser:async()=>({data:{user:null}})},
rpc:async(n,a)=>{if(n==='ap_public_catalogue_categories')return {data:[{category:'Perfumes'}]};if(n==='ap_public_catalogue_v2')return {data:[p]};if(n==='ap_public_catalogue')return {data:[{...p,...window.fixtureOverride}]};if(n==='ap_public_catalogue_gallery')return {data:[p.image_url]};return {data:[]};}
})};
"""
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox'])
 for fail_font in (False,True):
  c=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,service_workers='block')
  c.add_init_script("""
    window.drawnText=[];window.fontFetch=0;const orig=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,max){if(this.canvas.width===960)window.drawnText.push({text,font:this.font,x,y,w:this.measureText(text).width,max:max??null});return orig.apply(this,arguments);};
  """)
  c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
  c.route('https://*.supabase.co/**',lambda r:r.fulfill(content_type='image/webp',headers={'access-control-allow-origin':'*'},body=photo) if r.request.url==cover else r.abort())
  c.route('https://challenges.cloudflare.com/**',lambda r:r.abort())
  if fail_font:c.route('**/fonts/inter-*.woff*',lambda r:r.abort())
  pg=c.new_page();fontreq=[];pg.on('request',lambda req:fontreq.append(req.url) if '/fonts/inter-' in req.url else None)
  pg.goto(base);pg.locator('#apPublicCatalogTab').click()
  btn=pg.get_by_role('button',name='Compartir producto: 9 A.M. · Presentación rosada');expect(btn).to_be_visible()
  assert not fontreq,'Font must not load on startup'
  def card(override=None):
   pg.evaluate('arg=>{window.fixtureOverride=arg||{};window.drawnText=[]}',override)
   btn.click()
   sheet=pg.locator('#apProductShareSheet');expect(sheet.locator('[data-card-image]')).to_be_visible(timeout=10000)
   status=sheet.locator('[data-card-status]').inner_text()
   pg.wait_for_function("document.querySelector('[data-card-image]').naturalWidth===960")
   encoded=pg.evaluate("""async()=>{const blob=await (await fetch(document.querySelector('[data-card-image]').src)).blob();return new Promise(res=>{const f=new FileReader;f.onload=()=>res(f.result.split(',')[1]);f.readAsDataURL(blob);});}""")
   im=Image.open(io.BytesIO(base64.b64decode(encoded))).convert('RGB')
   rows=pg.evaluate('drawnText')
   assert im.width==960 and im.height<=4096
   pix=im.getpixel((4,4));assert min(pix)>200,'Ivory background missing'
   assert all(0<=r['y']<im.height for r in rows),rows
   assert all(r['w']<=r['max']+1 for r in rows if r['max'] is not None),rows
   assert not any('12345' in r['text'] or '54321' in r['text'] for r in rows)
   sheet.get_by_role('button',name='Cerrar compartir producto').click()
   return im,rows,status
  im,rows,status=card()
  assert status=='Ficha lista para compartir.'
  assert any(r['text']=='9 AM Pour Femme' for r in rows),rows
  assert any('110.000' in r['text'] for r in rows)
  assert any('apaccesorios.github.io/apaccesorios'==r['text'] for r in rows)
  assert fontreq,'Lazy Inter loading expected'
  if not fail_font:
   assert any('AP Share Inter' in r['font'] for r in rows),rows
   if os.getenv('AP_SHARE_PREVIEW'):im.save(os.environ['AP_SHARE_PREVIEW'],quality=95)
  else:assert not any('AP Share Inter' in r['font'] for r in rows)
  _,rows,status=card({'image_url':None,'name':'Reloj de caballero - pulsera metálica y mecanismo de cuarzo','sale_price':9876543.25,'description':'Una descripción completa con información importante. '*160})
  assert status=='Ficha lista, pero no fue posible cargar la foto.'
  assert any('Foto no disponible' in r['text'] for r in rows)
  assert any('9.876.543,25' in r['text'] for r in rows)
  assert any('Reloj de caballero' in r['text'] for r in rows)
  print('PASS Champagne: actual JPEG, lazy font'+(' fallback' if fail_font else ' Inter'),', long text, missing photo, exact price and no private fields',flush=True)
  c.close()
 b.close()
