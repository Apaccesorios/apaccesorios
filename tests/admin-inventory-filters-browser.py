from pathlib import Path
from playwright.sync_api import expect
source=Path(__file__).with_name('admin-spacing-browser.py').read_text().split('measurement=r')[0]
exec(compile(source,__file__,'exec'))
stub=stub.replace("const inventory=[product('p1','Audífonos prueba','Tecnología'),product('p2','Gafas prueba','Gafas')];", """const inventory=[
 {...product('p1','Beta','Tecnología'),description:'Negro',created_at:'2026-12-19',sale_price:40000,stock:0},
 {...product('p2','Álfa','Tecnología'),description:'Negro',created_at:'2026-12-18',sale_price:20000,stock:8},
 {...product('p3','Gamma','Gafas'),description:'Dorado',created_at:'2026-12-17',sale_price:30000,stock:2}];""")
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['AP_CHROME'],args=['--no-sandbox'])
 for width in (320,390,1024):
  for theme in ('dark','light'):
   c=b.new_context(viewport={'width':width,'height':844},service_workers='block')
   c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
   c.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
   page=c.new_page();page.goto(base);page.evaluate('showAdmin()')
   if theme=='light':page.evaluate('themeButton.click()')
   page.locator('#adminBottomNav [data-admin-view=products]').click()
   v=page.locator('#adminProductsView')
   sort=v.locator('#adminInventorySort')
   q=v.get_by_role('searchbox',name='Buscar productos')
   rows=v.locator('#productList .product-card')
   def in_order(*expected):
     expect(rows).to_have_count(len(expected))
     for i,name in enumerate(expected):expect(rows.nth(i)).to_contain_text(name)
   in_order('Beta','Álfa','Gamma')
   initial_calls=page.evaluate("AP_CALLS.filter(x=>x.fn==='admin_obtener_productos').length")
   for order,names in [('recent',('Beta','Álfa','Gamma')),('name-asc',('Álfa','Beta','Gamma')),
     ('name-desc',('Gamma','Beta','Álfa')),('price-asc',('Álfa','Gamma','Beta')),
     ('price-desc',('Beta','Gamma','Álfa')),('stock-asc',('Beta','Gamma','Álfa')),('stock-desc',('Álfa','Gamma','Beta'))]:
    sort.select_option(order);in_order(*names)
   expect(v.locator('#adminInventoryStock')).to_have_count(0)
   assert abs(sort.bounding_box()['y']-q.bounding_box()['y'])<1
   assert q.bounding_box()['x']+q.bounding_box()['width']<sort.bounding_box()['x']
   assert v.locator('.ap-admin-inventory-toolbar').evaluate('e=>e.scrollWidth<=e.clientWidth')
   v.get_by_role('button',name='Gafas',exact=True).click()
   in_order('Gamma')
   v.get_by_role('button',name='Tecnología',exact=True).click()
   q.fill('Beta');in_order('Beta')
   v.get_by_role('button',name='Limpiar filtros').click()
   expect(sort).to_have_value('recent');expect(q).to_have_value('')
   in_order('Beta','Álfa','Gamma')
   for el in (q,sort):
    assert el.evaluate('(e)=>getComputedStyle(e).colorScheme')==theme
    assert el.bounding_box()['height']>=44
   assert v.evaluate('(e)=>e.scrollWidth<=e.clientWidth')
   assert page.evaluate("AP_CALLS.filter(x=>x.fn==='admin_obtener_productos').length") == initial_calls
   print('PASS',width,theme,'sorting, compact row, combined filters, reset, theme, no extra RPC')
   c.close()
 b.close()
