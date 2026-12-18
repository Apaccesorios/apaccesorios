from datetime import datetime, date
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
window.exports=0;window.blockExport=false;
const response=()=>{
 const cutoff='2026-12-19T03:30:00Z',local_day='2026-12-18';
 return {cutoff,local_day,summary:{customers:2,applicants:2,pending_applicants:1,active_accounts:1,active_without_use:0,with_use:1,
 active_limit:100000,used:20000*exports,active_available:100000-20000*exports,outstanding:10002.25,overdue:8000.25,verified:6600.01},
 clients:[{customer_id:'customer1',customer_name:'=2+2 & á',latest_status:'approved',latest_requested_limit:100000,latest_requested_at:cutoff,account_status:'active',
 approved_limit:100000,used_balance:exports*20000,available_balance:100000-exports*20000,pending_count:1,outstanding:10002.25,overdue:8000.25,next_due:'2026-12-18',total_verified_payments:6600.01},
 {customer_id:'customer2',customer_name:'Sin uso de crédito',latest_status:'pending',latest_requested_limit:100000,latest_requested_at:cutoff,account_status:null,pending_count:0,outstanding:0,overdue:0}],
 applications:[{id:'application2',customer_id:'customer2',customer_name:'Sin uso de crédito',status:'pending',created_at:cutoff,requested_limit:100000}],
 installments:[{id:'i1',credit_id:'c1',customer_id:'customer1',customer_name:'=2+2 & á',installment_number:1,due_date:'2026-12-17',due_status:'Vencida',amount:10002.25,paid_amount:2002,outstanding:8000.25}]};
};
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({})},
 rpc:async(n)=>{if(n==='ap_admin_credit_export'){if(window.blockExport)return {error:{code:'42501'}};window.exports++;return {data:response()};}return {data:[]};},
 from:()=>{const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,range:()=>q,maybeSingle:async()=>({data:null}),then:cb=>Promise.resolve({data:[]}).then(cb)};return q;},
})};
"""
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
        page.evaluate("window.blockExport=false")
        for amount in (20000,40000):
            with page.expect_download() as wait:
                button.click()
            dl=wait.value
            assert dl.suggested_filename=='AP-Accesorios-Creditos-2026-12-18.xlsx'
            with open(dl.path(),"rb") as stream:
                wb=load_workbook(stream,read_only=False,data_only=False)
            assert wb.sheetnames==['Resumen','Clientes','Solicitudes','Cuotas pendientes']
            assert wb['Resumen']['B2'].value==datetime(2026,12,18,22,30)
            assert wb['Clientes']['A2'].value=='=2+2 & á' and wb['Clientes']['A2'].data_type=='s'
            assert wb['Clientes']['H2'].value==amount and wb['Clientes']['H2'].data_type=='n'
            assert wb['Clientes']['G3'].value is None and wb['Solicitudes']['G2'].value is None
            assert wb['Cuotas pendientes']['F2'].value.date()==date(2026,12,17)
            assert wb['Cuotas pendientes']['J2'].value==8000.25
            assert wb['Clientes'].auto_filter.ref=='A1:O3'
            assert all(not any(k in str(v.value).lower() for k in ('cédula','selfie','teléfono','dirección','documento')) for ws in wb for v in ws[1])
            wb.close()
        page.evaluate("showLogin('',true)")
        expect(button).to_be_hidden()
        expect(page.locator('#apCreditExportAgain')).to_have_count(1)
        assert page.locator('#apCreditExportAgain').get_attribute('href') is None
        c.close()
        print('PASS',width,'admin scope, blocked export, two fresh reports, XLSX types and Bogotá date')
    b.close()
