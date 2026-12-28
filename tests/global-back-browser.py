from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from playwright.sync_api import sync_playwright,expect
import os
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_):pass
root=Path(__file__).resolve().parents[1]
srv=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=srv.serve_forever,daemon=True).start()
stub="""
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
window.fx=Array.from({length:24},(_,i)=>({id:id(100+i),name:'Producto '+i,description:'Prueba',category:'Tecnología',sale_price:10000, purchase_price:4000,stock:5,available:true,active:true}));
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:id(1)}}}),onAuthStateChange:()=>({})},
 from(table){const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,single:async()=>({data:{id:id(1)}}),maybeSingle:async()=>({data:null}),then:(ok,bad)=>Promise.resolve({data:table==='catalogo_clientes'?fx:[]}).then(ok,bad)};return q;},
 rpc:async(n)=>({data:['admin_obtener_productos','ap_public_catalogue_v2','ap_customer_catalogue_v2'].includes(n)?fx:[]})
})};"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
    for w,h in [(320,568),(390,844),(1024,768)]:
        c=b.new_context(viewport={'width':w,'height':h},service_workers='block')
        c.route('https://*.supabase.co/**',lambda r:r.abort())
        c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=stub))
        pg=c.new_page();pg.set_default_timeout(6500);errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
        pg.goto(f'http://127.0.0.1:{srv.server_port}')
        back=pg.locator('#apAppBack');expect(back).to_be_hidden()
        pg.locator('#apPublicQuery').fill('Producto')
        pg.locator('#apPublicCredit').click()
        expect(pg.locator('#apCreditIntro')).to_be_visible()
        expect(back).to_be_visible()
        pg.locator('#apCreditContinue').click()
        expect(pg.locator('#registerForm')).to_be_visible()
        back.click()
        expect(pg.locator('#apCreditIntro')).to_be_visible()
        back.click()
        expect(pg.locator('#apPublicCatalog')).to_be_visible()
        expect(pg.locator('#apPublicQuery')).to_have_value('Producto')
        expect(back).to_be_hidden()
        pg.locator('#apPublicCartCount').click()
        expect(pg.locator('#apPublicCart')).to_be_visible()
        pg.locator('#apPublicCart [data-ap-local-back]').click()
        expect(pg.locator('#apPublicCart')).to_be_hidden()
        pg.evaluate("showCustomer({full_name:'Cliente prueba'},id(1))")
        cat=pg.locator('#customerCatalog')
        expect(cat.locator('.customer-product').first).to_be_visible()
        product=cat.locator('[data-ap-back-product]').nth(12)
        target_id=product.get_attribute('data-ap-back-product')
        product.get_by_role('button',name='Ver opiniones en APeople',exact=False).click()
        expect(pg.locator('#customerAPeopleView')).to_be_visible()
        expect(back).to_be_visible()
        back.click()
        expect(pg.locator('#customerCatalogView')).to_be_visible()
        pg.wait_for_function("""id => {
          const el=document.querySelector('#customerCatalog [data-ap-back-product="'+id+'"]');
          if(!el)return false; const r=el.getBoundingClientRect();return scrollY>0&&r.bottom>0&&r.top<innerHeight;
        }""",arg=target_id)
        pg.locator('.customer-bottom-nav [data-customer-view=account]').click()
        opener=pg.locator('#apSuggestionCustomerOpen')
        opener.click()
        box=pg.locator('#apSuggestionCustomer')
        box.locator('[data-ap-local-back]').click()
        expect(box).to_be_hidden()
        expect(opener).not_to_be_focused()
        opener.focus();opener.press('Enter')
        expect(box).to_be_visible()
        pg.keyboard.press('Escape')
        expect(box).to_be_hidden()
        expect(opener).to_be_focused()
        pg.evaluate('showAdmin()')
        pg.locator('#adminBottomNav [data-admin-view=products]').click()
        cards=pg.locator('#productList [data-ap-back-product]')
        expect(cards.first).to_be_visible()
        before=pg.locator('#adminProductsView').get_by_role('searchbox',name='Buscar productos')
        before.fill('00000000-0000-4000-8000-000000000112')
        expect(cards).to_have_count(1)
        cards.first.get_by_role('button',name='Editar').click()
        expect(pg.locator('#productName')).to_have_value('Producto 12')
        back.click()
        expect(before).to_have_value('00000000-0000-4000-8000-000000000112')
        expect(cards).to_have_count(1)
        pg.locator('#adminBottomNav [data-admin-view=more]').click()
        pg.locator('#apAdminPosventa').click()
        d=pg.locator('dialog.ap-post-dialog')
        expect(d.locator('#apPostTitle')).to_be_visible()
        assert d.locator('#apPostTitle').evaluate("(e)=>getComputedStyle(e).outlineStyle==='none'")
        d.locator('[data-ap-local-back]').click()
        expect(d).to_be_hidden()
        assert pg.locator('.topbar').evaluate('(e)=>e.scrollWidth<=e.clientWidth')
        pg.evaluate("showLogin('',true)")
        expect(back).to_be_hidden()
        assert not errors,errors
        print('PASS',w,'guest/back/cart, product anchor, Buzón touch/keyboard, admin edit back and title',flush=True)
        c.close()
    b.close()
