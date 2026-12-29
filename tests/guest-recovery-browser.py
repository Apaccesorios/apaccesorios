from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import os
base=Path(__file__).with_name('guest-checkout-browser.py')
exec(base.read_text().split('with sync_playwright() as pw:')[0].replace('Path(__file__).resolve()', 'base.resolve()'))
stub=stub.replace('let guestSession=null',"let guestSession=JSON.parse(sessionStorage.getItem('guest-test-session')||'null')")
stub=stub.replace('return {data:{session:guestSession}};', "sessionStorage.setItem('guest-test-session',JSON.stringify(guestSession));return {data:{session:guestSession}};")
stub=stub.replace("        return {data:result()};\n      }","""        if(GC.deadBeforeWrite)return {error:{message:'No connection before write'}};
        if(GC.drop)await new Promise(r=>setTimeout(r,150));
        const key='test:order:'+args.p_request_id;
        let value=JSON.parse(localStorage.getItem(key)||'null');
        if(!value){value=result();localStorage.setItem(key,JSON.stringify(value));}
        if(GC.drop)return {error:{message:'Response lost after server committed'}};
        return {data:value};
      }""",1)
stub=stub.replace("if(name==='ap_guest_order_for_attempt')return {data:null};","""if(name==='ap_guest_order_for_attempt'){
  if(GC.lookupFail)return {error:{message:'Offline'}};
  return {data:JSON.parse(localStorage.getItem('test:order:'+args.p_request_id)||'null')};
}""")
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for width,payment,action,next_step in [(320,'Pago contra entrega','Confirmar pedido','Pedido registrado'),(390,'Transferencia o consignación','Reservar para transferir','Transferencia del pedido'),(1024,'Pago contra entrega','Confirmar pedido','Pedido registrado')]:
  c=b.new_context(viewport={'width':width,'height':844},service_workers='block',reduced_motion='reduce' if width==320 else 'no-preference')
  c.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
  c.route('**/ap-public-catalog.js*',lambda r:r.fulfill(content_type='application/javascript',body=''))
  fake_mode(c)
  p=c.new_page();p.goto(url);p.evaluate('guestOpen()')
  d=p.get_by_role('dialog',name='Comprar sin cuenta')
  fill(d,'Cartago, Valle del Cauca' if width!=390 else 'Pereira')
  d.get_by_label(payment,exact=True).check()
  p.evaluate('GC.drop=true')
  d.get_by_role('button',name=action,exact=True).evaluate('(b)=>{b.click(); b.click();}')
  expect(d.get_by_text('No pudimos confirmar el pedido.',exact=False)).to_be_visible()
  expect(d.locator('.ap-order-motion-mark:visible')).to_have_count(0)
  assert p.evaluate("GC.calls.filter(c=>c[0]==='ap_guest_order_create').length")==1
  marker=p.evaluate("JSON.parse(sessionStorage.getItem('ap-guest-pending-request-v1'))")
  assert set(marker)=={'id','cart'} and 'Invitada Prueba' not in str(marker)
  assert p.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('test:order:')).length")==1
  if width==390:
   p.reload()
   p.evaluate("GC.lookupFail=true;guestOpen()")
   expect(d.get_by_text('Aún no pudimos comprobar el intento anterior.',exact=False)).to_be_visible()
   assert d.get_by_role('button',name=action,exact=True).is_hidden()
   p.evaluate('GC.lookupFail=false')
   d.get_by_role('button',name='Volver a comprobar').click()
  elif width==1024:
   d.get_by_role('button',name='Cerrar compra sin cuenta').click()
   p.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
   p.evaluate("apPublicCatalog.getCart=()=>[{product_id:'00000000-0000-4000-8000-000000000077',quantity:1,name:'Nuevo',sale_price:44000}];guestOpen()")
  else:
   d.get_by_role('button',name='Cerrar compra sin cuenta').click()
   p.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
   expect(d).to_be_hidden()
   p.evaluate('guestOpen()')
  expect(d.get_by_role('heading',name=next_step)).to_be_visible()
  mark=d.locator('.ap-order-motion-mark')
  if width==390:
   expect(mark).to_be_hidden()
  else:
   expect(mark).to_be_visible()
   expect(d.locator('[data-gc-receipt]')).to_contain_text('Pedido #00000000')
   assert mark.evaluate('e=>getComputedStyle(e).animationName')==('none' if width==320 else 'ap-order-receipt-arrive')

  expect(d.get_by_text('Encontramos',exact=False)).to_be_visible()
  assert p.evaluate("sessionStorage.getItem('ap-guest-pending-request-v1')") is None
  assert p.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('test:order:')).length")==1
  assert p.evaluate("GC.clear")==(0 if width==1024 else 1)
  if width==390:
   assert not p.evaluate("GC.calls.some(c=>c[0]==='ap_guest_order_create'||c[0]==='auth')")
  print(f'PASS {width}: {payment}, lost response, recovery, no duplicate, correct cart handling')
  c.close()

 c=b.new_context(viewport={'width':390,'height':844},service_workers='block')
 c.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
 c.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
 c.route('**/ap-public-catalog.js*',lambda r:r.fulfill(content_type='application/javascript',body=''))
 fake_mode(c);p=c.new_page();p.goto(url);p.evaluate('guestOpen()')
 d=p.get_by_role('dialog',name='Comprar sin cuenta')
 fill(d,'Cartago, Valle del Cauca');d.get_by_label('Pago contra entrega',exact=True).check()
 p.evaluate('GC.deadBeforeWrite=true');d.get_by_role('button',name='Confirmar pedido').click()
 expect(d.get_by_text('No pudimos confirmar el pedido.',exact=False)).to_be_visible()
 marker=p.evaluate("JSON.parse(sessionStorage.getItem('ap-guest-pending-request-v1')).id")
 p.reload();p.evaluate('guestOpen()')
 expect(d.get_by_text('Aún no encontramos un pedido registrado.',exact=False)).to_be_visible()
 fill(d,'Cartago, Valle del Cauca');d.get_by_label('Pago contra entrega',exact=True).check()
 d.get_by_role('button',name='Confirmar pedido').click()
 expect(d.get_by_role('heading',name='Pedido registrado')).to_be_visible()
 assert p.evaluate("GC.calls.find(c=>c[0]==='ap_guest_order_create')[1].p_request_id")==marker
 assert p.evaluate("Object.keys(localStorage).filter(k=>k.startsWith('test:order:')).length")==1
 print('PASS disconnect before commit: resume with same attempt key after reload')
