from pathlib import Path
from playwright.sync_api import expect
source=Path(__file__).with_name('admin-spacing-browser.py').read_text().split('measurement=r')[0]
exec(compile(source,__file__,'exec'))
stub=stub.replace("const inventory=[product('p1','Audífonos prueba','Tecnología'),product('p2','Gafas prueba','Gafas')];",
"""const inventory=[
 {...product('fixture-wireless','Audífonos de prueba','Tecnología'),description:'Estuche pequeño'},
 {...product('fixture-sun','Gafas de prueba','Gafas'),description:'Montura negra'},
 {...product('fixture-speaker','Parlante de prueba','Tecnología'),description:'Caja compacta'}];""")
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['AP_CHROME'],args=['--no-sandbox'])
 for width,light in [(320,False),(390,True),(1024,False)]:
  c=b.new_context(viewport={'width':width,'height':844},service_workers='block')
  c.route('https://*.supabase.co/**',lambda r:r.abort())
  c.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  page=c.new_page();page.goto(base)
  page.evaluate('showAdmin()')
  if light:page.evaluate('themeButton.click()')
  page.locator('#adminBottomNav [data-admin-view=products]').click()
  view=page.locator('#adminProductsView');query=view.get_by_role('searchbox',name='Buscar productos')
  expect(query).to_be_visible()
  cards=view.locator('#productList .product-card');expect(cards).to_have_count(3)
  qcount=page.evaluate("AP_CALLS.filter(x=>x.fn==='admin_obtener_productos').length")
  query.fill('AUDIFONOS pequeno')
  expect(cards).to_have_count(1);expect(cards.first).to_contain_text('Audífonos de prueba')
  expect(view.locator('#adminProductsMessage')).to_have_text('1 producto')
  expect(view.get_by_role('button',name='Limpiar filtros')).to_be_visible()
  view.locator('#adminCategoryTabs').get_by_role('button',name='Gafas',exact=True).click()
  expect(view.locator('#productList')).to_contain_text('No encontramos productos con esa búsqueda.')
  view.get_by_role('button',name='Limpiar filtros').click()
  expect(query).to_have_value('');expect(cards).to_have_count(3)
  expect(view.locator('#adminCategoryTabs').get_by_role('button',name='Todos',exact=True)).to_have_attribute('aria-pressed','true')
  query.fill('tecnologia');expect(cards).to_have_count(2)
  query.fill('fixture-speaker');expect(cards).to_have_count(1)
  assert page.evaluate("AP_CALLS.filter(x=>x.fn==='admin_obtener_productos').length")==qcount
  assert view.locator('.ap-admin-inventory-toolbar').evaluate('(e)=>e.scrollWidth<=e.clientWidth')
  cards.first.get_by_role('button',name='Editar').click()
  expect(page.locator('#productName')).to_have_value('Parlante de prueba')
  page.locator('#adminBottomNav [data-admin-view=products]').click()
  expect(query).to_have_value('fixture-speaker')
  expect(cards).to_have_count(1)
  page.evaluate("showCustomer({full_name:'Prueba'})")
  expect(query).not_to_be_visible()
  print('PASS',width,'search, category, zero/reset, normalization, product edit, no extra inventory calls or overflow')
  c.close()
 b.close()
