from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import os
root=Path(__file__).resolve().parents[1]
html=(root/'index.html').read_text()
dialog='<dialog id="apNoticeDialog'+html.split('<dialog id="apNoticeDialog',1)[1].split('</dialog>',1)[0]+'</dialog>'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
 for w in (320,390,1024):
  page=b.new_page(viewport={'width':w,'height':800})
  page.set_content('<section id="adminSection"></section><button id="apNoticeBell">Avisos<span id="apNoticeCount"></span></button>'+dialog)
  page.evaluate("""() => {
    window.ids=[];window.dest=null;
    window.mostrarVistaAdmin=d=>window.dest=d;
    window.supabaseClient={rpc:async(fn,a)=>{
      if(fn==='ap_admin_notices_seen'){window.ids=a.p_ids;return await new Promise(resolve=>window.failRead=()=>resolve({error:{message:'sin conexión'}}));}
      return {data:[{id:'00000000-0000-4000-8000-000000000001',kind:'order',seen:false,created_at:'2026-12-17T19:00:00Z'}]};
    }};
  }""")
  page.add_script_tag(path=str(root/'ap-notices.js'))
  bell=page.get_by_role('button',name='Notificaciones, 1 sin leer')
  bell.click()
  box=page.get_by_role('dialog',name='Notificaciones')
  box.get_by_role('button',name='Nuevo pedido por revisar. Pedidos. Sin leer').click()
  expect(box).to_be_hidden()
  assert page.evaluate("dest==='orders'&&ids.length===1&&typeof failRead==='function'")
  page.evaluate('failRead()')
  expect(bell).to_be_visible()
  bell.click()
  expect(box.get_by_role('button',name='Nuevo pedido por revisar. Pedidos. Sin leer')).to_be_visible()
  print('PASS',w,'routing before receipt response; failed receipt remains unread')
  page.close()
 b.close()
