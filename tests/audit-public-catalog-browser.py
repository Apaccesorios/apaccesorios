from pathlib import Path
import os
os.chdir(Path(__file__).resolve().parents[1])
from playwright.sync_api import sync_playwright,expect
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import threading
class H(SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
server=ThreadingHTTPServer(('127.0.0.1',0),H);threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or 'chromium',args=['--no-sandbox','--disable-gpu'])
 for w in (320,390,1024):
  c=b.new_context(viewport={'width':w,'height':844},service_workers='block')
  pg=c.new_page();pg.set_default_timeout(3500)
  errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.route('https://*.supabase.co/**',lambda r:r.abort())
  pg.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body="""const demo={id:'11111111-1111-4111-8111-111111111111',name:'Gafas Prueba',description:'Protección',category:'Gafas',sale_price:14000};
 window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})},rpc:async (name,opts)=>({data:name.endsWith('_categories')?[{category:'Gafas'}]:opts?.p_query&&!demo.name.toLowerCase().includes(opts.p_query.toLowerCase())?[]:[demo]})})};"""))
  pg.goto('http://127.0.0.1:'+str(server.server_port))
  expect(pg.get_by_role('heading',name='Nuestro catálogo')).to_be_visible()
  expect(pg.locator('#loginForm')).to_be_hidden()
  for label in ('Catálogo','Mis pedidos','Solicitar crédito','Iniciar sesión'):
   control=pg.locator('.ap-public-bottom').get_by_role('button',name=label,exact=False)
   expect(control).to_be_visible()
   assert control.bounding_box()['height']>=44
  pg.locator('#apPublicLogin').click()
  expect(pg.locator('#loginForm')).to_be_visible()
  expect(pg.locator('#apPublicCatalog')).to_be_hidden()
  pg.locator('#apPublicCatalogOpen').click()
  expect(pg.locator('#apPublicResults')).to_contain_text('Gafas Prueba')
  assert not pg.evaluate("document.querySelector('#apPublicCatalog').scrollWidth>document.querySelector('#apPublicCatalog').clientWidth")
  pg.locator('#apPublicCategory').select_option('Gafas')
  pg.locator('#apPublicQuery').fill('inexistente')
  expect(pg.locator('#apPublicMessage')).to_contain_text('No encontramos')
  pg.locator('#apPublicQuery').fill('Gafas')
  pg.locator('#apPublicResults').get_by_role('button',name='Agregar').click()
  pg.locator('#apPublicCartCount').click()
  expect(pg.locator('#apPublicCart')).to_contain_text('Gafas Prueba')
  pg.locator('#apPublicCart').get_by_role('button',name='Agregar una unidad de Gafas Prueba').click()
  expect(pg.locator('#apGuestBeginCheckout')).to_be_visible()
  expect(pg.locator('#apGuestBeginCheckout')).to_be_disabled()
  expect(pg.locator('#apPublicCheckoutRefresh')).to_be_visible()
  pg.evaluate("window.guest=null;document.addEventListener('ap:guest-checkout',e=>window.guest=e.detail);window.apPublicCatalog.enableCheckout()")
  pg.locator('#apGuestBeginCheckout').click()
  assert pg.evaluate('window.guest.items[0].quantity')==2
  pg.reload();expect(pg.locator('#apPublicCatalog')).to_be_visible();pg.locator('#apPublicCartCount').click()
  expect(pg.locator('#apPublicCartRows')).to_contain_text('× 2')
  pg.locator('#apPublicCart [data-ap-public-close]').click()
  pg.locator('#apPublicCredit').click()
  expect(pg.locator('#registerForm')).to_be_hidden()
  expect(pg.locator('#apCreditIntro')).to_be_visible()
  pg.locator('#apCreditContinue').click()
  expect(pg.locator('#registerSection')).to_be_visible()
  expect(pg.locator('#apPublicCatalog')).to_be_hidden()
  assert not errors,errors
  print('OK public catalogue',w)
  c.close()
