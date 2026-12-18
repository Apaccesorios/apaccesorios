from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect
root=Path(__file__).resolve().parents[1]
index=(root/'index.html').read_text()
def dialog(name):
 return '<dialog id="'+name+index.split('<dialog id="'+name,1)[1].split('</dialog>',1)[0]+'</dialog>'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for width in (320,390,1024):
  page=b.new_page(viewport={'width':width,'height':800})
  page.set_content('<section id="customerSection"><button id="apSuggestionCustomerOpen">Sugerencias</button><button id="apSupportFab">Ayuda AP</button></section><section id="adminSection" hidden></section>'+dialog('apSuggestionCustomer')+dialog('apSuggestionAdmin'))
  page.evaluate("""() => {window.calls=[];if(!crypto.randomUUID)crypto.randomUUID=()=>'00000000-0000-4000-8000-000000000008';window.supabaseClient={rpc:async(name,args)=>{calls.push({name,args});return {data:'00000000-0000-4000-8000-000000000007'}}};document.querySelector('#apSupportFab').onclick=()=>window.helpOpened=true;}""")
  page.add_script_tag(path=str(root/'ap-suggestions.js'))
  page.click('#apSuggestionCustomerOpen')
  box=page.locator('#apSuggestionCustomer')
  expect(box.locator('select option')).to_have_count(3)
  expect(box.get_by_text('No incluyas',exact=False)).to_be_visible()
  box.locator('textarea').fill('Una sugerencia sintética sobre la interfaz.')
  box.locator('[type=submit]').click()
  expect(box.get_by_role('status')).to_contain_text('El Buzón no abre una solicitud de soporte.')
  expect(box.locator('textarea')).to_have_value('')
  assert page.evaluate("calls.length===1&&calls[0].name==='ap_suggestion_send'&&!window.helpOpened")
  box.get_by_role('button',name='Abrir Ayuda AP').click()
  expect(box).not_to_be_visible()
  page.wait_for_function('window.helpOpened===true')
  assert page.evaluate('calls.length===1')
  print('PASS',width,'one suggestion RPC, no automatic support, explicit Ayuda route')
  page.close()
 b.close()
