"""Cold-load comparison and exact CSSOM cascade regression test; no production requests."""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
import os, statistics, re, base64
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
BASE=Path(os.getenv("AP_BASELINE_ROOT", ROOT.parent/'ap-performance-baseline'))
fixture=(ROOT/'tests/premium-storefront-browser.py').read_text()
stub=re.search(r'stub=r"""(.*?)"""',fixture,re.S).group(1)
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqbsAAAAASUVORK5CYII=')
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
def serve(folder):
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=folder))
    Thread(target=server.serve_forever,daemon=True).start()
    return f'http://127.0.0.1:{server.server_port}/'
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    records=[]
    for folder in (BASE,ROOT):
        url=serve(folder); times=[]; counts=[]; cascade=None
        for _ in range(3):
            c=b.new_context(viewport={'width':390,'height':844},service_workers='block',is_mobile=True,has_touch=True,reduced_motion='reduce')
            c.route('**/*', lambda r: r.fulfill(content_type='application/javascript',body=stub) if '/vendor/supabase-' in r.request.url else r.continue_() if r.request.url.startswith(url) else r.fulfill(content_type='image/png',body=png) if '/storage/' in r.request.url else r.abort())
            page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
            cdp=c.new_cdp_session(page)
            cdp.send('Network.enable')
            cdp.send('Network.emulateNetworkConditions',{'offline':False,'latency':100,'downloadThroughput':500000,'uploadThroughput':150000})
            page.add_init_script("""new MutationObserver(()=>{ if(document.querySelector('[data-ap-boot][hidden]')&&!window.bootHiddenAt)window.bootHiddenAt=performance.now(); }).observe(document,{subtree:true,attributes:true,attributeFilter:['hidden']});""")
            page.goto(url,wait_until='commit')
            page.wait_for_function('!!window.bootHiddenAt',timeout=30000)
            expect(page.locator('#apPremiumGuest .ap-premium-tile')).to_have_count(2,timeout=30000)
            page.wait_for_load_state('load')
            times.append(round(page.evaluate('window.bootHiddenAt')))
            counts.append(page.evaluate("performance.getEntriesByType('resource').filter(x=>x.initiatorType==='link'&&x.name.includes('.css?')).length"))
            rules=page.evaluate("Array.from(document.styleSheets).flatMap(s=>Array.from(s.cssRules,r=>r.cssText))")
            if cascade is None:cascade=rules
            else:assert cascade==rules
            assert not errors,errors
            c.close()
        records.append((times,counts,cascade))
        print(folder.name,'boot ms:',times,'median:',statistics.median(times),'CSS requests:',counts,flush=True)
    assert records[0][2]==records[1][2], 'CSS rules or order changed'
    assert max(records[1][1])==3 and min(records[0][1])==25, records[:2]
    print('PASS: identical CSSOM cascade, 25→3 stylesheet requests (88% reduction)',flush=True)
    b.close()
