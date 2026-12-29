"""Copy feedback must be cosmetic, successful-only, and cancel on stale modal."""
# Reuse the synthetic public catalogue server, context and intercepted RPCs.
exec((__import__('pathlib').Path(__file__).resolve().parent/'product-share-browser.py').read_text().split('with sync_playwright() as pw:',1)[0])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox'])
 for reduce in (False,True):
  c=setup(b,390,False);page=c.new_page()
  page.emulate_media(reduced_motion='reduce' if reduce else 'no-preference')
  page.goto(base);page.locator('#apPublicCatalogTab').click()
  trigger=page.get_by_role('button',name='Compartir producto: Perfume Compartible')
  trigger.click();sheet=page.locator('#apProductShareSheet')
  copy=sheet.locator('[data-copy]');info=sheet.locator('[data-copy-info]')
  expect(info).to_be_enabled()
  page.evaluate("""()=>{window.copyCalls=[];window.copyBehavior='ok';
   Object.defineProperty(navigator,'clipboard',{value:{writeText(value){copyCalls.push(value);if(copyBehavior==='pending')return new Promise(r=>window.resolveCopy=r);return copyBehavior==='fail'?Promise.reject(Error('blocked')):Promise.resolve();}},configurable:true});
   document.execCommand=()=>false;
  }""")
  size=copy.bounding_box();copy.click()
  expect(sheet.get_by_role('status')).to_have_text('Enlace copiado.')
  expect(copy.locator('.ap-copy-confirmation')).to_have_text('✓ Copiado')
  expect(copy).to_have_attribute('aria-label','Copiar enlace')
  assert size['width']==copy.bounding_box()['width'] and size['height']==copy.bounding_box()['height']
  assert page.evaluate("getComputedStyle(document.querySelector('.ap-copy-confirmation')).animationName")==('none' if reduce else 'ap-copy-mark-in')
  info.click();expect(sheet.get_by_role('status')).to_have_text('Información y enlace copiados.')
  expect(info.locator('.ap-copy-confirmation')).to_have_count(1)
  assert page.evaluate("copyCalls.length===2 && copyCalls[1].includes('100.000')")
  page.evaluate("copyBehavior='fail'");copy.click()
  expect(sheet.get_by_role('status')).to_contain_text('seleccionado')
  expect(copy.locator('.ap-copy-confirmation')).to_have_count(0)
  # A successful fallback copy confirms visually, while unsuccessful fallback does not.
  page.evaluate("document.execCommand=()=>true");copy.click()
  expect(sheet.get_by_role('status')).to_have_text('Enlace copiado.')
  expect(copy.locator('.ap-copy-confirmation')).to_have_count(1)
  page.evaluate("copyBehavior='pending'");copy.click();page.wait_for_function("typeof resolveCopy==='function'")
  sheet.get_by_role('button',name='Cerrar compartir producto').click()
  trigger.click()
  page.evaluate("resolveCopy()")
  expect(copy.locator('.ap-copy-confirmation')).to_have_count(0)
  expect(sheet.get_by_role('status')).to_have_text('')
  sheet.get_by_role('button',name='Cerrar compartir producto').click()
  # App sharing uses the same feedback without changing the native share path.
  page.locator('#apPremiumGuestHome').click()
  page.get_by_role('button',name='Compartir aplicación').click()
  app=page.locator('#apShareDialog');appcopy=app.locator('[data-ap-share-copy]')
  page.evaluate("copyBehavior='ok'");appcopy.click()
  expect(app.locator('[data-ap-share-status]')).to_have_text('Enlace copiado.')
  expect(appcopy.locator('.ap-copy-confirmation')).to_have_count(1)
  app.locator('[data-ap-share-close]').click();expect(appcopy.locator('.ap-copy-confirmation')).to_have_count(0)
  print('PASS confirmed product/app copy, fallback, stale close, accessible name/geometry, reduced='+str(reduce),flush=True)
  c.close()
 b.close()
