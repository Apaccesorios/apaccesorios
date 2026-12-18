import os, threading
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
work=Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(work)))
threading.Thread(target=server.serve_forever,daemon=True).start()
base='http://127.0.0.1:'+str(server.server_port)
image=''
stub=r"""
window.AP_IMAGE=__IMAGE__;
window.AP_REC={id:'review-1',product_id:'product-1',product_name:'AirPods Serie 3',product_image_url:AP_IMAGE,
 nombre_publico:'Comprador verificado',rating:5,delivery_speed:'Muy rápida',product_condition:'Excelente',met_expectations:true,
 review_text:'Llegaron bien empacados.',published_at:'2026-12-17',total_likes:3,total_comments:1,total_photos:0,liked_by_me:false};
window.AP_COMMENTS=[{id:'comment-1',review_id:'review-1',nombre_publico:'Laura de prueba',comment_text:'¿En qué colores está disponible?',created_at:'2026-12-17',parent_comment_id:null,autor_administrador:false}];
window.AP_CALLS=[];
window.AP_ROLE='admin';
window.supabase={createClient:()=>({
 auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({}),getUser:async()=>({data:{user:null}})},
 from:()=>{const rules=[];const chain={
  select:()=>chain,eq:(k,v)=>{rules.push(x=>x[k]===v);return chain},
  is:(k,v)=>{rules.push(x=>x[k]===v);return chain},in:(k,v)=>{rules.push(x=>v.includes(x[k]));return chain},
  order:()=>chain,limit:async()=>({data:AP_COMMENTS.filter(x=>rules.every(fn=>fn(x))),error:null})
 };return chain;},
 rpc:async(fn,args)=>{
   AP_CALLS.push({fn,args});
   if(fn==='apeople_obtener_publicaciones')return {data:[{...AP_REC,total_comments:AP_COMMENTS.length}],error:null};
   if(fn==='apeople_me_gusta'){AP_REC.liked_by_me=args.p_liked;return {data:args.p_liked,error:null};}
   if(fn==='apeople_comentar_con_nombre'||fn==='apeople_responder_con_nombre') {
     AP_COMMENTS.push({id:'fake-'+AP_COMMENTS.length,review_id:args.p_review_id,parent_comment_id:args.p_parent_comment_id||null,
       nombre_publico:AP_ROLE==='admin'?'Andrés de prueba':'Lucía de prueba',autor_administrador:AP_ROLE==='admin',
       comment_text:args.p_comment_text,created_at:'2026-12-17'});
     return {data:'inserted',error:null};
   }
   if(fn==='admin_obtener_resenas')return {data:[{...AP_REC,publication_status:'published',customer_name:'Cliente de prueba'}],error:null};
   if(fn==='admin_pedido_fotos')return {data:[{product_id:'product-1',image_url:AP_IMAGE}],error:null};
   return {data:[],error:null};
 }
})};
""".replace('__IMAGE__',repr(image))

stub=stub.replace("window.AP_CALLS=[];", """window.AP_CALLS=[];
const product=(id,name,category)=>({id,name,category,sale_price:10000,purchase_price:5000,stock:10,active:true});
const inventory=[product('p1','Audífonos prueba','Tecnología'),product('p2','Gafas prueba','Gafas')];
const orders=['pending','confirmed','preparing','shipped','delivered','cancelled'].map((status,i)=>({id:'00000000-0000-0000-0000-00000000000'+i,status,sale_date:'2026-12-15T12:00:00Z',total:10000,payment_type:'contado',sale_items:[]}));
const applications=['pending','approved','correction_required','rejected'].map((status,i)=>({id:'app'+i,status,requested_limit:100000,customers:{full_name:'Cliente prueba '+i}}));
""").replace("getUser:async()=>({data:{user:null}})","getUser:async()=>({data:{user:{id:'test'}}})").replace("from:()=>{const rules=[];const chain={", """from:(table)=>{const rules=[];const items=table==='catalogo_clientes'?inventory:table==='sales'?orders:table==='credit_applications'?applications:table==='customers'?[{id:'cust',full_name:'Cliente sintético',user_id:'test'}]:table==='review_comments'?AP_COMMENTS:[];
const chain={""").replace("order:()=>chain,limit:async()=>({data:AP_COMMENTS.filter(x=>rules.every(fn=>fn(x))),error:null})","""order:()=>chain, limit:()=>chain, single:async()=>({data:items[0]||null}), maybeSingle:async()=>({data:items[0]||null}), then:(f,g)=>Promise.resolve({data:items.filter(x=>rules.every(fn=>fn(x))),error:null}).then(f,g)""").replace("AP_CALLS.push({fn,args});","AP_CALLS.push({fn,args});if(fn==='admin_obtener_productos') return {data:inventory,error:null};")

stub=stub.replace("if(fn==='admin_obtener_productos')", """if(fn==='admin_crear_producto'){inventory.push({id:'created',name:args.p_name,category:args.p_category,purchase_price:args.p_purchase_price,sale_price:args.p_sale_price,stock:args.p_stock,active:true});return {data:'created',error:null};}
 if(fn==='admin_editar_producto'){const row=inventory.find(p=>p.id===args.p_id);row.name=args.p_name;return {data:true,error:null};}
 if(fn==='admin_desactivar_producto'){const row=inventory.find(p=>p.id===args.p_id);row.active=false;return {data:true,error:null};}
 if(fn==='admin_actualizar_estado_pedido'){orders.find(x=>x.id===args.p_sale_id).status=args.p_estado;return {data:true,error:null};}
 if(fn==='admin_obtener_productos')""")
import json
measurement=r"""(selector) => {
 const pane=document.querySelector(selector), nav=document.querySelector('#adminBottomNav'), width=innerWidth;
 const vis=e=>e?.getClientRects()?.length;
 const box=e=>{const r=e.getBoundingClientRect(), s=getComputedStyle(e);return {x:Math.round(r.left),right:Math.round(r.right),w:Math.round(r.width),h:Math.round(r.height),y:Math.round(r.top),padding:s.padding, gap:s.gap, class:e.id||e.className}};
 const bad=[...pane.querySelectorAll('button,input:not([type=hidden]),select,textarea,h1,h2,h3,p,label')].filter(vis).map(box).filter(e=>e.right>width+1||e.x<-1);
 const actions=[...pane.querySelectorAll('.welcome .ap-profile-buttons .secondary-btn,.page-heading >button,.ap-admin-heading-actions >button,.form-actions button,.product-actions button,.home-shortcuts button,[data-order-filter],.more-card')].filter(vis).map(box);
 const header=pane.querySelector('.welcome,.page-heading,.metric');
 return {scroll:document.documentElement.scrollWidth,x:box(pane).x,visibleOverflow:bad,heading:header&&box(header),actions,nav:vis(nav)?box(nav):null};
}"""
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ['AP_CHROME'],args=['--no-sandbox'])
 for width in (320,390):
  for shade in ('dark','light'):
   ctx=browser.new_context(viewport={'width':width,'height':800},is_mobile=True,has_touch=True,service_workers='block')
   ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
   ctx.route('**/vendor/supabase-2.120.1.js*',lambda r:r.fulfill(content_type='application/javascript',body=stub))
   page=ctx.new_page();page.set_default_timeout(3000)
   page.goto(base+'/')
   page.locator('#loginSection').wait_for()
   page.evaluate("showAdmin()")
   if shade=='light':page.evaluate("themeButton.click()")
   nav=page.locator('#adminBottomNav')
   def find(section): return page.evaluate(measurement,'#'+section)
   def record(label,section):
    page.evaluate('scrollTo(0,0)')
    result=find(section)
    assert result['scroll']==width and not result['visibleOverflow'], (label,result)
    if label in ('Inicio','Productos','Pedidos'):
      first,second=result['actions'][:2]
      assert first['y']==second['y'] and first['h']==second['h'] and first['h']>=44,(label,first,second)
    if label in ('Registrar','Editar'):
      assert not page.locator('#apProductGalleryPreview').is_visible()
      assert page.locator('#productImage').is_visible()
    print(json.dumps([width,shade,label,result],ensure_ascii=False))
   record('Inicio','adminHomeView')
   page.locator('#adminHomeView [data-admin-go=register]').click()
   record('Registrar','adminRegisterView')
   nav.locator('[data-admin-view=products]').click()
   page.locator('#productList .product-card').first.wait_for()
   record('Productos','adminProductsView')
   page.locator('#productList .product-card').first.get_by_role('button',name='Editar').click()
   record('Editar','adminRegisterView')
   nav.locator('[data-admin-view=orders]').click()
   page.locator('#ordersList .order-card').first.wait_for()
   record('Pedidos','adminOrdersView')
   nav.locator('[data-admin-view=more]').click()
   record('Más','adminMoreView')
   if page.locator('#apCatalogDraftShortcut').count():
    nav.locator('[data-admin-view=products]').click()
    page.locator('#apCatalogDraftShortcut').click()
    page.locator('#apCatalogDrafts').wait_for()
    record('Diálogo borradores','apCatalogDrafts')
   ctx.close()
 browser.close()
