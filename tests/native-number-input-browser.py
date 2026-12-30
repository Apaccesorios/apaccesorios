"""Numeric inputs remain native and valid; only browser spinner chrome is hidden.
No mutating RPC; synthetic inventory fixture only."""
from pathlib import Path
from playwright.sync_api import expect
source=Path(__file__).with_name('admin-spacing-browser.py').read_text().split('measurement=r')[0]
exec(compile(source,__file__,'exec'))
import os
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/tmp/ap-scroll-chrome/chrome'),args=['--no-sandbox'])
 for w in (390,1024):
  for shade in ('dark','light'):
   c=b.new_context(viewport={'width':w,'height':844},service_workers='block')
   c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
   c.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
   pg=c.new_page();pg.goto(base);pg.evaluate('showAdmin()')
   if shade=='light':pg.evaluate('themeButton.click()')
   pg.locator('#adminHomeView [data-admin-go=register]').click()
   price=pg.locator('#purchasePrice');stock=pg.locator('#productStock')
   expect(price).to_be_visible()
   for selector in ['#purchasePrice','#salePrice','#productStock','#apDraftCost','#apDraftPrice','#apDraftStock']:
    assert pg.locator(selector).evaluate("(e)=>e.type==='number'&&getComputedStyle(e).appearance==='textfield'")
   price.fill('12000.50');expect(price).to_have_value('12000.50')
   stock.fill('8');expect(stock).to_have_value('8')
   assert price.evaluate('(e)=>e.min==="0" && e.step==="0.01" && e.required&& e.checkValidity()')
   assert stock.evaluate('(e)=>e.min==="0" && e.step==="1" && e.required && e.checkValidity()')
   stock.press('ArrowUp');expect(stock).to_have_value('9')
   stock.fill('-1');assert stock.evaluate('(e)=>e.validity.rangeUnderflow')
   stock.fill('0.5');assert stock.evaluate('(e)=>e.validity.stepMismatch')
   # Verify the rule does not alter unrelated native controls even if dynamically inserted.
   assert pg.evaluate("""()=>{const i=document.createElement('input');i.type='date';const s=document.createElement('select');document.body.append(i,s);
    const result=[getComputedStyle(i).appearance,getComputedStyle(s).appearance];i.remove();s.remove();return result.every(x=>x!=='textfield');}""")
   print('PASS',w,shade,'number appearance, typing/arrow key and validation preserved; other controls unchanged')
   c.close()
 b.close()
