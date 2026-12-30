"""Actual AP home rails with synthetic read-only public catalogue; no live calls."""
from pathlib import Path
import os
source=Path(__file__).with_name('premium-startup-performance-browser.py').read_text().split('with sync_playwright() as p:')[0]
exec(compile(source,__file__,'exec'))
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox'])
 for width in (390,1024):
  for theme in ('dark','light'):
   c=b.new_context(viewport={'width':width,'height':844},service_workers='block',reduced_motion='reduce')
   install(c,False)
   if theme=='light':c.add_init_script("localStorage.setItem('ap-tema','light')")
   page,_,_=entry(c,'apPremiumGuest')
   root=page.locator('#apPremiumGuest')
   rail=root.locator('.ap-premium-rail')
   assert page.evaluate("""() => [
    document.documentElement, document.body, ...document.querySelectorAll('.ap-premium-rail,.ap-premium-categories,dialog,.category-tabs')
   ].every(e=>getComputedStyle(e).scrollbarWidth==='none'&&getComputedStyle(e,'::-webkit-scrollbar').display==='none')""")
   assert rail.evaluate("e=>e.scrollWidth>e.clientWidth && getComputedStyle(e).overflowX==='auto'")
   rail.scroll_into_view_if_needed()
   rect=rail.bounding_box()
   tile=rail.locator('button').first
   tile.evaluate("e=>window.tileClicks=0;")
   page.evaluate("document.querySelector('#apPremiumGuest .ap-premium-rail').addEventListener('click',()=>window.tileClicks++)")
   page.mouse.move(rect['x']+rect['width']*.7,rect['y']+35)
   page.mouse.down()
   page.mouse.move(rect['x']+rect['width']*.25,rect['y']+35,steps=8)
   page.mouse.up()
   assert rail.evaluate('e=>e.scrollLeft>0'), 'drag should move the rail'
   assert page.evaluate('tileClicks===0'), 'drag must not activate a product'
   assert not page.locator('#apProductDetail').count() or not page.locator('#apProductDetail').is_visible()
   # Keyboard focus automatically reveals offscreen button, without native bars.
   rail.locator('button').last.focus()
   assert rail.evaluate('e=>e.scrollLeft>0')
   # Ordinary vertical scrolling still moves the document; no overflow: hidden applied.
   page.evaluate('window.scrollTo(0,0)');page.mouse.move(10,400);page.mouse.wheel(0,350)
   page.wait_for_function('window.scrollY>0')
   # A real click without a drag still opens (mocked) product detail.
   rail.locator('button').last.click();expect(page.locator('#apProductDetail')).to_be_visible()
   print('PASS',width,theme,'scrollbars hidden, drag/keyboard/vertical scroll and click preserved')
   c.close()
 b.close()
