from datetime import date
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright, expect
import os

root=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root))
Thread(target=server.serve_forever,daemon=True).start()
fixture=r"""
window.exports=0;window.blockExport=false;window.blockContacts=false;
window.emptyDebt=false;window.mismatch='';window.contactQueries=[];window.holdContacts=false;window.releaseContacts=null;
const response=()=>{
 const cutoff='2026-12-19T03:30:00Z',local_day='2026-12-18';
 const i=(id,customer_id,customer_name,credit_id,installment_number,due_date,outstanding)=>({
   id,customer_id,customer_name,credit_id,installment_number,due_date,outstanding,
   amount:outstanding+1000,paid_amount:1000
 });
 const overdue=window.emptyDebt?0:8000.25+1000*exports;
 const outstanding=window.emptyDebt?0:overdue+22000.15;
 const other=window.emptyDebt?0:45000;
 const c=(customer_id,customer_name,latest_status,outstanding,overdue=0,pending_count=0,used_balance=outstanding)=>
   ({customer_id,customer_name,latest_status,outstanding,overdue,pending_count,used_balance});
 return {cutoff,local_day,summary:{outstanding:outstanding+other+(window.mismatch==='summary'?500:0),overdue,used:outstanding+other},
 clients:[c('customer1','=2+2 & á','rejected',outstanding,overdue,window.emptyDebt?0:4,
    window.mismatch==='balance'?outstanding+1000:outstanding),
 c('customer2','Solo solicitud pendiente','pending',0,0,0,null),
 c('customer3','Solo solicitud rechazada','rejected',0,0,0,null),
 c('customer4','Crédito pagado','approved',0),
 c('customer5','Cliente sin contacto','approved',other,0,window.emptyDebt?0:1),
 c('customer6','Cupo sin uso','approved',0,0,0,window.mismatch==='missing'?9000:0)],
 applications:[{id:'application2',customer_id:'customer2',customer_name:'Solo solicitud pendiente',status:'pending',created_at:cutoff,requested_limit:100000},
 {id:'application3',customer_id:'customer3',customer_name:'Solo solicitud rechazada',status:'rejected',created_at:cutoff,requested_limit:300000}],
 installments:window.emptyDebt?[]:[
 i('i1','customer1','=2+2 & á','c1',1,'2026-12-17',8000.25+1000*exports),
 i('i2','customer1','=2+2 & á','c1',2,'2026-12-18',10000),
 i('i3','customer1','=2+2 & á','c2',1,'2026-12-18',5000.15),
 i('i4','customer1','=2+2 & á','c2',2,'2026-12-30',7000),
 i('i5','customer5','Cliente sin contacto','c5',1,'2026-12-25',45000),
 i('i6','customer4','Crédito pagado','c4',1,'2026-12-16',0)
 ]};
};
const contacts={
 customer1:{id:'customer1',phone:'003100123456',address:'=Sector 1 & Cra 10',barrio:'Centro',city:'Cartago'},
 customer5:{id:'customer5',phone:null,address:null,barrio:null,city:null}
};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({})},
 rpc:async(n)=>{if(n==='ap_admin_credit_export'){if(window.blockExport)return {error:{code:'42501'}};window.exports++;return {data:response()};}return {data:[]};},
 from:(table)=>{
   let cols='';
   const q={select:(c)=>{cols=c;return q;},eq:()=>q,order:()=>q,limit:()=>q,range:()=>q,maybeSingle:async()=>({data:null}),
   in:(field,ids)=>{
     if(table==='customers'&&cols==='id,phone,address,barrio,city'){
       window.contactQueries.push({field,ids,cols});
       if(window.blockContacts)return Promise.resolve({error:{code:'42501'}});
       const answer={data:ids.map(id=>contacts[id]).filter(Boolean)};
       if(window.holdContacts)return new Promise(resolve=>window.releaseContacts=()=>resolve(answer));
       return Promise.resolve(answer);
     }
     return q;
   },
   then:cb=>Promise.resolve({data:[]}).then(cb)};
   return q;
 },
})};
"""
def read_download(page,button):
    with page.expect_download() as wait:
        button.click()
    dl=wait.value
    assert dl.suggested_filename=='AP-Accesorios-Creditos-2026-12-18.xlsx'
    with open(dl.path(),"rb") as stream:
        wb=load_workbook(stream,read_only=False,data_only=False)
    return wb

with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'],args=['--no-sandbox'])
    for width in (320,390,1024):
        c=b.new_context(viewport={'width':width,'height':850},accept_downloads=True,service_workers='block')
        c.route('https://*.supabase.co/**',lambda r:r.abort())
        c.route('**/vendor/supabase-*.js*',lambda r:r.fulfill(content_type='text/javascript',body=fixture))
        page=c.new_page()
        page.goto(f'http://127.0.0.1:{server.server_port}')
        expect(page.locator('#apPublicCatalog')).to_be_visible()
        button=page.locator('#apCreditExportBtn')
        expect(button).to_be_hidden()
        page.evaluate("showAdmin();mostrarVistaAdmin('credits')")
        expect(button).to_be_visible()
        assert button.bounding_box()['width'] <= width
        page.evaluate("window.blockExport=true")
        button.click()
        expect(page.locator('#apCreditExportStatus')).to_have_text('Solo un administrador puede descargar este informe.')
        expect(page.locator('#apCreditExportAgain')).to_be_hidden()
        assert page.evaluate('contactQueries.length')==0
        page.evaluate("window.blockExport=false")
        for overdue in (9000.25,10000.25):
            wb=read_download(page,button)
            assert wb.sheetnames==['Cartera','Vencimientos']
            cartera=wb['Cartera'];due=wb['Vencimientos']
            assert [v.value for v in cartera[1]]==['Cliente','Teléfono','Dirección','Saldo pendiente (COP)','Saldo vencido (COP)','Primera fecha pendiente','Cuotas pendientes']
            assert [v.value for v in due[1]]==['Cliente','Teléfono','Dirección','Fecha de vencimiento','Saldo a pagar (COP)','Cuotas','Estado']
            assert cartera.max_row==3 and due.max_row==5
            assert cartera['A2'].value=='=2+2 & á' and cartera['A2'].data_type=='s'
            assert cartera['B2'].value=='003100123456' and cartera['B2'].data_type=='s'
            assert cartera['C2'].value=='=Sector 1 & Cra 10, Centro, Cartago' and cartera['C2'].data_type=='s'
            assert cartera['D2'].value==overdue+22000.15 and cartera['D2'].data_type=='n'
            assert cartera['E2'].value==overdue and cartera['E2'].data_type=='n'
            assert cartera['F2'].value.date()==date(2026,12,17) and cartera['G2'].value==4
            assert cartera['A3'].value=='Cliente sin contacto'
            assert cartera['B3'].value=='Sin dato' and cartera['C3'].value=='Sin dato'
            assert cartera['D3'].value==45000 and cartera['E3'].value==0
            assert due['D2'].value.date()==date(2026,12,17) and due['E2'].value==overdue and due['G2'].value=='Vencida'
            assert due['D3'].value.date()==date(2026,12,18) and due['E3'].value==15000.15
            assert due['F3'].value==2 and due['G3'].value=='Vence hoy'
            assert due['D4'].value.date()==date(2026,12,25) and due['G4'].value=='Pendiente'
            assert due['D5'].value.date()==date(2026,12,30) and due['E5'].value==7000
            assert cartera.auto_filter.ref=='A1:G3' and due.auto_filter.ref=='A1:G5'
            assert cartera.freeze_panes=='A2' and due.freeze_panes=='A2'
            assert all(not any(k in str(v.value).lower() for k in ('cédula','selfie','solicitud','id cliente','documento','cupo')) for ws in wb for row in ws for v in row)
            wb.close()
        assert page.evaluate('contactQueries')==[{'field':'id','ids':['customer1','customer5'],'cols':'id,phone,address,barrio,city'}]*2
        for mismatch in ('missing','balance','summary'):
            page.evaluate('(mode)=>window.mismatch=mode',mismatch)
            button.click()
            expect(page.locator('#apCreditExportStatus')).to_have_text(
                'No se pudo generar la cartera: los saldos de crédito no coinciden con las cuotas registradas. Revisa Créditos. No se descargaron datos parciales.')
            expect(page.locator('#apCreditExportAgain')).to_be_hidden()
        assert page.evaluate('contactQueries.length')==2
        page.evaluate("window.mismatch='';window.blockContacts=true")
        button.click()
        expect(page.locator('#apCreditExportStatus')).to_have_text('Solo un administrador puede descargar este informe.')
        expect(page.locator('#apCreditExportAgain')).to_be_hidden()
        page.evaluate("window.blockContacts=false;window.emptyDebt=true")
        wb=read_download(page,button)
        assert wb['Cartera'].max_row==1 and wb['Vencimientos'].max_row==1
        assert wb.sheetnames==['Cartera','Vencimientos']
        wb.close()
        expect(page.locator('#apCreditExportStatus')).to_contain_text('No hay créditos con saldo pendiente.')
        assert page.evaluate('contactQueries.length')==3
        # A concurrent logout while getting contact fields must not produce a link or partial workbook.
        page.evaluate("window.emptyDebt=false;window.holdContacts=true")
        button.click()
        page.wait_for_function("window.releaseContacts!==null")
        page.evaluate("showLogin('',true)")
        expect(button).to_be_hidden()
        page.evaluate("window.releaseContacts()")
        page.wait_for_timeout(50)
        expect(page.locator('#apCreditExportAgain')).to_have_count(1)
        assert page.locator('#apCreditExportAgain').get_attribute('href') is None
        c.close()
        print('PASS',width,'admin scope, denied and fresh downloads, debtor-only contacts and balances, due dates and grouping, empty report, reconciliation mismatch, logout isolation')
    b.close()
