from pathlib import Path
from playwright.sync_api import sync_playwright
import os

# GTK/Chromium cannot reproduce the iOS status-bar compositor; force the
# standalone CSS branch to test its box geometry and scrolling behavior.
root = Path(__file__).resolve().parents[1]
css = (root / 'styles.css').read_text()
css += (root / 'ap-notices.css').read_text()
css = css.replace('@media (display-mode: standalone)', '@media all').replace('@supports (-webkit-touch-callout: none)', '@supports (display: block)')
with sync_playwright() as p:
    if os.getenv('CHROMIUM_PATH'):
        browser = p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
    else:
        browser = p.webkit.launch()
    for width in (320, 390, 932):
        page = browser.new_page(viewport={'width': width,'height': 750})
        page.set_content('''<meta name="viewport" content="width=device-width, initial-scale=1"><div class="app">
        <header class="topbar"><div class="brand"><div class="logo">AP</div><div><strong>AP ACCESORIOS</strong><small>Tu tienda de confianza</small></div></div>
        <div class="ap-header-actions"><button class="icon-btn ap-notice-bell">○</button><button class="icon-btn">◐</button></div><nav class="ap-brand-subline"><a href="#">Instagram</a><a href="#">Facebook</a><a href="#">WhatsApp</a></nav></header>
        <main style="height:1800px">Contenido</main></div>''')
        page.add_style_tag(content=css)
        h = page.locator('.topbar'); m=page.locator('main')
        bounds = h.bounding_box()
        assert bounds['x']==0 and bounds['y']==0 and bounds['width']==width
        assert m.bounding_box()['y'] == bounds['height'] == 94
        assert page.locator('.ap-brand-subline').bounding_box()['y'] >= page.locator('.ap-header-actions').bounding_box()['y'] + page.locator('.ap-header-actions').bounding_box()['height']
        assert page.locator('.ap-brand-subline').bounding_box()['y'] + page.locator('.ap-brand-subline').bounding_box()['height'] <= bounds['height']
        assert h.evaluate("e=>getComputedStyle(e).backgroundColor") == 'rgb(9, 9, 9)'
        page.evaluate("scrollTo(0, 380); document.body.classList.add('light')")
        assert h.bounding_box() == bounds
        assert h.evaluate("e=>getComputedStyle(e).backgroundColor") == 'rgb(244, 244, 242)'
        assert page.locator('.ap-header-actions').bounding_box()['x']+91 <= width
        assert page.evaluate("window.scrollY") > 0
        page.close()
    browser.close()
print('OK: opaque full-width header, reserved space and scrolling in both themes')
