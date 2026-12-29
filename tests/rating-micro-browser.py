from pathlib import Path
from playwright.sync_api import expect
f=Path(__file__).with_name('review-photos-browser.py')
exec(compile(f.read_text().split('with sync_playwright() as p:')[0], __file__, 'exec'))
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('AP_CHROME','/tmp/chromium'),args=['--no-sandbox'])
 for width in (320,390):
  for motion in ('no-preference','reduce'):
   c=b.new_context(viewport={'width':width,'height':800},reduced_motion=motion,service_workers='block')
   c.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url+'/') else r.abort())
   c.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=fake))
   pg=c.new_page()
   pg.add_init_script("""const originalAnimate=Element.prototype.animate;
     window.pulses=[]; Element.prototype.animate=function(...args) {
       const animation=originalAnimate.apply(this,args);
       if(this.matches('.apeople-rating-star, #apGuestReview select[name=rating]'))pulses.push({animation,args});
       return animation;
     };""")
   pg.goto(url)
   pg.evaluate("abrirEncuestaAPeople({sale_item_id:demoReview,product_name:'Producto sintético'})")
   stars=pg.locator('#apeopleSurveyForm [data-rating]')
   expect(stars).to_have_count(5)
   stars.nth(3).focus();pg.keyboard.press('Enter')
   expect(stars.nth(3)).to_be_focused()
   expect(stars.nth(3)).to_have_attribute('aria-pressed','true')
   expect(stars.nth(4)).to_have_attribute('aria-pressed','false')
   pg.evaluate("""() => {
      const nodes=document.querySelectorAll('#apeopleSurveyForm [data-rating]');
      nodes[4].click();nodes[1].click();
   }""")
   expect(stars.nth(1)).to_have_text('★');expect(stars.nth(2)).to_have_text('☆')
   expect(pg.locator('#apeopleRatingLabel')).to_have_text('Insatisfecho')
   if motion=='reduce':assert pg.evaluate('pulses.length')==0
   else: assert pg.evaluate("pulses.length===3 && pulses.every(p=>p.args[1].duration===150) && pulses.slice(0,2).every(p=>p.animation.playState==='idle')")
   pg.get_by_role('button',name='Cerrar encuesta').click()
   pg.evaluate("""() => {
      window.guestReviewCalls = [];
      apGuestReview.open({saleId:demoReview,api:{rpc:async name=>{
        guestReviewCalls.push(name);
        return {data:[{sale_item_id:demoReview,product_name:'Producto sintético'}]};
      }}});
   }""")
   pg.get_by_role('button',name='Opinar',exact=True).click()
   rating=pg.get_by_role('combobox',name='Calificación')
   rating.focus();rating.select_option('5');rating.select_option('2')
   expect(rating).to_have_value('2');expect(rating).to_be_focused()
   if motion=='reduce':assert pg.evaluate('pulses.length')==0
   else: assert pg.evaluate("pulses.length===5 && pulses.at(-1).args[1].duration===140 && pulses.at(-2).animation.playState==='idle'"),pg.evaluate("pulses.map(p=>[p.args[1].duration,p.animation.playState])")
   assert pg.evaluate("!demoCalls.some(r=>r.fn==='cliente_guardar_encuesta'||r.fn==='cliente_publicar_resena') && guestReviewCalls.join()==='ap_guest_review_items'")
   print('PASS',width,motion,'actual registered stars and guest native rating, rapid updates, keyboard focus, no submission')
   c.close()
 b.close()
