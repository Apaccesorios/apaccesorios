from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
index=(root/'index.html').read_text()
dialog=index[index.index('<dialog id="apReferralsDialog"'):]
dialog=dialog[:dialog.index('</dialog>')+len('</dialog>')]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for width in (320,390,1024):
  page=b.new_page(viewport={'width':width,'height':800})
  page.set_content(dialog+'<div id="apReferralSignupNotice" hidden></div><input id="apReferralSignupConsent" type="checkbox"><button id="apReferralsCustomer">Cliente</button><button id="apReferralsAdmin">Admin</button><button data-customer-view="catalog">Catálogo</button><button data-customer-view="orders">Pedidos</button>')
  page.evaluate("""() => {
   window.mockBalance={coupons:3,reserved:1};window.calls=[];window.opened=null;window.badHistory=false;window.usedCount=12;
   document.querySelectorAll('[data-customer-view]').forEach(x=>x.onclick=()=>opened=x.dataset.customerView);
   window.supabaseClient={rpc:async(n,a={})=>{calls.push(n);if(n==='ap_referrals_used_history')return badHistory?{error:{message:'fixture'}}:{data:Array.from({length:usedCount},(_,i)=>({used_on:'2026-12-18',savings_cop:20000+i*1000})).slice(a.p_offset,a.p_offset+11)};if(n==='ap_referrals_checkout_balance')return {data:mockBalance};if(n==='ap_referrals_list')return {data:{items:[{id:'00000000-0000-4000-8000-000000000011',label:'Invitación prueba',state:'no_order'}]}};return {data:[]};}};
  }""")
  page.add_script_tag(path=str(root/'ap-referrals.js'))
  page.click('#apReferralsCustomer')
  box=page.get_by_role('dialog',name='Referidos')
  count=box.locator('#apReferralsCount')
  expect(count).to_have_text('2 bonos disponibles')
  expect(box.get_by_text('3 bonos acumulados de 10 · 1 reservado en pedidos.',exact=False)).to_be_visible()
  assert not page.evaluate("calls.includes('ap_referrals_used_history')")
  box.get_by_text('Historial de bonos usados',exact=True).click()
  history=box.get_by_role('list',name='Bonos usados')
  expect(history.get_by_role('listitem')).to_have_count(10)
  expect(history).to_contain_text('20.000')
  box.get_by_role('button',name='Bonos anteriores').click()
  expect(history.get_by_role('listitem')).to_have_count(2)
  expect(history).to_contain_text('31.000')
  box.get_by_role('button',name='Bonos más recientes').click()
  expect(history.get_by_role('listitem')).to_have_count(10)
  page.evaluate('badHistory=true')
  box.get_by_text('Historial de bonos usados',exact=True).click()
  box.get_by_text('Historial de bonos usados',exact=True).click()
  expect(box.get_by_text('No pudimos cargar tu historial de bonos usados.')).to_be_visible()
  page.evaluate('badHistory=false;usedCount=0')
  box.get_by_role('button',name='Reintentar historial').click()
  expect(box.get_by_text('Todavía no has usado ningún bono.')).to_be_visible()

  box.get_by_role('button',name='Ir al catálogo').click()
  expect(box).not_to_be_visible()
  assert page.evaluate("opened==='catalog'")
  page.evaluate("mockBalance={coupons:2,reserved:2}")
  page.click('#apReferralsCustomer')
  expect(count).to_have_text('No tienes bonos disponibles')
  box.get_by_role('button',name='Ver mis pedidos').click()
  assert page.evaluate("opened==='orders'")
  page.evaluate("mockBalance={coupons:2,reserved:4}")
  page.click('#apReferralsCustomer')
  expect(count).to_have_text('No pudimos verificar cuántos bonos puedes usar.')
  expect(box.get_by_text('Invitación prueba')).to_be_visible()
  expect(box.locator('progress')).to_be_hidden()
  page.click('#apReferralsClose')
  page.evaluate("calls=[]")
  page.click('#apReferralsAdmin')
  expect(box.get_by_text('Invitación prueba')).to_be_visible()
  assert not page.evaluate("calls.includes('ap_referrals_checkout_balance')||calls.includes('ap_referrals_used_history')")
  page.close()
  print(f'PASS {width}: available/reserved, correct destination, unavailable fallback and no admin balance request')
