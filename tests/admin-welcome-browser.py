from pathlib import Path
from playwright.sync_api import expect
source=Path(__file__).with_name('admin-spacing-browser.py').read_text().split('measurement=r')[0]
exec(compile(source,__file__,'exec'))
stub=stub.replace("const items=table==='catalogo_clientes'", "const items=table==='profiles'?[{id:'test',role:'admin',full_name:'Carlos Andrés Pérez Cortez'}]:table==='catalogo_clientes'")
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for w,theme in [(320,'dark'),(390,'light'),(1024,'dark')]:
  context=browser.new_context(viewport={'width':w,'height':820},service_workers='block')
  context.route('**/*', lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
  context.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
  page=context.new_page();page.goto(base)
  page.evaluate("(theme)=>document.body.classList.toggle('light',theme==='light')",theme)
  heading=page.locator('#adminHomeView h1')
  expect(heading).to_be_hidden()
  page.evaluate("dirigirSegunRol({id:'test'})")
  expect(heading).to_have_text('¡Hola, Andrés!')
  expect(page.locator('#apAdminWelcome')).to_have_text('Bienvenido a tu empresa. Revisemos cómo va tu negocio.')
  expect(page.get_by_role('heading',name='Resumen del negocio')).to_be_visible()
  expect(page.get_by_role('heading',name='Accesos rápidos')).to_be_visible()
  assert heading.evaluate('e=>e.scrollWidth<=e.clientWidth')
  page.evaluate("showAdmin({full_name:'Laura Prueba'})")
  expect(heading).to_have_text('¡Hola, Laura!')
  expect(page.locator('#apAdminWelcome')).to_have_text('Qué bueno tenerte de vuelta en AP Accesorios.')
  page.evaluate("showAdmin()")
  expect(heading).to_have_text('¡Hola!')
  print('OK session-based greeting, standard admin and safe fallback',w,theme)
  context.close()
 browser.close()
