from pathlib import Path
source=Path(__file__).with_name('guest-checkout-browser.py').read_text().split('with sync_playwright() as pw:')[0]
exec(compile(source,__file__,'exec'))
stub=stub.replace("if(name==='ap_guest_orders')", """if(name==='ap_guest_support_case'||name==='ap_guest_support_report'||name.startsWith('ap_admin_guest_support_')){
        window.calls.push({name,args,isGuest});
        if(name==='ap_guest_support_report'){
          if(!isGuest||args.p_sale_id!==result().sale_id)throw Error('wrong guest');
          window.caseData={id:id(997),sale_id:args.p_sale_id,issue:args.p_issue,note:args.p_note,status:'open'};
        }else if(name==='ap_admin_guest_support_resolve'){
          if(isGuest||args.p_case_id!==id(997))throw Error('wrong admin');
          Object.assign(window.caseData,{status:'resolved',reply:args.p_reply});
        }else if(name==='ap_admin_guest_support_list'){
          if(isGuest)throw Error('wrong admin');
          return {data:window.caseData&&(!args.p_open_only||window.caseData.status==='open')?[window.caseData]:[]};
        }
        return {data:window.caseData||null};
      }
      if(name==='ap_guest_orders')""")
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for w,theme in [(320,"dark"),(390,"dark"),(390,"light"),(1024,"light")]:
  c=b.new_context(viewport={'width':w,'height':800},service_workers='block')
  c.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
  c.route('**/ap-public-catalog.js*',lambda r:r.fulfill(content_type='application/javascript',body=''))
  c.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
  fake_mode(c);page=c.new_page();page.set_default_timeout(5000)
  page.add_init_script('window.calls=[]');page.goto(url);page.evaluate('guestOpen()')
  d=page.locator('#apGuestCheckout');fill(d,'Cartago')
  d.get_by_label('Pago contra entrega',exact=True).check();d.get_by_role('button',name='Confirmar pedido').click()
  expect(d.get_by_role('heading',name='Pedido registrado')).to_be_visible()
  assert page.evaluate('calls.length')==0
  d.get_by_text('Necesito ayuda con este pedido',exact=True).click()
  d.get_by_label('Motivo',exact=True).select_option('payment')
  d.get_by_label('Cuéntanos qué pasó').fill('<b>Nota de prueba</b> sin datos privados.')
  d.get_by_role('button',name='Enviar solicitud').click()
  expect(d.get_by_role('status').filter(has_text='Solicitud abierta. Consulta')).to_be_visible()
  expect(d.get_by_text('Mensaje: <b>Nota de prueba</b>',exact=False)).to_be_visible()
  expect(d.locator('b',has_text='Nota de prueba')).to_have_count(0)
  assert page.evaluate('calls.every(c=>c.isGuest)&&calls.length===2')
  d.get_by_role('button',name='Cerrar compra sin cuenta').click()
  page.evaluate("""() => {
    document.querySelector('#loginSection').hidden=true;
    document.querySelector('#adminSection').hidden=false;
    const more=document.querySelector('#adminMoreView');more.hidden=false;
    for(const element of [more,...more.querySelectorAll('[hidden]')])element.hidden=false;
  }""")
  page.get_by_role('button',name='Ayuda de compras sin cuenta',exact=True).click()
  a=page.get_by_role('dialog',name='Ayuda de compras sin cuenta')
  if theme=='light':page.evaluate("document.documentElement.classList.add('light');document.body.classList.add('light')")
  select=a.get_by_label('Estado de las solicitudes')
  expect(a.get_by_role('heading',name='Ayuda de compras sin cuenta')).to_be_visible()
  expect(page.locator('#apGuestSupportAdminEntry .more-icon svg')).to_have_count(1)
  expect(page.locator('#apGuestSupportAdminEntry small')).to_have_text('Atiende las solicitudes de compradores invitados')
  colors=select.evaluate("(e)=>{const s=getComputedStyle(e);return [s.backgroundColor,s.color,s.appearance,s.colorScheme]}")
  assert colors==(['rgb(9, 9, 9)','rgb(245, 245, 245)','none','dark'] if theme=='dark' else ['rgb(244, 244, 242)','rgb(23, 23, 23)','none','light']),colors
  assert select.bounding_box()['height']>=44
  assert a.get_by_role('button',name='Cerrar',exact=True).bounding_box()['height']>=44
  assert a.evaluate('(e)=>e.scrollWidth<=e.clientWidth')
  expect(a.get_by_role('heading',name='Ayuda de compras sin cuenta')).to_be_focused()
  if w==390 and os.getenv('AP_THEME_SHOTS'):a.screenshot(path=os.path.join(os.environ['AP_THEME_SHOTS'],theme+'.png'))

  a.get_by_label('Respuesta para el comprador').fill('<b>Respuesta</b> sintética')
  a.get_by_role('button',name='Responder y resolver').click()
  expect(a.get_by_text('Respuesta guardada y solicitud resuelta.')).to_be_visible()
  a.get_by_label('Estado de las solicitudes').select_option('all')
  expect(a.get_by_text('Respuesta de AP Accesorios: <b>Respuesta</b> sintética',exact=True)).to_be_visible()
  expect(a.locator('b',has_text='Respuesta')).to_have_count(0)
  assert page.evaluate('calls.filter(c=>c.name.startsWith("ap_admin_")).every(c=>!c.isGuest)')
  a.get_by_role('button',name='Cerrar',exact=True).click()
  expect(page.locator('#apGuestSupportAdminEntry')).to_be_focused()
  page.evaluate("""() => {document.querySelector('#adminSection').hidden=true;document.querySelector('#loginSection').hidden=false;window.apGuestCheckout.openOrders();}""")
  d.get_by_role('button',name='Ver pedido #',exact=False).click()
  d.get_by_text('Necesito ayuda con este pedido',exact=True).click()
  expect(d.get_by_text('Respuesta de AP Accesorios: <b>Respuesta</b> sintética',exact=True)).to_be_visible()
  assert d.evaluate('(e)=>e.scrollWidth<=e.clientWidth')
  print('PASS',w,theme,'guest own original tab, explicit report, admin resolve and reply, escaped notes')
  c.close()
 b.close()
