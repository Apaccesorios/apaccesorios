"""Synthetic customer entry/refresh tests for a confirmed balance-only decorative cue."""
from os import environ
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright, expect
import re

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass

root = Path(__file__).resolve().parents[1]
srv = ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(root)))
Thread(target=srv.serve_forever,daemon=True).start()
base = f'http://127.0.0.1:{srv.server_port}'
stub = r"""
window.T={account:{approved_limit:100000,available_balance:50000,used_balance:50000,account_status:'active'},
 hold:false,fail:false,queries:0,pending:[],listeners:[]};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'00000000-0000-4000-8000-000000000001'}}}),onAuthStateChange:()=>({})},
 from(name){
   let fields='';
   const q={select:f=>(fields=f,q),eq:()=>q,order:()=>q,limit:()=>q,range:()=>q,neq:()=>q,in:()=>q,
     single:async()=>({data:name==='customers'?{id:'customer-fixture',full_name:'Prueba'}:null}),
     maybeSingle:async()=>{
       if(name!=='credit_accounts')return {data:null};
       const snapshot={...T.account};
       const result=T.fail?{data:null,error:{message:'Red de prueba'}}:{data:snapshot,error:null};
       if (!fields.includes('approved_limit'))return result;
       T.queries++;
       if (T.hold) return new Promise(resolve=>T.pending.push(()=>resolve(result)));
       return result;
     },
     then:(resolve,reject)=>Promise.resolve({data:[]}).then(resolve,reject)
   };return q;
 },
 rpc:async()=>({data:[]}),
 channel(){const c={on:(type,filter,cb)=>(T.listeners.push(cb),c),subscribe:()=>c};return c;},
 removeChannel:async()=>{}
})};
"""
tracking = r"""
window.creditCues=[];
const originalAnimate=Element.prototype.animate;
Element.prototype.animate=function(frames,options){
  if(this.matches('#customerCreditSummary .credit-progress-track')){
    const b=this.querySelector('#customerCreditProgress');
    creditCues.push({
      frames,options,width:b.style.width,color:b.style.backgroundColor,
      available:document.getElementById('customerCreditLimitLabel').textContent,
      approved:document.getElementById('customerCreditApprovedLabel').textContent,
      hidden:!!b.closest('[hidden]')||document.hidden
    });
  }
  return originalAnimate.call(this,frames,options);
};
"""

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=environ.get('AP_CHROME','/tmp/chromium'),args=['--no-sandbox'])
    for width,theme in ((320,'dark'),(390,'light'),(1024,'dark')):
        ctx=browser.new_context(viewport={'width':width,'height':900},service_workers='block',timezone_id='America/Bogota')
        ctx.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
        ctx.route('https://edazffbsoslkwprogdiv.supabase.co/**',lambda r:r.abort())
        ctx.add_init_script(tracking)
        page=ctx.new_page();page.set_default_timeout(5000)
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(base)
        page.wait_for_function("typeof apCreditPayments==='object'")
        page.evaluate("""theme=>{
          if(theme==='light') aplicarTemaAP(true);
          cargarCatalogoClientes=()=>{};
          showCustomer({full_name:'Cliente de prueba'},'00000000-0000-4000-8000-000000000001');
        }""",theme)
        fill=page.locator('#customerCreditProgress')
        track=page.locator('#customerCreditSummary .credit-progress-track')
        avail=page.locator('#customerCreditLimitLabel')
        total=page.locator('#customerCreditApprovedLabel')
        account=page.locator('.customer-bottom-nav [data-customer-view=account]')
        home=page.locator('.customer-bottom-nav [data-customer-view=home]')
        def set_amount(amount,approved=100000):
            page.evaluate("([a,t])=>Object.assign(T.account,{approved_limit:t,available_balance:a,used_balance:t-a})",[amount,approved])
        def refresh():
            page.evaluate("()=>cargarResumenCupoCliente()")
        def assert_balance(amount,percent,approved=100000):
            expect(avail).to_contain_text(f'{amount:,}'.replace(',','.'))
            expect(total).to_contain_text(f'{approved:,}'.replace(',','.'))
            expect(fill).to_have_attribute('style',re.compile(f'width: {percent}%'))
        def n():
            return page.evaluate('creditCues.length')
        # Initial Home automatically reads a balance, but must not animate hidden Mi cuenta.
        assert_balance(50000,50);assert n()==0
        account.click()
        expect(track).to_be_visible()
        page.wait_for_function('T.queries>=2')
        page.wait_for_timeout(180)
        assert n()==0, 'unchanged re-opening animated'
        assert fill.evaluate("e=>getComputedStyle(e).transitionDuration")=='0s'

        set_amount(65000)
        refresh()
        assert_balance(65000,65);assert n()==1
        cue=page.evaluate('creditCues[0]')
        assert cue['width']=='65%' and '65.000' in cue['available'] and '100.000' in cue['approved']
        assert cue['hidden'] is False
        assert cue['color']==fill.evaluate('e=>e.style.backgroundColor')
        assert 120<=cue['options']['duration']<=180
        assert all(set(frame)=={'opacity','transform'} for frame in cue['frames'])
        # Realtime or manual reads with unchanged data cannot repeat the cue.
        refresh();assert n()==1
        page.wait_for_timeout(190)
        assert track.evaluate('e=>e.getAnimations().length')==0

        # Two simultaneous authoritative reads. Newest result wins; an older
        # delayed response must not repaint the old figure or replay the cue.
        page.evaluate('T.hold=true')
        set_amount(20000)
        page.evaluate('void cargarResumenCupoCliente()')
        page.wait_for_function('T.pending.length===1')
        set_amount(75000)
        page.evaluate('void cargarResumenCupoCliente()')
        page.wait_for_function('T.pending.length===2')
        page.evaluate('T.pending[1]()')
        assert_balance(75000,75);assert n()==2
        page.evaluate('T.pending[0]()')
        page.wait_for_timeout(200)
        assert_balance(75000,75);assert n()==2
        page.evaluate('T.hold=false;T.pending=[]')

        # A failed read neither paints nor starts a cue.
        set_amount(12345)
        page.evaluate('T.fail=true');refresh()
        assert_balance(75000,75);assert n()==2
        page.evaluate('T.fail=false')

        # If a newer read fails, a still-valid earlier result is not lost;
        # it updates the numbers without a cue, since a newer request began.
        page.evaluate('T.hold=true;T.pending=[]')
        set_amount(80000)
        page.evaluate('void cargarResumenCupoCliente()')
        page.wait_for_function('T.pending.length===1')
        set_amount(12345)
        page.evaluate('T.hold=false;T.fail=true');refresh()
        assert_balance(75000,75);assert n()==2
        page.evaluate('T.pending[0]()')
        assert_balance(80000,80);assert n()==2
        page.evaluate('T.fail=false;T.pending=[]')

        # Hidden tab receives updated balance, but no delayed cue on re-entry.
        home.click();expect(track).to_be_hidden()
        set_amount(90000);refresh()
        assert_balance(90000,90);assert n()==2
        account.click();expect(track).to_be_visible()
        page.wait_for_timeout(200);assert n()==2

        # Respect reduced-motion even when both amount and limit actually change.
        page.emulate_media(reduced_motion='reduce')
        set_amount(100000,125000);refresh()
        assert_balance(100000,80,125000);assert n()==2
        page.emulate_media(reduced_motion='no-preference')
        # Zero available balance is still an authoritative change, with no
        # intermediate visible width or simulated values.
        set_amount(0,125000);refresh()
        assert_balance(0,0,125000);assert n()==3
        cue=page.evaluate('creditCues[2]')
        assert cue['width']=='0%' and cue['color']=='rgb(220, 53, 53)'
        assert '125.000' in cue['approved']
        # Leaving account cancels, rather than replaying, active decoration.
        home.click();assert track.evaluate('e=>e.getAnimations().length')==0
        # First confirmed result while Mi cuenta is already open: simulate the
        # Home query still pending, then start the fresher account read.
        page.evaluate("showLogin('',true);T.hold=true;T.pending=[]")
        set_amount(40000)
        page.evaluate("showCustomer({full_name:'Cliente de prueba'},'00000000-0000-4000-8000-000000000001')")
        page.wait_for_function('T.pending.length===1')
        account.click();page.wait_for_function('T.pending.length===2')
        page.evaluate('T.pending[1]()')
        assert_balance(40000,40);assert n()==4
        page.evaluate('T.pending[0]()')
        page.wait_for_timeout(180)
        assert n()==4
        page.evaluate('T.hold=false;T.pending=[]')
        # A background document can keep its data current without starting a cue.
        page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))")
        set_amount(45000);refresh()
        assert_balance(45000,45);assert n()==4
        page.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))")
        refresh();assert n()==4
        assert not errors,errors
        ctx.close()
        print(f'PASS {width}px {theme}: exact final values, stale/error/hidden/unchanged skip and failed-newer valid fallback, 160ms cue, reduced motion, zero balance, fresh visible load, background document, navigation cancellation',flush=True)
    browser.close()
