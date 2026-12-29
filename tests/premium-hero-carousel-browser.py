"""Dynamic AP hero: real-category selection, available-only data, controls and timer guards.
All backend responses and storage images are intercepted with synthetic fixtures; no writes.
"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import os, base64

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass

srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=Path(__file__).resolve().parents[1]))
Thread(target=srv.serve_forever,daemon=True).start()
stub=r"""
const cats=['Perfumes','Relojes','Lentes','Audífonos','Billeteras'];
const img='https://edazffbsoslkwprogdiv.supabase.co/storage/v1/object/public/productos/';
const rows=cats.flatMap((category,c)=>Array.from({length:8},(_,i)=>({
 id:'12345678-1234-4123-8123-'+String(c*100+i).padStart(12,'0'),
 name:category+' de prueba '+i, category, description:'Ficha de prueba', sale_price:40000+i*1000,
 available:i!==7,image_url:img+'fixture-'+c+'-'+i+'.jpg'
})));
window.calls=[];window.fixture=rows;
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'12345678-1234-4123-8123-000000000999'}}}),onAuthStateChange:()=>({}),signOut:async()=>({})},
 from(name){let q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:{id:'12345678-1234-4123-8123-000000000998'}}),maybeSingle:async()=>({data:null}),then:(ok,bad)=>Promise.resolve({data:[]}).then(ok,bad)};return q;},
 rpc:async(n,a)=>{
  calls.push({n,a});
  if(n==='ap_public_catalogue_categories'){await new Promise(r=>setTimeout(r,150));return {data:cats.map(category=>({category}))};}
  if(n==='ap_public_catalogue')return {data:rows.filter(x=>a.p_ids?.includes(x.id))};
  if(n==='ap_public_catalogue_v2'){
   let result=rows.filter(x=>!a?.p_category||x.category===a.p_category).filter(x=>!a?.p_available_only||x.available);
   if(a?.p_sort?.endsWith('desc'))result.reverse();
   return {data:result.slice(a?.p_offset||0,(a?.p_offset||0)+(a?.p_limit||30))};
  }
  return {data:[]};
 }
})};
"""
png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqbsAAAAASUVORK5CYII=')

def open_context(b,width=390,reduced='reduce',fast=False,bad=False):
    context=b.new_context(viewport={'width':width,'height':844},service_workers='block',has_touch=width<500,reduced_motion=reduced)
    context.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
    context.route('https://*.supabase.co/**',lambda r:r.abort() if bad else (r.fulfill(content_type='image/png',body=png) if '/storage/' in r.request.url else r.abort()))
    if fast:
        # Accelerate only the carousel's 6.5-second timer, not the application.
        context.add_init_script("const originalSetTimeout=window.setTimeout;window.setTimeout=(fn,t,...args)=>originalSetTimeout(fn,t===6500?450:t,...args);")
    page=context.new_page();page.set_default_timeout(6500);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{srv.server_port}')
    return context,page,errors

with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in [320,390,430,1024]:
        c,page,errors=open_context(b,width)
        guest=page.locator('#apPremiumGuest');hero=guest.locator('.ap-premium-hero');dots=hero.locator('.ap-premium-hero-dot')
        expect(dots).to_have_count(4)
        expect(hero).to_have_attribute('data-category','Perfumes')
        expect(hero.locator('.ap-premium-hero-pause')).to_be_hidden()
        expect(hero.locator('.ap-premium-hero-kicker')).to_contain_text('01 / 04')
        for label,category in [('Perfumes','Perfumes'),('Relojes','Relojes'),('Gafas','Lentes'),('Tecnología','Audífonos')]:
            hero.get_by_role('button',name=f'Mostrar {label}',exact=False).click()
            expect(hero).to_have_attribute('data-category',category)
            expect(hero.locator('img')).to_have_attribute('alt',__import__('re').compile(category+' de prueba [0-6]'))
            expect(hero.locator('.ap-premium-hero-dot[aria-pressed=true]')).to_have_count(1)
        for theme in ['dark','light']:
            page.evaluate("(t)=>document.body.classList.toggle('light',t==='light')",theme)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,theme)
            assert hero.evaluate("""e=>{const h=e.getBoundingClientRect(),cta=e.querySelector('.ap-premium-explore').getBoundingClientRect(),controls=e.querySelector('.ap-premium-hero-controls').getBoundingClientRect();return cta.right<=h.right&&cta.bottom<=controls.top+2&&controls.bottom<=h.bottom+1}"""),(width,theme)
        hero.evaluate("""e=>{const v={bubbles:true,pointerId:25,pointerType:'touch',isPrimary:true,clientY:110};e.dispatchEvent(new PointerEvent('pointerdown',{...v,clientX:200}));e.dispatchEvent(new PointerEvent('pointerup',{...v,clientX:90}));}""")
        expect(hero).to_have_attribute('data-category','Perfumes')
        hero.get_by_role('button',name='Mostrar Gafas',exact=False).focus()
        page.keyboard.press('ArrowRight')
        # Arrows advance from the focused dot and move focus to the result.
        expect(hero).to_have_attribute('data-category','Audífonos')
        hero.get_by_role('button',name='Mostrar Gafas',exact=False).click()
        hero.get_by_role('button',name='Ver gafas').click()
        expect(guest).to_be_hidden();expect(page.locator('#apPublicCategory')).to_have_value('Lentes')
        page.locator('#apPremiumGuestHome').click();expect(guest).to_be_visible();expect(dots).to_have_count(4)
        page.evaluate("showCustomer({full_name:'Cliente de prueba'},'12345678-1234-4123-8123-000000000999')")
        customer=page.locator('#apPremiumCustomer');expect(customer).to_be_visible()
        expect(customer.locator('.ap-premium-hero-dot')).to_have_count(4)
        customer.get_by_role('button',name='Mostrar Tecnología',exact=False).click()
        expect(customer.locator('.ap-premium-hero')).to_have_attribute('data-category','Audífonos')
        customer.get_by_role('button',name='Ver productos').click()
        expect(customer).to_be_hidden();expect(page.locator('#customerCategory')).to_have_value('Audífonos')
        assert not errors,errors
        print('PASS',width,'real category CTA, reduced motion, swipe, arrow navigation, both roles and themes, no overlap',flush=True)
        c.close()
    # Active carousel uses already-loaded rows and pauses while a modal,
    # explicit pause, or invisible/offscreen state would interrupt the user.
    c,page,errors=open_context(b,reduced='no-preference',fast=True)
    hero=page.locator('#apPremiumGuest .ap-premium-hero')
    expect(hero.locator('.ap-premium-hero-dot')).to_have_count(4)
    initial=hero.get_attribute('data-category')
    calls=page.evaluate("calls.filter(x=>x.n==='ap_public_catalogue_v2').length")
    page.wait_for_function("c=>document.querySelector('#apPremiumGuest .ap-premium-hero').dataset.category!==c",arg=initial)
    assert page.evaluate("calls.filter(x=>x.n==='ap_public_catalogue_v2').length")==calls
    pause=hero.locator('.ap-premium-hero-pause');pause.click();expect(pause).to_have_attribute('aria-pressed','true')
    page.evaluate('document.activeElement.blur()');page.mouse.move(3,3)
    initial=hero.get_attribute('data-category');page.wait_for_timeout(1000);expect(hero).to_have_attribute('data-category',initial)
    pause.click();expect(pause).to_have_attribute('aria-pressed','false')
    page.evaluate('document.activeElement.blur()');page.mouse.move(3,3)
    page.wait_for_function("c=>document.querySelector('#apPremiumGuest .ap-premium-hero').dataset.category!==c",arg=initial)
    page.locator('#apPublicCartCount').click();expect(page.locator('#apPublicCart')).to_be_visible()
    initial=hero.get_attribute('data-category');page.wait_for_timeout(1000);expect(hero).to_have_attribute('data-category',initial)
    page.locator('#apPublicCart [data-ap-public-close]').click()
    page.evaluate('document.activeElement.blur();window.scrollTo(0,document.body.scrollHeight)')
    page.mouse.move(3,3);page.wait_for_timeout(180)
    initial=hero.get_attribute('data-category');page.wait_for_timeout(1000);expect(hero).to_have_attribute('data-category',initial)
    page.evaluate("window.scrollTo(0,0);Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))")
    initial=hero.get_attribute('data-category');page.wait_for_timeout(1000);expect(hero).to_have_attribute('data-category',initial)
    page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'))")
    assert not errors,errors
    print('PASS automatic rotation, zero additional catalogue requests per tick, explicit pause, modal, offscreen, document hidden',flush=True)
    c.close()
    # All product photos fail: logo and generic catalogue CTA remain valid.
    c,page,errors=open_context(b,bad=True)
    hero=page.locator('#apPremiumGuest .ap-premium-hero')
    expect(page.locator('#apPremiumGuest .ap-premium-tile')).to_have_count(6)
    expect(hero.locator('.ap-premium-explore')).to_contain_text('Explorar catálogo')
    expect(hero.locator('.ap-premium-hero-controls')).to_be_hidden()
    expect(hero.locator('img')).to_have_attribute('src','ap-icon-512.png?v=3')
    hero.get_by_role('button',name='Explorar catálogo').click()
    expect(page.locator('#apPremiumGuest')).to_be_hidden()
    assert not errors,errors
    print('PASS photo failure fallback and catalogue link',flush=True)
    c.close();b.close()
