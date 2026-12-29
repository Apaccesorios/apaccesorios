from pathlib import Path
import hashlib
source=Path(__file__).with_name('premium-startup-performance-browser.py').read_text().split('with sync_playwright() as p:')[0]
exec(compile(source,__file__,'exec'))
stub=stub.replace("if(n==='ap_public_catalogue')return {data:rows.filter(x=>a.p_ids?.includes(x.id))};","""if(n==='ap_public_catalogue'){
 if(window.fixtureHold) await new Promise(resolve=>window.releaseCart=resolve);
 if(window.fixtureCartError)return {error:{code:'fixture-offline'}};
 return {data:rows.filter(x=>a.p_ids?.includes(x.id))};
 }""")
home_data='12345678-1234-4123-8123-000000000000'
customer='12345678-1234-4123-8123-000000000999'
key='ap-cart-v1:'+hashlib.sha256(('ap-cart-v1:'+customer).encode()).hexdigest()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/tmp/ap-audit-chromium'),args=['--no-sandbox'])
 for registered in (False,True):
  for saved in (False,True):
   c=b.new_context(viewport={'width':390,'height':844},service_workers='block',reduced_motion='reduce')
   install(c,False,registered)
   if saved:
    storage=key if registered else 'ap-public-cart-v1'
    c.add_init_script("""window.fixtureHold=true; localStorage.setItem(%s, JSON.stringify([[%s,2]]));"""%(repr(storage),repr(home_data)))
   pg=c.new_page();pg.goto(f'http://127.0.0.1:{srv.server_port}')
   home='apPremiumCustomer' if registered else 'apPremiumGuest'
   pg.wait_for_function("root=>!!measure[root]?.confirmed",arg=home,timeout=15000)
   full="calls.filter(x=>x.n==='ap_public_catalogue_v2'&&!x.a?.p_available_only).length"
   assert pg.evaluate(full)==0
   # No catalogue prefetch on the direct HTTP path either, even before vendor setup.
   assert pg.evaluate("!window.apFirstCataloguePage")
   saved_calls="calls.filter(x=>x.n==='ap_public_catalogue').length"
   assert pg.evaluate(saved_calls)==int(saved)
   cart=pg.locator('#customerCartFab' if registered else '#apPublicCartCount')
   cart.click()
   if saved:
    count=pg.locator('#cartFloatingCount' if registered else '#apPublicCartBadge')
    submit=pg.locator('#confirmOrderBtn' if registered else '#apGuestBeginCheckout')
    expect(submit).to_be_disabled()
    if registered:expect(count).to_have_text('2')
    pg.evaluate('fixtureHold=false;releaseCart()')
    list_=pg.locator('#cartItems' if registered else '#apPublicCartRows')
    expect(list_).to_contain_text('Perfumes de prueba 0')
    assert pg.evaluate(saved_calls)==1
   pg.locator('#closeCustomerCart' if registered else '#apPublicCart [data-ap-public-close]').click()
   # Enter through the actual dock then select a category; no hidden catalogue preload.
   tab=pg.locator('[data-customer-view=catalog]' if registered else '#apPublicCatalogTab')
   tab.click()
   pg.wait_for_function(full+'>0')
   expect(pg.locator('#customerCatalog' if registered else '#apPublicResults')).to_be_visible()
   pg.wait_for_function("calls.some(x=>x.n==='ap_public_catalogue_v2'&&!x.a.p_available_only)")
   # category chips were independently available on Inicio.
   assert pg.evaluate("calls.some(x=>x.n==='ap_public_catalogue_categories')")
   print('PASS',registered,saved,'no hidden catalogue, scoped cart lookup only if saved, catalog enters through dock')
   c.close()
 b.close()
