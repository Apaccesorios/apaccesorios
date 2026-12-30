
const SUPABASE_URL = 'https://edazffbsoslkwprogdiv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_5BYHRIsSwOUJ0mm_O6HLIw_qJPDg5r2';

const BUCKET_NAME = 'productos';

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  { auth: { persistSession: true, autoRefreshToken: true } }
);

// ==================================================
// OBTENER ENLACE SEGURO DE DOCUMENTOS DE CRÉDITO
// ==================================================

async function obtenerUrlDocumentoCredito(ruta) {
  if (!ruta) return null;

  const { data, error } = await supabaseClient.storage
    .from('documentos_credito')
    .createSignedUrl(ruta, 300);

  if (error) {
    console.error('Error abriendo documento:', error);
    return null;
  }

  return data.signedUrl;
}

// ==================================================
// ELEMENTOS PRINCIPALES
// ==================================================

const loginSection = document.getElementById('loginSection');
const registerSection = document.getElementById('registerSection');
const adminSection = document.getElementById('adminSection');
const customerSection = document.getElementById('customerSection');
const resetPasswordSection = document.getElementById('resetPasswordSection');
const resetPasswordMessage = document.getElementById('resetPasswordMessage');
const apSessionPanel = document.getElementById('apSessionPending');
let apSessionEpoch = 0;
let apSessionWaiting = false;
let apSessionJob = null;
let apExplicitLogout = false;
let apLogoutObserved = false;
let apRoleClosePending = false;


const loginForm = document.getElementById('loginForm');
const loginMessage = document.getElementById('loginMessage');
const registerForm = document.getElementById('registerForm');
const registerMessage = document.getElementById('registerMessage');
const registerBtn = document.getElementById('registerBtn');

const productForm = document.getElementById('productForm');
const productList = document.getElementById('productList');
const adminProductSearch = document.getElementById('adminProductSearch');
const clearAdminProductSearch = document.getElementById('clearAdminProductSearch');
const adminInventorySort = document.getElementById('adminInventorySort');
const adminInventoryStock = document.getElementById('adminInventoryStock');
const inventoryCollator = new Intl.Collator('es-CO',{sensitivity:'base',numeric:true});
let adminProductSearchTimer;

const productMessage = document.getElementById('productMessage');
const saveProductBtn = document.getElementById('saveProductBtn');
const customerName = document.getElementById('customerName');
const customerCatalog = document.getElementById('customerCatalog');
const customerMessage = document.getElementById('customerMessage');
const customerSearch = document.getElementById('customerSearch');
const customerCategory = document.getElementById('customerCategory');


const customerCatalogView = document.getElementById('customerCatalogView');
const customerOrdersView = document.getElementById('customerOrdersView');
const customerCreditsView = document.getElementById('customerCreditsView');
const customerAPeopleView = document.getElementById('customerAPeopleView');
const customerAPeopleTab = document.getElementById('customerAPeopleTab');
const customerCreditsContent = document.getElementById('customerCreditsContent');
const customerOrdersList = document.getElementById('customerOrdersList');
const customerOrdersMessage = document.getElementById('customerOrdersMessage');
const customerOrdersCount = document.getElementById('customerOrdersCount');

const toast = document.getElementById('toast');

// ==================================================
// VARIABLES GENERALES
// ==================================================

let customerProducts = [];
const AP_CATALOG_SNAPSHOT='ap-catalog-cover-v2';
let catalogOwner=null,catalogRequest=0,catalogMoreObserver=null,catalogLoadingMore=false,catalogPartial=false;
function cachedCatalog(owner){
  try{
    const data=JSON.parse(localStorage.getItem(AP_CATALOG_SNAPSHOT));
    if(data?.owner!==owner||!Number.isFinite(data.at)||data.at>Date.now()||
        Date.now()-data.at>5*60*1000||!Array.isArray(data.rows)||data.rows.length>1000)return null;
    return data.rows;
  }catch{return null;}
}
function saveCatalog(owner,rows){
  if(!owner||rows.length>1000)return;
  try{localStorage.setItem(AP_CATALOG_SNAPSHOT,JSON.stringify({owner,at:Date.now(),rows}));}catch{}
}
let adminProducts = [];
let adminInventoryLoad = null;
let adminInventoryState = 'loading';
let adminInventoryMoreObserver=null;
let adminInventoryEnsure=null;
let editingProductCategory = '';
let editingProductStock = null;
let adminCustomers = [];
let selectedAdminCategory = '';

let carrito = new Map();
const CART_PRODUCT_LIMIT=100, CART_QUANTITY_LIMIT=10000;
const cartIdPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let cartOwner=null,cartStorageKey=null,cartSession=0,cartReady=Promise.resolve();
let customerCreditRead=0,customerCreditPaintedRead=0,customerCreditConfirmed=null,customerCreditMotion=null;
let cartPending=new Map(),orderToFocus=null;
let cartHydration=null,cartReadDone=false,catalogLoadJob=null;
let catalogueCategoryNames=[],catalogueCategoryJob=null;
let apAuthRead=null;
const apCustomerIdReads=new Map();
function apReadAuthUser(){
  const generation=cartSession;
  if(apAuthRead?.generation===generation)return apAuthRead.promise;
  const entry={generation,promise:null};
  entry.promise=Promise.resolve().then(()=>supabaseClient.auth.getUser()).finally(()=>{
    if(apAuthRead===entry)apAuthRead=null;
  });
  apAuthRead=entry;
  return entry.promise;
}
function apReadCustomerId(userId){
  const key=cartSession+':'+userId;
  if(apCustomerIdReads.has(key))return apCustomerIdReads.get(key);
  const request=Promise.resolve().then(()=>supabaseClient.from('customers').select('id').eq('user_id',userId).single())
    .finally(()=>{if(apCustomerIdReads.get(key)===request)apCustomerIdReads.delete(key);});
  apCustomerIdReads.set(key,request);
  return request;
}
let enviandoPedido = false;
// Only a non-sensitive digest and request UUID are retained to make a network retry safe.
let directCreditAttempt=null;
async function directCreditRequestId(payload){
  const generation=cartSession;
  const storageKey=cartStorageKey?cartStorageKey+':credit-request':null;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)));
  const key=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  if(generation!==cartSession)throw new Error('Tu sesión cambió. Vuelve a revisar el pedido.');
  let attempt=directCreditAttempt;
  try{
    const stored=storageKey?JSON.parse(localStorage.getItem(storageKey)||'null'):null;
    if(stored&&typeof stored.key==='string'&&cartIdPattern.test(stored.id||''))attempt=stored;
  }catch{}
  if(!attempt||attempt.key!==key||!cartIdPattern.test(attempt.id||'')){
    attempt={key,id:crypto.randomUUID()};
    try{if(storageKey)localStorage.setItem(storageKey,JSON.stringify(attempt));}catch{}
  }
  directCreditAttempt=attempt;
  return attempt.id;
}
function clearDirectCreditAttempt(){
  directCreditAttempt=null;
  try{if(cartStorageKey)localStorage.removeItem(cartStorageKey+':credit-request');}catch{}
}


// Registered COD retains only opaque digests, a UUID and previously accepted
// amounts, scoped to the account's cart storage key. No addresses or names.
let codRefreshRequired=false;
function codStorageKey(){
  if(!cartStorageKey||!cartOwner)throw Error('No pudimos preparar la confirmación segura. Vuelve a abrir la app.');
  return cartStorageKey+':cod-request';
}
function readRegisteredCod(){
  let raw;try{raw=localStorage.getItem(codStorageKey());}catch{throw Error('No pudimos comprobar si existe una confirmación pendiente. Vuelve a abrir la app antes de confirmar.');}
  if(!raw)return null;
  const a=JSON.parse(raw);
  if(!a||!cartIdPattern.test(a.id)||!/^[a-f0-9]{64}$/.test(a.intent||'')||!/^[a-f0-9]{64}$/.test(a.cart||'')||
     !Number.isSafeInteger(a.gross)||!Number.isSafeInteger(a.net)||a.gross<=0||a.net<=0||a.net>a.gross||
     typeof a.coupon!=='boolean')throw Error('Hay una confirmación pendiente que no pudimos leer. Consulta Ayuda AP antes de hacer otro pedido.');
  return a;
}
async function codDigest(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
function codSortedProducts(rows){
  return rows.map(r=>({product_id:r.product_id.toLowerCase(),quantity:r.quantity}))
    .sort((a,b)=>a.product_id.localeCompare(b.product_id));
}
async function registeredCodIntent(products,delivery,recipient){
  const sorted=codSortedProducts(products);
  const destination={city:delivery.city,address:delivery.address,barrio:delivery.barrio,phone:delivery.phone,
    reference:delivery.reference||'',instructions:delivery.instructions||''};
  return {cart:await codDigest(sorted),intent:await codDigest([sorted,destination,recipient.mode,recipient.name||null]),
    products:sorted,delivery:destination};
}
async function reserveRegisteredCod(proposal,live){
  const key=codStorageKey();
  if(!Number.isSafeInteger(proposal.gross)||!Number.isSafeInteger(proposal.net)||proposal.gross<=0||proposal.net<=0||proposal.net>proposal.gross)throw Error('No pudimos comprobar el total del pedido.');
  const write=()=>{
    if(!live())throw Error('Tu sesión cambió.');
    const current=readRegisteredCod();
    if(current){
      if(current.intent!==proposal.intent||current.gross!==proposal.gross||current.net!==proposal.net||current.coupon!==proposal.coupon)
        throw Error('Hay otro pedido pendiente de confirmar. Revisa la confirmación anterior antes de continuar.');
      return current;
    }
    const attempt={id:crypto.randomUUID(),intent:proposal.intent,cart:proposal.cart,gross:proposal.gross,net:proposal.net,coupon:proposal.coupon};
    try{localStorage.setItem(key,JSON.stringify(attempt));}catch{throw Error('No pudimos guardar la confirmación segura. No se envió el pedido. Vuelve a abrir la app.');}
    if(readRegisteredCod()?.id!==attempt.id)throw Error('No pudimos guardar la confirmación segura. No envíes otro pedido.');
    return attempt;
  };
  return navigator.locks?.request?navigator.locks.request(key,write):write();
}
async function clearRegisteredCod(id){
  const key=codStorageKey();
  const remove=()=>{try{if(JSON.parse(localStorage.getItem(key))?.id===id)localStorage.removeItem(key);return JSON.parse(localStorage.getItem(key))?.id!==id;}catch{return false;}};
  return navigator.locks?.request?navigator.locks.request(key,remove):remove();
}
function showRegisteredCodRecovery(){
  const list=document.getElementById('cartItems');
  if(!list||!cartStorageKey)return;
  let box=document.getElementById('apRegisteredCodPending');
  if(!box){
    box=document.createElement('div');box.id='apRegisteredCodPending';box.className='metric';
    const text=document.createElement('p');text.className='muted';text.setAttribute('role','status');
    const button=document.createElement('button');button.type='button';button.className='secondary-btn';button.textContent='Consultar pedido anterior';
    button.addEventListener('click',()=>void recoverRegisteredCod());
    const abandon=document.createElement('button');abandon.type='button';abandon.className='secondary-btn';abandon.textContent='Resolver intento anterior';
    abandon.addEventListener('click',()=>void recoverRegisteredCod(true));
    box.append(text,button,abandon);list.before(box);
  }
  let attempt=null;
  try{attempt=readRegisteredCod();}catch{box.hidden=false;box.querySelector('p').textContent='No pudimos leer una confirmación pendiente. Consulta Ayuda AP antes de hacer otro pedido.';box.querySelectorAll('button').forEach(b=>b.disabled=true);return;}
  box.hidden=!attempt;
  const text=box.querySelector('p');
  if(attempt&&!text.textContent)text.textContent='Tienes un pedido contra entrega pendiente de confirmación. Consulta su estado antes de volver a comprar.';
  if(!attempt)text.textContent='';
  box.querySelectorAll('button').forEach(b=>b.disabled=enviandoPedido||!attempt);
}
async function checkRegisteredCodStatus(attempt,live){
  const result=await supabaseClient.rpc('ap_registered_cod_status',{p_request_id:attempt.id});
  if(!live())return null;
  if(result.error)throw result.error;
  if(result.data==null)return null;
  if(typeof result.data!=='string'||!cartIdPattern.test(result.data))throw Error('No pudimos comprobar la confirmación del pedido anterior.');
  return result.data;
}
// A rejection in this tab is not proof a parallel retry cannot commit.
// Tombstone the UUID atomically before releasing the local intent.
async function closeRejectedRegisteredCod(attempt,live){
  try{
    const result=await supabaseClient.rpc('ap_registered_cod_abandon',{p_request_id:attempt.id});
    if(!live())return 'inactive';
    if(result.error)return 'blocked';
    if(typeof result.data==='string'&&cartIdPattern.test(result.data)){
      await finishRecoveredCod(attempt,result.data,live);
      return 'recovered';
    }
    if(result.data!==null)return 'blocked';
    return await clearRegisteredCod(attempt.id)?'closed':'blocked';
  }catch{return 'blocked';}
}
async function finishRecoveredCod(attempt,saleId,live){
  const currentRows=new Map(cartPending);
  for(const [id,item] of carrito)currentRows.set(id,item.quantity);
  const hash=await codDigest(codSortedProducts([...currentRows].map(([product_id,quantity])=>({product_id,quantity}))));
  if(!live())return;
  const cleared=await clearRegisteredCod(attempt.id);
  if(!live())return;
  if(hash===attempt.cart){carrito.clear();cartPending.clear();storeCustomerCart();}
  volverAlCarrito();cerrarCarrito();renderizarCarrito();
  showCustomerOrderResult(saleId,false);
  const notice=document.querySelector('#customerOrderResult [role=status]');
  if(hash!==attempt.cart&&notice)notice.textContent+=' Tu carrito actual se conservó; revísalo antes de hacer otra compra.';
  if(!cleared&&notice)notice.textContent+=' No pudimos cerrar el registro local. Consulta el mismo intento antes de otra compra.';
}
async function recoverRegisteredCod(abandon=false){
  if(enviandoPedido||customerSection?.hidden)return;
  const session=cartSession,owner=cartOwner,live=()=>session===cartSession&&owner===cartOwner&&!customerSection?.hidden;
  const box=document.getElementById('apRegisteredCodPending'),text=box?.querySelector('p');
  if(!box||!text)return;
  if(abandon&&!confirm('¿Quieres resolver y cerrar el intento anterior? Si el pedido ya se registró, te mostraremos ese pedido; si no, ese intento quedará cerrado y podrás hacer uno nuevo.'))return;
  try{
    enviandoPedido=true;box.querySelectorAll('button').forEach(b=>b.disabled=true);
    await cartReady;if(!live())return;
    const attempt=readRegisteredCod();if(!attempt)return;
    text.textContent='Comprobando tu pedido anterior…';
    const {data,error}=await supabaseClient.auth.getSession();
    if(!live())return;
    if(error||data?.session?.user?.id!==owner)throw Error('Vuelve a iniciar sesión.');
    const result=abandon?await supabaseClient.rpc('ap_registered_cod_abandon',{p_request_id:attempt.id}):null;
    if(!live())return;
    if(result?.error)throw result.error;
    const saleId=abandon?result.data:await checkRegisteredCodStatus(attempt,live);
    if(!live())return;
    if(typeof saleId==='string'&&cartIdPattern.test(saleId)){await finishRecoveredCod(attempt,saleId,live);return;}
    if(abandon&&saleId===null){const cleared=await clearRegisteredCod(attempt.id);if(!live())return;if(cleared)notify('Intento anterior cerrado. Puedes revisar tu carrito.');else text.textContent='El intento está cerrado, pero no pudimos quitar su registro local. Reintenta la consulta.';return;}
    text.textContent='Aún no podemos confirmar el pedido anterior. Reintenta con los mismos productos y datos de entrega, o consulta Ayuda AP antes de comprar otra vez.';
  }catch{if(live())text.textContent='No pudimos comprobar el pedido anterior. No envíes otro diferente hasta resolverlo. Intenta nuevamente.';}
  finally{if(live()){enviandoPedido=false;renderizarCarrito();}}
}
async function refreshRegisteredCodQuote(live){
  const ids=[...carrito.keys()];
  const rows=[];
  try{
    for(let i=0;i<ids.length;i+=30){
      const part=ids.slice(i,i+30);
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue',{p_ids:part});
      if(!live())return false;
      if(error||!Array.isArray(data))return false;
      rows.push(...data.filter(p=>part.includes(p.id)&&Number(p.sale_price)>0&&Number.isFinite(Number(p.sale_price))));
    }
    const balance=await supabaseClient.rpc('ap_referrals_checkout_balance');
    if(!live()||balance.error)return false;
    const available=Number(balance.data?.coupons)-Number(balance.data?.reserved);
    if(!Number.isInteger(available))return false;
    const current=new Map(rows.map(p=>[p.id,p]));
    if(ids.some(id=>!current.has(id)))return false;
    for(const [id,item] of carrito)item.product={...item.product,...current.get(id)};
    bonoCheckout.available=Math.max(0,available);
    if(!bonoCheckout.available)bonoCheckout.use=false;
    codRefreshRequired=false;
    renderizarCarrito();actualizarResumenCheckout();
    return true;
  }catch{return false;}
}

function clearCustomerCartSession(){
  if(cartOwner||catalogOwner){++catalogRequest;catalogOwner=null;catalogMoreObserver?.disconnect();catalogMoreObserver=null;}
  ++cartSession;
  cartHydration=null;cartReadDone=false;catalogLoadJob=null;catalogueCategoryNames=[];catalogueCategoryJob=null;
  customerCreditPaintedRead=++customerCreditRead;customerCreditConfirmed=null;stopCustomerCreditMotion();
  window.apTransfer?.reset();
  directCreditAttempt=null;codRefreshRequired=false;cartOwner=null;cartStorageKey=null;cartReady=Promise.resolve();
  cartPending.clear();carrito.clear();orderToFocus=null;
  customerOrders=[];cargandoPedidosCliente=false;
  customerOrdersList?.replaceChildren();
  document.getElementById('customerOrderResult')?.remove();
  document.getElementById('cartItems')?.replaceChildren();
  document.getElementById('cartFloatingCount')?.replaceChildren();
  const cartButton=document.getElementById('customerCartFab');if(cartButton)cartButton.hidden=true;
  ++checkoutShippingGeneration;++checkoutPaymentRender;
  checkoutAbierto=false;enviandoPedido=false;
  medioPagoSeleccionado='';modalidadContadoSeleccionada='';frecuenciaSeleccionada='';tipoPagoSeleccionado='contado';
  comprobanteCompraSeleccionado=null;
  resetCheckoutDeliveryInputs();
  window.apShipping?.reset();
  // These nodes can contain draft addresses or an object URL for a proof.
  document.getElementById('customerCartModal')?.remove();
  document.getElementById('customerCartFab')?.remove();
  document.getElementById('customerCartStyles')?.remove();
  bonoCheckout={available:0,use:false,credit:null};
}
function prepareCustomerCart(owner){
  owner=cartIdPattern.test(owner||'')?owner:null;
  if(cartOwner===owner)return;
  clearCustomerCartSession();
  cartOwner=owner;
  if(!owner)return;
  const generation=cartSession;
  cartReady=(async()=>{
    try{
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('ap-cart-v1:'+owner));
      if(generation!==cartSession||owner!==cartOwner)return;
      const encoded=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
      cartStorageKey='ap-cart-v1:'+encoded;
      const raw=localStorage.getItem(cartStorageKey);
      if(!raw||raw.length>12000)return;
      const lines=JSON.parse(raw);
      if(!Array.isArray(lines))return;
      for(const line of lines.slice(0,CART_PRODUCT_LIMIT)){
        if(Array.isArray(line)&&line.length===2&&typeof line[0]==='string'&&cartIdPattern.test(line[0])
          &&Number.isSafeInteger(line[1])&&line[1]>0&&line[1]<=CART_QUANTITY_LIMIT)cartPending.set(line[0],line[1]);
      }
    }catch{/* Private mode or unavailable storage cannot affect checkout. */}
  })();
}
function hydrateCustomerCart(){
  if(cartHydration)return cartHydration;
  const generation=cartSession,owner=cartOwner;
  const live=()=>generation===cartSession&&owner===cartOwner&&!customerSection?.hidden;
  const job=(async()=>{
    await cartReady;
    if(!live())return;
    cartReadDone=true;
    renderizarCarrito();
    const ids=[...cartPending.keys()];
    if(!ids.length)return;
    try{
      const rows=[];
      for(let offset=0;offset<ids.length;offset+=30){
        const group=ids.slice(offset,offset+30);
        const {data,error}=await supabaseClient.rpc('ap_public_catalogue',{p_ids:group});
        if(!live())return;
        if(error||!Array.isArray(data))throw Error('No se pudo verificar el carrito.');
        rows.push(...data.filter(p=>group.includes(p?.id)&&Number.isFinite(Number(p.sale_price))&&Number(p.sale_price)>0));
      }
      if(!live())return;
      const present=new Set(rows.map(p=>p.id));
      // Resolve only the requested, still-pending items. A new product or a change
      // made during this request must never be removed by a stale response.
      reconcileCustomerCart(rows.filter(p=>cartPending.has(p.id)));
      for(const id of ids)if(!present.has(id)&&cartPending.has(id))cartPending.delete(id);
      storeCustomerCart();renderizarCarrito();
    }catch{
      if(live())renderizarCarrito();
    }
  })().finally(()=>{if(cartHydration===job)cartHydration=null;});
  cartHydration=job;
  return job;
}
function storeCustomerCart(){
  if(!cartStorageKey||!cartOwner||customerSection?.hidden)return;
  try{
    const lines=new Map(cartPending);
    for(const [id,item] of carrito)if(cartIdPattern.test(id))lines.set(id,item.quantity);
    if(lines.size)localStorage.setItem(cartStorageKey,JSON.stringify(Array.from(lines).slice(0,CART_PRODUCT_LIMIT)));
    else localStorage.removeItem(cartStorageKey);
  }catch{/* Checkout keeps the current cart in memory. */}
}
function reconcileCustomerCart(products,complete=false){
  const byId=new Map(products.map(product=>[product.id,product]));
  for(const [id,item] of carrito){
    if(byId.has(id))item.product=byId.get(id);
    else if(complete)carrito.delete(id);
  }
  for(const [id,quantity] of cartPending){
    if(byId.has(id)){
      if(!carrito.has(id))carrito.set(id,{product:byId.get(id),quantity});
      cartPending.delete(id);
    }else if(complete)cartPending.delete(id);
  }
  if(complete)storeCustomerCart();
}
// Order-only visual feedback; does not modify an order or schedule network work.
window.apOrderMicro = (()=>{
  const states=['pending','confirmed','preparing','shipped','delivered'];
  const recognised=value=>states.includes(value)||value==='cancelled';
  const visible=node=>{
    if(!node?.isConnected||document.hidden||node.closest('[hidden]')||matchMedia('(prefers-reduced-motion: reduce)').matches)return false;
    // An order behind a modal is not a visible status cue.
    if([...document.querySelectorAll('dialog[open]')].some(dialog=>!dialog.contains(node)))return false;
    const rect=node.getBoundingClientRect();
    if(!rect.width||!rect.height||rect.bottom<=0||rect.top>=innerHeight||rect.right<=0||rect.left>=innerWidth)return false;
    const d=node.closest('dialog');
    if(d){
      if(!d.open)return false;
      const clip=d.getBoundingClientRect();
      if(rect.bottom<=clip.top||rect.top>=clip.bottom)return false;
    }
    return true;
  };
  function tracker(){
    const seen=new Map();
    return {clear:()=>seen.clear(),observe(key,status){
      if(typeof key!=='string'||!recognised(status))return false;
      const before=seen.get(key);
      if(!before){
        if(seen.size>=2000)seen.delete(seen.keys().next().value);
        seen.set(key,status);return false;
      }
      if(before===status||['delivered','cancelled'].includes(before))return false;
      if(status==='cancelled'||states.indexOf(status)>states.indexOf(before)){
        seen.set(key,status);return true;
      }
      // An out-of-order older read cannot re-arm a later pulse.
      return false;
    }};
  }
  const expansions=new WeakMap();
  function expand(node){
    if(!visible(node)||typeof node.animate!=='function')return;
    expansions.get(node)?.cancel();
    const effect=node.animate([{opacity:.82,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],
      {duration:150,easing:'ease-out'});
    expansions.set(node,effect);
  }
  function bind(details,content){
    let last=details.open;
    details.addEventListener('toggle',()=>{
      if(last===details.open)return;
      last=details.open;
      if(last)expand(content);else expansions.get(content)?.cancel();
    });
  }
  function pulse(node){
    if(!visible(node))return;
    if(node.classList.contains('ap-order-status-flash'))return;
    const clear=()=>{node.classList.remove('ap-order-status-flash');node.removeEventListener('animationend',clear);node.removeEventListener('animationcancel',clear);};
    node.addEventListener('animationend',clear);
    node.addEventListener('animationcancel',clear);
    node.classList.add('ap-order-status-flash');
  }
  return {tracker,visible,expand,bind,pulse};
})();
const customerOrderMicro=window.apOrderMicro.tracker();
let customerOrderMicroSession=null;
function abrirDetallePedidoCliente(card,block='nearest'){
  if(!card)return;
  const fold=card.querySelector('.ap-order-fold');
  if(fold)fold.open=true;
  (fold?.querySelector('summary')||card).focus({preventScroll:true});
  card.scrollIntoView({block});
}
function focusNewCustomerOrder(){
  if(!orderToFocus||customerSection?.hidden||customerOrdersView?.hidden)return;
  const card=customerOrdersList?.querySelector(`[data-ap-customer-order="${orderToFocus}"]`);
  if(!card)return;
  orderToFocus=null;
  abrirDetallePedidoCliente(card);
  window.apCustomerInbox?.onOrderFocused(card);
}
function showCustomerOrderResult(id,directCredit=false){
  document.getElementById('customerOrderResult')?.remove();
  if(typeof id!=='string'||!cartIdPattern.test(id)||!customerCatalogView||customerSection?.hidden)return;
  const result=document.createElement('section');
  result.id='customerOrderResult';result.className='metric';
  const header=document.createElement('div');header.className='ap-order-motion-title';
  const mark=document.createElement('span');mark.className='ap-order-motion-mark';mark.setAttribute('aria-hidden','true');mark.textContent='✓';
  const title=document.createElement('strong');title.textContent=directCredit?'Solicitud recibida · Pendiente de aprobación':'Pedido recibido';
  header.append(mark,title);
  const notice=document.createElement('p');notice.setAttribute('role','status');
  const reference='Pedido #'+id.slice(0,8)+'. ';
  notice.textContent=reference+(directCredit?'Solicitud de compra a crédito enviada. AP la revisará manualmente; todavía no tienes una deuda por este pedido.':'Pendiente de confirmación. Ya puedes consultar su estado.');
  const view=document.createElement('button');view.type='button';view.className='secondary-btn';view.textContent='Ver pedido';
  const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='secondary-btn';dismiss.textContent='Cerrar aviso';
  view.addEventListener('click',()=>{
    orderToFocus=typeof id==='string'&&cartIdPattern.test(id)?id:null;
    mostrarVistaCliente('orders');
    focusNewCustomerOrder();
    if(orderToFocus)customerOrdersView?.querySelector('h2')?.scrollIntoView({block:'nearest'});
  });
  dismiss.addEventListener('click',()=>result.remove());
  const actions=document.createElement('div');actions.className='ap-profile-buttons';actions.append(view,dismiss);
  result.append(header,notice,actions);customerCatalogView.before(result);
  view.focus({preventScroll:true});
  result.scrollIntoView({block:'nearest'});
}


let adminOrders = [];
let excludedShippedOrders = new Set();
let shipRemovalReady = false;
let filtroPedidosAdmin = 'pending';
let cargandoPedidos = false;
let procesandoPedido = false;

let customerOrders = [];
let cargandoPedidosCliente = false;

let cargandoCreditosCliente = false;

let mediosPagoDisponibles = [];
let tipoPagoSeleccionado = 'contado';
let medioPagoSeleccionado = '';
let modalidadContadoSeleccionada = '';
let comprobanteCompraSeleccionado = null;
let frecuenciaSeleccionada = '';
let checkoutAbierto = false;
let checkoutShippingGeneration = 0;
let checkoutPaymentRender = 0;

// ==================================================
// NAVEGACIÓN ADMINISTRATIVA
// ==================================================


const adminViews = {
  home: document.getElementById('adminHomeView'),
  products: document.getElementById('adminProductsView'),
  register: document.getElementById('adminRegisterView'),
  orders: document.getElementById('adminOrdersView'),
  customers: document.getElementById('adminCustomersView'),
  more: document.getElementById('adminMoreView'),
  credits: document.getElementById('adminCreditsView'),
  stats: document.getElementById('adminStatsView'),
  payments: document.getElementById('adminPaymentsView'),
  apeople: document.getElementById('adminAPeopleView')
};


// ==================================================
// MENSAJES
// ==================================================

function notify(message) {
  if (!toast) return;

  toast.textContent = message;
  toast.classList.add('show');

  setTimeout(() => toast.classList.remove('show'), 3000);
}

// ==================================================
// FORMATO DE DINERO
// ==================================================

const moneyFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency', currency: 'COP', maximumFractionDigits: 0
});
function money(value) { return moneyFormatter.format(Number(value) || 0); }

// ==================================================
// FORMATO DE FECHA
// ==================================================

const apDateFormatter = new Intl.DateTimeFormat('es-CO', {dateStyle:'medium',timeStyle:'short'});
function formatoFecha(fecha) {
  if (!fecha) return 'Fecha no disponible';

  const date = new Date(fecha);

  if (Number.isNaN(date.getTime())) {
    return 'Fecha no disponible';
  }

  return apDateFormatter.format(date);
}

// ==================================================
// ESTADOS DE PEDIDOS
// ==================================================

const etiquetasEstadoPedido = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  preparing: 'En proceso de envío',
  shipped: 'Despachado',
  delivered: 'Entregado',
  cancelled: 'Cancelado'
};

// El administrador no puede marcar un pedido como entregado.
// La entrega debe ser confirmada por el cliente.

const siguientesEstadosPedido = {
  pending: ['confirmed'],
  confirmed: ['preparing'],
  preparing: ['shipped'],
  shipped: [],
  delivered: [],
  cancelled: []
};

// ==================================================
// ESTILOS ADICIONALES DEL CLIENTE
// ==================================================

function instalarEstilosPedidosCliente() {
  if (document.getElementById('customerOrdersStyles')) return;

  const style = document.createElement('style');
  style.id = 'customerOrdersStyles';

  style.textContent = `
    .customer-tabs {
      display: flex;
      gap: 10px;
      margin: 20px 0;
      padding: 5px;
      border-radius: 14px;
      background: var(--card, #171717);
    }

    .customer-tab {
      flex: 1;
      border: 0;
      border-radius: 10px;
      padding: 13px 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }

    .customer-tab.active {
      background: var(--accent, #e5b52b);
      color: #111;
    }

    .customer-tab span {
      margin-right: 6px;
    }

    .customer-view {
      width: 100%;
    }

    .customer-order-card {
      margin: 14px 0;
      padding: 18px;
      border: 1px solid var(--border, #333);
      border-radius: 16px;
      background: var(--card, #171717);
    }

    .ap-order-fold > summary {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: .45rem .75rem;
      list-style: none;
      cursor: pointer;
      min-height: 48px;
      border-radius: 7px;
    }

    .ap-order-fold > summary::-webkit-details-marker { display: none; }
    .ap-order-fold > summary:focus-visible {
      outline: 2px solid currentColor;
      outline-offset: 4px;
    }
    .ap-order-summary-main { display: grid; gap: .28rem; min-width: 0; }
    .ap-order-summary-title { font-weight: 800; color: var(--gold2); }
    .ap-order-summary-status { color: var(--text); font-size: .9em; }
    .ap-order-summary-total { font-weight: 800; white-space: nowrap; }
    .ap-order-summary-cta {
      grid-column: 1 / -1;
      color: var(--muted);
      font-size: .85em;
    }
    .ap-order-summary-cta::after {
      content: '';
      display: inline-block;
      margin: 0 0 .14em .5em;
      width: .42em;
      height: .42em;
      border: solid currentColor;
      border-width: 0 1.5px 1.5px 0;
      transform: rotate(45deg);
    }
    .ap-order-fold[open] .ap-order-summary-cta::after { transform: rotate(225deg); }
    .ap-order-fold[open] .ap-order-show,
    .ap-order-fold:not([open]) .ap-order-hide { display: none; }
    .ap-order-details { border-top: 1px solid var(--line); margin-top: 12px; padding-top: 3px; }

    .customer-order-card h3 {
      margin: 0 0 10px;
    }

    .customer-order-status {
      margin: 12px 0;
      font-weight: 800;
    }

    .customer-order-progress {
      display: flex;
      justify-content: space-between;
      gap: 5px;
      margin: 22px 0;
    }

    .customer-order-step {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 7px;
      text-align: center;
      opacity: .45;
    }

    .customer-order-step.completed {
      opacity: 1;
    }

    .customer-order-circle {
      display: grid;
      place-items: center;
      width: 29px;
      height: 29px;
      border: 2px solid currentColor;
      border-radius: 50%;
      font-size: 12px;
      font-weight: 800;
    }

    .customer-order-step.current .customer-order-circle {
      background: var(--accent, #e5b52b);
      border-color: var(--accent, #e5b52b);
      color: #111;
    }

    .customer-order-step small {
      font-size: 10px;
      line-height: 1.3;
    }

    .customer-order-cancelled {
      padding: 12px;
      border-radius: 10px;
      background: rgba(214, 173, 85, .12);
      color: var(--gold2, #f1d58c);
      font-weight: 700;
    }

    .customer-order-items {
      margin: 10px 0;
    }

    .customer-order-items p {
      padding: 8px 0;
      border-bottom: 1px solid var(--border, #333);
      font-size: 14px;
    }

    .customer-order-total {
      display: block;
      margin-top: 14px;
      font-size: 18px;
    }

    .customer-delivery-confirm {
      width: 100%;
      margin-top: 15px;
      padding: 14px;
      border: 0;
      border-radius: 12px;
      background: var(--accent, #e5b52b);
      color: #111;
      font-weight: 800;
      cursor: pointer;
    }

    .customer-delivery-confirm:disabled {
      opacity: .6;
      cursor: wait;
    }

    @media (max-width: 420px) {
      .customer-order-progress {
        gap: 2px;
      }

      .customer-order-step small {
        font-size: 9px;
      }

      .customer-order-circle {
        width: 25px;
        height: 25px;
      }
    }
  `;

  document.head.appendChild(style);
}

// ==================================================
// ESTILOS DEL CHECKOUT
// ==================================================

function instalarEstilosCheckout() {
  if (document.getElementById('checkoutStyles')) return;

  const style = document.createElement('style');
  style.id = 'checkoutStyles';

  style.textContent = `
    #checkoutArea {
      margin-top: 18px;
      padding: 18px;
      border: 1px solid var(--border, #444);
      border-radius: 15px;
      background: var(--card, #171717);
    }

    #checkoutArea h3 {
      margin-top: 0;
    }

    .checkout-option {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 14px;
      margin: 10px 0;
      border: 1px solid var(--border, #444);
      border-radius: 12px;
      cursor: pointer;
    }

    .checkout-option:has(input:checked) {
      border-color: var(--accent, #e5b52b);
      background: rgba(229, 181, 43, .08);
    }

    .checkout-option input {
      margin-top: 4px;
      accent-color: var(--accent, #e5b52b);
    }

    .checkout-option strong {
      display: block;
      margin-bottom: 4px;
    }

    .checkout-option small {
      display: block;
      opacity: .8;
      line-height: 1.4;
    }

    .checkout-field {
      margin: 15px 0;
    }

    .checkout-field label {
      display: block;
      margin-bottom: 8px;
      font-weight: 700;
    }

    .checkout-field select {
      width: 100%;
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--border, #444);
      background: var(--card, #171717);
      color: inherit;
      font: inherit;
    }

    .checkout-payment-detail {
      margin-top: 12px;
      padding: 14px;
      border-radius: 10px;
      background: rgba(229, 181, 43, .08);
      line-height: 1.6;
      overflow-wrap: anywhere;
    }

    .checkout-summary {
      margin: 18px 0;
      padding: 14px;
      border-radius: 12px;
      background: rgba(229, 181, 43, .08);
    }

    .checkout-summary strong {
      display: block;
      margin-top: 8px;
      font-size: 19px;
    }

    .checkout-actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-top: 16px;
    }

    .checkout-actions button {
      width: 100%;
      padding: 14px;
      border: 0;
      border-radius: 11px;
      font: inherit;
      font-weight: 800;
      cursor: pointer;
    }

    #checkoutSubmitBtn {
      background: var(--accent, #e5b52b);
      color: #111;
    }

    .checkout-back-actions {
      margin-top: 12px;
    }

    #checkoutBackBtn {
      width: 100%;
      min-height: 44px;
      padding: 12px 14px;
      box-sizing: border-box;
      background: var(--panel, var(--bg));
      color: var(--text);
      border: 1px solid var(--line, var(--border));
      border-radius: 11px;
      font: inherit;
      font-weight: 800;
      cursor: pointer;
    }

    .checkout-message {
      margin-top: 12px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }
  `;

  document.head.appendChild(style);
}

// ==================================================
// OCULTAR PANTALLAS GENERALES
// ==================================================

function ocultarTodasLasPantallas() {
  stopCustomerCreditMotion();
  apAuthRead=null;apCustomerIdReads.clear();
  window.apCustomerDirectory?.reset();
  window.apPosventa?.reset();
  window.apCustomerInbox?.reset();
  window.apAdminStats?.reset();
  window.apCreditPayments?.stop();
  apSessionWaiting = false;
  if (apSessionPanel) apSessionPanel.hidden = true;
  if (loginSection) loginSection.hidden = true;
  if (registerSection) registerSection.hidden = true;
  if (adminSection) adminSection.hidden = true;
  if (customerSection) customerSection.hidden = true;
  if (resetPasswordSection) resetPasswordSection.hidden = true;
}

function showLogin(message = '', catalogueFirst = false) {
  window.apBack?.before();
  if(cartOwner||catalogOwner)clearCustomerCartSession();
  ocultarTodasLasPantallas();
  const catalogue = document.getElementById('apPublicCatalog');
  const authPanel = document.getElementById('apPublicAuthPanel');
  const useCatalogue = catalogueFirst && !!catalogue && !!authPanel;
  if (catalogue) catalogue.hidden = !useCatalogue;
  if (authPanel) authPanel.hidden = useCatalogue;
  const notice = document.getElementById('apPublicHomeNotice');
  if (notice) { notice.textContent = useCatalogue ? message : ''; notice.hidden = !notice.textContent; }
  if (loginSection) loginSection.hidden = false;
  if (loginMessage) loginMessage.textContent = useCatalogue ? '' : message;
  if (useCatalogue) { window.apPremium?.guestHome(); window.scrollTo(0, 0); }
}

function mostrarSesionPendiente(message = 'No pudimos verificar tu sesión. Revisa la conexión y vuelve a intentar; no necesitas ingresar tu contraseña otra vez.') {
  window.apBack?.before();
  ocultarTodasLasPantallas();
  apSessionWaiting = true;
  if (apSessionPanel) {
    apSessionPanel.hidden = false;
    apSessionPanel.querySelector('[role=status]').textContent = message;
  }
}

// Supabase conserva y renueva el token en el dispositivo. Un fallo de red o
// del perfil no prueba que el servidor haya revocado el acceso.
function sesionTerminada(error) {
  return error?.name === 'AuthSessionMissingError' ||
    ['session_not_found','session_expired','refresh_token_not_found',
     'refresh_token_already_used','invalid_refresh_token','user_not_found'].includes(error?.code);
}

function showRegister() {
  window.apBack?.before();
  ocultarTodasLasPantallas();
  if(registerSection)registerSection.hidden=false;
  if(registerMessage)registerMessage.textContent='';
  const intro=document.getElementById('apCreditIntro');
  if(intro)intro.hidden=false;
  if(registerForm)registerForm.hidden=!!intro;
  requestAnimationFrame(()=>{
    if(!registerSection?.hidden)document.getElementById('apCreditIntroTitle')?.focus({preventScroll:true});
  });
}

document.getElementById('apCreditContinue')?.addEventListener('click',()=>{
  const intro=document.getElementById('apCreditIntro');
  if(!intro||!registerForm||registerSection?.hidden)return;
  window.apBack?.before();
  intro.hidden=true;
  registerForm.hidden=false;
  document.getElementById('registerName')?.focus();
});

function showResetPassword() {
  window.apBack?.before();
  ocultarTodasLasPantallas();
  if (resetPasswordSection) resetPasswordSection.hidden = false;
  if (resetPasswordMessage) resetPasswordMessage.textContent = '';
}

// ==================================================
// NAVEGACIÓN ADMINISTRATIVA
// ==================================================

function mostrarVistaAdmin(nombre) {
  window.apBack?.before();
  if (!adminViews[nombre]) return;

  Object.entries(adminViews).forEach(([key, section]) => {
    if (section) section.hidden = key !== nombre;
  });

  document.querySelectorAll('[data-admin-view]').forEach(button => {
    button.classList.toggle(
      'active',
      button.dataset.adminView === nombre
    );
  });

  if (nombre === 'products') {
    if (adminInventoryState === 'ready') {
      cargarCategoriasAdmin();
      mostrarProductosAdmin();
    }
    void cargarProductos();
  }
  if (nombre === 'orders') cargarPedidos();
  const customersLoad=nombre==='customers'?cargarClientes():undefined;
  if (nombre === 'credits') cargarSolicitudesCreditoAdmin();
  if (nombre === 'stats') window.apAdminStats?.open();
  else window.apAdminStats?.reset();
  if (nombre === 'payments') window.apCreditPayments?.admin();

  if (nombre === 'apeople') {
    mostrarVistaAPeopleAdmin('feed');
  }

  if (nombre === 'register') {
    if (adminInventoryState !== 'ready') void cargarProductos();
    document.getElementById('productName')?.focus({preventScroll:true});
  }
  return customersLoad;
}

function showAdmin(profile) {
  if(cartOwner||catalogOwner)clearCustomerCartSession();
  ocultarTodasLasPantallas();
  const fullName = typeof profile?.full_name === 'string' ? profile.full_name.trim() : '';
  const nameKey = catalogText(fullName);
  // AP's owner account uses the legacy display name "Administrador".
  // This is only a greeting; the profile role remains the access check.
  const owner = nameKey === 'administrador' || /^(carlos )?andres perez(?: cortez)?$/.test(nameKey);
  const firstName = owner ? 'Andrés' : fullName.split(/\s+/)[0].slice(0,60);
  const greeting = document.getElementById('apAdminGreeting');
  const welcome = document.getElementById('apAdminWelcome');
  if (greeting) greeting.textContent = firstName ? '¡Hola, ' + firstName + '!' : '¡Hola!';
  if (welcome) welcome.textContent = owner
    ? 'Bienvenido a tu empresa. Revisemos cómo va tu negocio.'
    : 'Qué bueno tenerte de vuelta en AP Accesorios.';
  if (adminSection) adminSection.hidden = false;

  const connStatus = document.getElementById('connectionStatus');
  if (connStatus) connStatus.textContent = 'Conectada';

  mostrarVistaAdmin('home');
  cargarProductos();
}

document.querySelectorAll('[data-admin-view]').forEach(button => {
  button.addEventListener('click', () => {
    mostrarVistaAdmin(button.dataset.adminView);
  });
});

document.querySelectorAll('[data-admin-go]').forEach(button => {
  button.addEventListener('click', () => {
    mostrarVistaAdmin(button.dataset.adminGo);
  });
});

// ==================================================
// ABRIR FICHA DE CLIENTE
// ==================================================

document.getElementById('adminCustomersList')
  ?.addEventListener('click', event => {
    const button = event.target.closest('[data-customer-detail]');
    if (!button) return;

    abrirFichaCliente(button.dataset.customerDetail);
  });

// ==================================================
// SOLICITUDES DE CRÉDITO - ADMINISTRADOR
// ==================================================

const AP_INITIAL_CREDIT_MINIMUM = 200000;

let creditFoldersSelected = 'pending';
let creditFoldersData = null;
let creditFoldersLoad = 0;
let creditFoldersRender = 0;
let creditFoldersError = '';

async function cargarSolicitudesCreditoAdmin() {
  const request = ++creditFoldersLoad;
  creditFoldersData = null;
  creditFoldersError = '';
  void mostrarCarpetaCreditoAdmin();
  try {
    const { data, error } = await supabaseClient
      .from('credit_applications')
      .select(`
        id,
        customer_id,
        requested_limit,
        approved_limit,
        status,
        document_front_path,
        document_back_path,
        selfie_path,
        customer_observations,
        admin_observations,
        created_at,
        customers (
          full_name,
          cedula,
          phone,
          email,
          address,
          city,
          barrio
        )
      `)
      .order('created_at', { ascending: false });

    if (error) throw error;
    if (request !== creditFoldersLoad) return;
    creditFoldersData = data || [];
    await mostrarCarpetaCreditoAdmin();
  } catch (error) {
    if (request !== creditFoldersLoad) return;
    console.error('Error cargando solicitudes de crédito:', error);
    creditFoldersError = error.message || 'Revisa tu conexión.';
    await mostrarCarpetaCreditoAdmin();
  }
}

function estadoCarpetaCreditoAdmin(status) {
  return status === 'canceled' ? 'cancelled' : status;
}

async function mostrarCarpetaCreditoAdmin() {
  const contenedor = document.getElementById('adminCreditApplications');
  const folders = document.getElementById('adminCreditFolders');
  if (!contenedor || !folders || adminSection?.hidden || adminViews.credits?.hidden) return;

  const render = ++creditFoldersRender;
  const filtro = creditFoldersSelected;
  const registros = creditFoldersData || [];
  const counts = new Map();
  for (const record of registros) {
    const status = estadoCarpetaCreditoAdmin(record.status);
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }

  let titulo = 'Todas las solicitudes';
  for (const button of folders.querySelectorAll('[data-credit-folder]')) {
    const value = button.dataset.creditFolder;
    const count = counts.get(value) || 0;
    const selected = filtro === value;
    button.setAttribute('aria-pressed', String(selected));
    const badge = button.querySelector('[data-credit-folder-count]');
    badge.textContent = creditFoldersData ? String(count) : '–';
    badge.setAttribute('aria-label', creditFoldersData ? count + (count === 1 ? ' solicitud' : ' solicitudes') : 'Sin consultar');
    if (selected) titulo = button.querySelector('[data-credit-folder-label]').textContent;
  }
  document.getElementById('adminCreditFolderTitle').textContent = titulo;
  document.getElementById('adminCreditShowAll').setAttribute('aria-pressed', String(!filtro));

  const totalLabel = document.getElementById('adminCreditFolderCount');
  if (creditFoldersError) {
    totalLabel.textContent = 'No se pudo consultar el total.';
    contenedor.innerHTML = '<p class="message">No fue posible cargar las solicitudes: '+escapeHTML(creditFoldersError)+'</p>';
    return;
  }
  if (!creditFoldersData) {
    totalLabel.textContent = 'Consultando solicitudes...';
    contenedor.replaceChildren();
    return;
  }

  const visibles = registros.filter(record => !filtro || estadoCarpetaCreditoAdmin(record.status) === filtro);
  totalLabel.textContent = visibles.length + (visibles.length === 1 ? ' solicitud' : ' solicitudes');
  if (!visibles.length) {
    const message = document.createElement('p');
    message.className = 'customer-empty';
    message.textContent = filtro === 'cancelled'
      ? 'No hay solicitudes canceladas. Las rechazadas están en su propia carpeta.'
      : filtro ? 'No hay solicitudes en esta carpeta.' : 'No hay solicitudes de crédito registradas.';
    contenedor.replaceChildren(message);
    return;
  }

  contenedor.innerHTML = '<p class="muted">Abriendo solicitudes...</p>';
  try {
    const fichas = await Promise.all(visibles.map(async solicitud => {
      const cliente = solicitud.customers || {};

      const [fotoFrontal, fotoPosterior, fotoSelfie] = await Promise.all([
        obtenerUrlDocumentoCredito(solicitud.document_front_path),
        obtenerUrlDocumentoCredito(solicitud.document_back_path),
        obtenerUrlDocumentoCredito(solicitud.selfie_path)
      ]);

      const puedeRevisar = [
        'pending',
        'correction_required'
      ].includes(solicitud.status);

      const estados = {
        pending: 'Pendiente de revisión',
        approved: 'Aprobada',
        rejected: 'Rechazada',
        correction_required: 'Correcciones solicitadas',
        cancelled: 'Cancelada',
        canceled: 'Cancelada'
      };

      return `
        <article class="customer-detail-section credit-application-card" data-ap-document-application="${escapeHTML(solicitud.id)}">

          <h3>${escapeHTML(cliente.full_name || 'Cliente sin nombre')}</h3>

          <p><strong>Cédula:</strong> ${escapeHTML(cliente.cedula || 'No registrada')}</p>
          <p><strong>Teléfono:</strong> ${escapeHTML(cliente.phone || 'No registrado')}</p>
          <p><strong>Correo:</strong> ${escapeHTML(cliente.email || 'No registrado')}</p>
          <p><strong>Dirección:</strong> ${escapeHTML(cliente.address || 'No registrada')}</p>
          <p><strong>Ciudad:</strong> ${escapeHTML(cliente.city || 'No registrada')}</p>
          <p><strong>Barrio:</strong> ${escapeHTML(cliente.barrio || 'No registrado')}</p>

          <hr>

          <p><strong>Cupo solicitado:</strong>
            ${money(solicitud.requested_limit)}
          </p>

          <p><strong>Estado:</strong>
            ${escapeHTML(estados[solicitud.status] || solicitud.status)}
          </p>

          <p><strong>Fecha:</strong>
            ${escapeHTML(new Date(solicitud.created_at).toLocaleDateString('es-CO'))}
          </p>

          <p><strong>Observaciones del cliente:</strong>
            ${escapeHTML(solicitud.customer_observations || 'Ninguna')}
          </p>

          <p><strong>Observaciones administrativas:</strong>
            ${escapeHTML(solicitud.admin_observations || 'Ninguna')}
          </p>

          <div class="credit-documents">
            <h4>Documentos del cliente</h4>

            <p><strong>Cédula - parte frontal:</strong>
              ${fotoFrontal
                ? `<a href="${escapeHTML(fotoFrontal)}" target="_blank" rel="noopener" class="credit-document-link">Ver fotografía</a>`
                : 'No disponible'}
            </p>

            <p><strong>Cédula - parte posterior:</strong>
              ${fotoPosterior
                ? `<a href="${escapeHTML(fotoPosterior)}" target="_blank" rel="noopener" class="credit-document-link">Ver fotografía</a>`
                : 'No disponible'}
            </p>

            <p><strong>Foto tipo selfie:</strong>
              ${fotoSelfie
                ? `<a href="${escapeHTML(fotoSelfie)}" target="_blank" rel="noopener" class="credit-document-link">Ver fotografía</a>`
                : 'No disponible'}
            </p>
          </div>

          ${puedeRevisar ? apIdentityPanel({manual:true}) : ''}

          ${puedeRevisar ? `
            <hr>

            <div class="credit-review-controls">

              <h4>Revisar solicitud</h4>

              <label>
                Cupo que deseas aprobar
              </label>

              <input
                type="number"
                class="credit-approved-limit"
                min="${AP_INITIAL_CREDIT_MINIMUM}"
                step="1"
                value="${Math.max(AP_INITIAL_CREDIT_MINIMUM, Number(solicitud.requested_limit) || 0)}"
                aria-label="Cupo que deseas aprobar"
                aria-describedby="credit-minimum-${escapeHTML(solicitud.id)}"
              >

              <p class="muted" id="credit-minimum-${escapeHTML(solicitud.id)}">Mínimo ${money(AP_INITIAL_CREDIT_MINIMUM)}. Puedes aumentar el valor antes de aprobar.</p>

              <label>
                Observaciones administrativas
              </label>

              <textarea
                class="credit-admin-observations"
                rows="3"
                placeholder="Escribe aquí las observaciones..."
              >${escapeHTML(solicitud.admin_observations || '')}</textarea>

              <div class="credit-review-actions">

                <button
                  type="button"
                  class="primary-btn"
                  data-credit-decision="approved"
                  data-application-id="${escapeHTML(solicitud.id)}"
                >
                  Aprobar solicitud
                </button>

                <button
                  type="button"
                  class="credit-action-btn"
                  data-credit-decision="correction_required"
                  data-application-id="${escapeHTML(solicitud.id)}"
                >
                  Solicitar correcciones
                </button>

                <button
                  type="button"
                  class="credit-action-btn"
                  data-credit-decision="rejected"
                  data-application-id="${escapeHTML(solicitud.id)}"
                >
                  Rechazar solicitud
                </button>

              </div>

            </div>
          ` : ''}

        </article>
      `;
    }));

    if (render !== creditFoldersRender || adminSection?.hidden || adminViews.credits?.hidden) return;
    contenedor.innerHTML = fichas.join('');
  } catch (error) {
    if (render !== creditFoldersRender || adminSection?.hidden || adminViews.credits?.hidden) return;
    console.error('Error abriendo solicitudes de crédito:', error);
    contenedor.innerHTML = '<p class="message">No fue posible abrir esta carpeta. Toca Actualizar para intentarlo de nuevo.</p>';
  }
}

document.getElementById('adminCreditFolders')?.addEventListener('click', event => {
  const button = event.target.closest('[data-credit-folder]');
  if (!button || !event.currentTarget.contains(button)) return;
  creditFoldersSelected = button.dataset.creditFolder;
  void mostrarCarpetaCreditoAdmin();
});

document.getElementById('adminCreditShowAll')?.addEventListener('click', () => {
  creditFoldersSelected = '';
  void mostrarCarpetaCreditoAdmin();
});

document.getElementById('refreshAdminCreditsBtn')?.addEventListener('click', cargarSolicitudesCreditoAdmin);

document.getElementById('adminCreditApplications')?.addEventListener('click', async event => {
  const identityButton=event.target.closest('[data-ap-identity-retry]');
  if(identityButton) {
    const panel=identityButton.closest('[data-ap-identity]');
    const card=identityButton.closest('[data-ap-document-application]');
    const row=(creditFoldersData||[]).find(item=>item.id===card?.dataset.apDocumentApplication);
    if(row?.customers) void apIdentityShow(panel,{...row.customers,id:row.customer_id},row.id);
    return;
  }
  const boton = event.target.closest('[data-credit-decision]');
  if (!boton) return;

  const decision = boton.dataset.creditDecision;
  const applicationId = boton.dataset.applicationId;
  const ficha = boton.closest('.credit-application-card');

  if (!ficha) return;

  const observaciones = ficha
    .querySelector('.credit-admin-observations')
    ?.value.trim() || '';

  let cupoAprobado = null;

  if (decision === 'approved') {
    cupoAprobado = Number(
      ficha.querySelector('.credit-approved-limit')?.value
    );

    if (!Number.isSafeInteger(cupoAprobado) || cupoAprobado < AP_INITIAL_CREDIT_MINIMUM) {
      alert('Ingresa un cupo de al menos ' + money(AP_INITIAL_CREDIT_MINIMUM) + ', en pesos enteros.');
      ficha.querySelector('.credit-approved-limit')?.focus();
      return;
    }
  }

  const mensajes = {
    approved: '¿Confirmas que deseas aprobar un cupo de ' + money(cupoAprobado) + '?',
    rejected: '¿Confirmas que deseas rechazar esta solicitud?',
    correction_required: '¿Deseas solicitar correcciones al cliente?'
  };

  if (!confirm(mensajes[decision])) return;

  try {
    boton.disabled = true;
    boton.textContent = 'Procesando...';

    const { data, error } = await supabaseClient.rpc(
      'admin_revisar_solicitud_credito',
      {
        p_application_id: applicationId,
        p_decision: decision,
        p_approved_limit: cupoAprobado,
        p_observations: observaciones || null
      }
    );

    if (error) throw error;

    if (data && data.success === false) {
      throw new Error(data.message || 'No se pudo revisar la solicitud.');
    }

    alert(data?.message || 'Solicitud revisada correctamente.');
    await cargarSolicitudesCreditoAdmin();

  } catch (error) {
    console.error('Error revisando solicitud:', error);
    alert('No fue posible procesar la solicitud: ' + error.message);
    boton.disabled = false;
    boton.textContent = 'Intentar nuevamente';
  }
});

// ==================================================
// ABRIR FICHA INDIVIDUAL DEL CLIENTE
// ==================================================

const apIdentityStatus = {
  match: 'Coincide con el registro',
  mismatch: 'No coincide con el registro',
  unread: 'Por confirmar'
};
function apIdentityFormatDate(iso) {
  if(!iso) return 'Por confirmar';
  const [year,month,day]=iso.split('-');
  return day+'/'+month+'/'+year+' · por confirmar';
}
async function apIdentityShow(target, client, applicationId = null) {
  if (!target || adminSection?.hidden) return;
  const visible=()=>target.isConnected&&!adminSection?.hidden&&!target.closest('[hidden]');
  const status=target.querySelector('[data-ap-identity-status]');
  const values=[...target.querySelectorAll('[data-ap-identity-value]')];
  if (!status || values.length!==4) return;
  const retry=target.querySelector('[data-ap-identity-retry]');
  values.forEach(el=>{el.textContent='Por confirmar';});
  retry.hidden=true;
  status.textContent='Consultando las fotos privadas de la cédula…';
  try {
    let query=supabaseClient.from('credit_applications')
      .select('id,document_front_path,document_back_path')
      .eq('customer_id',client.id);
    if(applicationId) query=query.eq('id',applicationId);
    else query=query.in('status',['pending','correction_required','approved'])
      .order('created_at',{ascending:false}).limit(1);
    const {data,error}=await query.maybeSingle();
    if(error) throw error;
    if(!visible()) return;
    if(!data?.document_front_path || !data?.document_back_path) {
      status.textContent='No hay dos fotos de cédula disponibles para leer.';
      return;
    }
    status.textContent='Leyendo las fotos en este dispositivo…';
    const [reader, front, back]=await Promise.all([
      import('./ap-identity.mjs?v=1'),
      supabaseClient.storage.from('documentos_credito').download(data.document_front_path),
      supabaseClient.storage.from('documentos_credito').download(data.document_back_path)
    ]);
    if(front.error || back.error || !front.data || !back.data) throw Error('Fotos privadas no disponibles');
    if(!visible()) return;
    if([front.data,back.data].some(photo=>photo.size===0||photo.size>5*1024*1024||!/^image\/(?:jpe?g|png|webp)$/i.test(photo.type))) throw Error('Formato de foto no admitido');
    const result=await reader.readIdentity([front.data,back.data],{number:client.cedula,name:client.full_name});
    if(!visible()) return;
    values[0].textContent=apIdentityStatus[result.numberStatus];
    values[1].textContent=apIdentityStatus[result.nameStatus];
    values[2].textContent=apIdentityFormatDate(result.birth);
    values[3].textContent=apIdentityFormatDate(result.issue);
    status.textContent=result.numberStatus==='mismatch'||result.nameStatus==='mismatch'
      ? 'Se detectó una diferencia. Revisa las fotos antes de decidir.'
      : 'Lectura orientativa. No verifica la identidad ni aprueba el crédito.';
  } catch {
    if(!visible()) return;
    status.textContent='No se pudieron leer las fotos. Puedes revisarlas manualmente en Créditos.';
    retry.hidden=false;
  }
}
function apIdentityPanel({manual=false}={}) {
  return `
    <section class="customer-detail-section" data-ap-identity>
      <h4>Cotejo de cédula</h4>
      <p class="muted" aria-live="polite" data-ap-identity-status>${manual?'Compara las fotos con la ficha del cliente.':'Consultando las fotos privadas de la cédula…'}</p>
      <div class="customer-info-grid">
        <div class="customer-info-item"><small>Número de cédula</small><p data-ap-identity-value>Por confirmar</p></div>
        <div class="customer-info-item"><small>Nombre en el documento</small><p data-ap-identity-value>Por confirmar</p></div>
        <div class="customer-info-item"><small>Fecha de nacimiento</small><p data-ap-identity-value>Por confirmar</p></div>
        <div class="customer-info-item"><small>Fecha de expedición</small><p data-ap-identity-value>Por confirmar</p></div>
      </div>
      <button type="button" class="secondary-btn" data-ap-identity-retry ${manual?'':'hidden'}>Leer fotos de la cédula</button>
    </section>`;
}

function abrirFichaCliente(customerId) {
  window.apBack?.before();
  const cliente = adminCustomers.find(item => item.id === customerId);

  if (!cliente) {
    alert('No se encontró la información del cliente.');
    return;
  }

  const detalle = document.getElementById('adminCustomerDetail');
  const lista = document.getElementById('adminCustomersList');
  if (!detalle || !lista) return;

  lista.hidden = true;
  detalle.hidden = false;
  detalle.dataset.apBackCustomer=customerId;

  detalle.innerHTML = `
    <div class="customer-detail-header">
      <button
        type="button"
        class="btn-secondary"
        id="volverListaClientes"
      >
        ← Volver a clientes
      </button>

      <p class="eyebrow">GESTIÓN DE CLIENTES</p>
      <h2>${escapeHTML(cliente.full_name)}</h2>
      <p class="muted">Ficha integral del cliente</p>
    </div>

    <nav class="customer-detail-nav">
      <button
        type="button"
        class="customer-tab-btn active"
        data-customer-tab="information"
        aria-selected="true"
      >
        Información
      </button>

      <button
        type="button"
        class="customer-tab-btn"
        data-customer-tab="purchases"
        aria-selected="false"
      >
        Compras
      </button>

      <button
        type="button"
        class="customer-tab-btn"
        data-customer-tab="credits"
        aria-selected="false"
      >
        Créditos
      </button>

      <button
        type="button"
        class="customer-tab-btn"
        data-customer-tab="payments"
        aria-selected="false"
      >
        Pagos
      </button>
    </nav>

    <section
      class="customer-detail-section"
      data-customer-panel="information"
    >
      <h3>Información personal</h3>

      <div class="customer-info-grid">
        <div class="customer-info-item">
          <small>Nombre completo</small>
          <p>${escapeHTML(cliente.full_name)}</p>
        </div>

        <div class="customer-info-item">
          <small>Cédula</small>
          <p>${escapeHTML(cliente.cedula || 'No registrada')}</p>
        </div>

        <div class="customer-info-item">
          <small>Teléfono</small>
          <p>${escapeHTML(cliente.phone || 'No registrado')}</p>
        </div>

        <div class="customer-info-item">
          <small>Correo electrónico</small>
          <p>${escapeHTML(cliente.email || 'No registrado')}</p>
        </div>

        <div class="customer-info-item">
          <small>Dirección</small>
          <p>${escapeHTML(cliente.address || 'No registrada')}</p>
        </div>

        <div class="customer-info-item">
          <small>Barrio</small>
          <p>${escapeHTML(cliente.barrio || 'No registrado')}</p>
        </div>

        <div class="customer-info-item">
          <small>Ciudad</small>
          <p>${escapeHTML(cliente.city || 'No registrada')}</p>
        </div>
      </div>
      ${apIdentityPanel()}
      <div data-ap-directory-admin></div>
    </section>

    <section
      class="customer-detail-section"
      data-customer-panel="purchases"
      hidden
    >
      <h3>Historial de compras</h3>
      <div id="customerPurchasesContent">
        <p class="muted">Selecciona este apartado para cargar las compras.</p>
      </div>
    </section>

    <section
      class="customer-detail-section"
      data-customer-panel="credits"
      hidden
    >
      <h3>Resumen de créditos</h3>
      <div data-ap-manual-credit></div>

      <div id="adminCustomerCreditsContent">
        <p class="muted">
          Selecciona este apartado para consultar los créditos.
        </p>
      </div>
    </section>

    <section
      class="customer-detail-section"
      data-customer-panel="payments"
      hidden
    >
      <h3>Historial de pagos</h3>
      <div id="adminCustomerPaymentsContent" aria-live="polite">
        <p class="muted">Selecciona esta pestaña para consultar los pagos.</p>
      </div>
    </section>
  `;

  window.apCustomerDirectory?.mount(detalle.querySelector('[data-ap-directory-admin]'),cliente,()=>{
    detalle.hidden=true;detalle.replaceChildren();lista.hidden=false;mostrarClientesAdmin();
  });
  const identityPanel = detalle.querySelector('[data-ap-identity]');
  identityPanel?.querySelector('[data-ap-identity-retry]')
    ?.addEventListener('click', () => { void apIdentityShow(identityPanel, cliente); });
  void apIdentityShow(identityPanel, cliente);

  document.getElementById('volverListaClientes')
    ?.addEventListener('click', () => {
      detalle.hidden = true;
      lista.hidden = false;
    });

  detalle.querySelectorAll('[data-customer-tab]')
    .forEach(boton => {
      boton.addEventListener('click', () => {
        window.apBack?.before();
        const apartado = boton.dataset.customerTab;

        detalle.querySelectorAll('[data-customer-tab]')
          .forEach(item => {
            const activo = item === boton;
            item.classList.toggle('active', activo);
            item.setAttribute('aria-selected', String(activo));
          });

        detalle.querySelectorAll('[data-customer-panel]')
          .forEach(panel => {
            panel.hidden = panel.dataset.customerPanel !== apartado;
          });

        if (apartado === 'purchases') {
          cargarComprasCliente(customerId);
        }

        if (apartado === 'credits') {
          const refresh=()=>void cargarCreditosCliente(customerId,'adminCustomerCreditsContent');
          refresh();
          window.apManualCredit?.mount(detalle.querySelector('[data-ap-manual-credit]'),cliente,refresh);
        }
        if (apartado === 'payments') {
          void cargarPagosFichaCliente(customerId);
        }
      });
    });
}

async function cargarPagosFichaCliente(customerId) {
  const contenedor = document.getElementById('adminCustomerPaymentsContent');
  if (!contenedor) return;
  contenedor.textContent = 'Consultando comprobantes de cuotas…';
  const estados = { pending: 'En revisión', verified: 'Verificado', rejected: 'Rechazado' };
  try {
    const { data, error } = await supabaseClient.from('payment_submissions')
      .select('id,amount,status,payment_method,created_at,reviewed_at,admin_observations')
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(101);
    if (!contenedor.isConnected) return;
    if (error) throw error;
    if (!data?.length) {
      contenedor.textContent = 'Este cliente todavía no tiene comprobantes de cuotas.';
      return;
    }
    const mostrarFecha = value => {
      const fecha = new Date(value);
      return value && Number.isFinite(fecha.getTime())
        ? fecha.toLocaleDateString('es-CO', { timeZone: 'America/Bogota' }) : 'Sin fecha';
    };
    contenedor.innerHTML = data.slice(0,100).map(pago => `
      <div class="customer-detail-section">
        <p><strong>${money(pago.amount)} · ${escapeHTML(estados[pago.status] || 'Estado no disponible')}</strong></p>
        <p>Enviado: ${escapeHTML(mostrarFecha(pago.created_at))}</p>
        ${pago.payment_method ? `<p>Medio: ${escapeHTML(pago.payment_method)}</p>` : ''}
        ${pago.reviewed_at ? `<p>Revisado: ${escapeHTML(mostrarFecha(pago.reviewed_at))}</p>` : ''}
        ${pago.admin_observations ? `<p>Observación: ${escapeHTML(pago.admin_observations)}</p>` : ''}
      </div>
    `).join('') + (data.length > 100 ? '<p class="muted">Se muestran los 100 comprobantes más recientes.</p>' : '');
  } catch {
    if (!contenedor.isConnected) return;
    contenedor.innerHTML = '<p>No fue posible consultar los pagos.</p><button type="button" class="secondary-btn">Reintentar</button>';
    contenedor.querySelector('button').onclick = () => { void cargarPagosFichaCliente(customerId); };
  }
}

async function cargarComprasCliente(customerId) {
  const contenedor = document.getElementById('customerPurchasesContent');
  if (!contenedor) return;

  contenedor.innerHTML = `
    <p class="muted">Cargando historial de compras...</p>
  `;

  try {
    const { data, error } = await supabaseClient
      .from('sales')
      .select(`
        id,
        sale_date,
        total,
        payment_type,
        payment_mode,
        status,
        repayment_frequency,
        sale_items (
          id,
          product_name,
          quantity,
          unit_price,
          subtotal
        )
      `)
      .eq('customer_id', customerId)
      .order('sale_date', { ascending: false });

    if (error) throw error;

    const compras = data || [];

    if (!compras.length) {
      contenedor.innerHTML = `
        <p class="muted">
          Este cliente todavía no tiene compras registradas.
        </p>
      `;
      return;
    }

    contenedor.innerHTML = compras.map(compra => {
      const productos = compra.sale_items || [];
      const estado = String(compra.status || 'Sin estado').replace(/_/g, ' ');
      const tipoPago = String(compra.payment_type || 'No registrado').replace(/_/g, ' ');
      const modalidad = compra.payment_mode
        ? String(compra.payment_mode).replace(/_/g, ' ')
        : '';

      return `
        <article class="customer-purchase-card">

          <div class="customer-purchase-header">
            <div>
              <small>Pedido</small>
              <h4>#${escapeHTML(String(compra.id).slice(0, 8))}</h4>
            </div>

            <span class="customer-purchase-status">
              ${escapeHTML(estado)}
            </span>
          </div>

          <p class="customer-purchase-date">
            ${escapeHTML(formatoFecha(compra.sale_date))}
          </p>

          <div class="customer-purchase-data">
            <p>
              <small>Tipo de pago</small>
              <strong>${escapeHTML(tipoPago)}</strong>
            </p>

            ${modalidad ? `
              <p>
                <small>Modalidad</small>
                <strong>${escapeHTML(modalidad)}</strong>
              </p>
            ` : ''}

            ${compra.repayment_frequency ? `
              <p>
                <small>Frecuencia</small>
                <strong>${escapeHTML(compra.repayment_frequency)}</strong>
              </p>
            ` : ''}
          </div>

          <div class="customer-purchase-products">
            <h5>Productos</h5>

            ${productos.length ? productos.map(producto => `
              <div class="customer-purchase-product">
                <div>
                  <strong>${escapeHTML(producto.product_name)}</strong>
                  <small>
                    ${Number(producto.quantity) || 0} unidad(es)
                    × ${money(producto.unit_price)}
                  </small>
                </div>

                <strong>${money(producto.subtotal)}</strong>
              </div>
            `).join('') : `
              <p class="muted">No hay productos asociados.</p>
            `}
          </div>

          <div class="customer-purchase-total">
            <span>Total del pedido</span>
            <strong>${money(compra.total)}</strong>
          </div>

        </article>
      `;
    }).join('');

  } catch (error) {
    console.error('Error cargando compras del cliente:', error);

    contenedor.innerHTML = `
      <p class="muted">
        No fue posible cargar las compras.
        ${escapeHTML(error.message)}
      </p>
    `;
  }
}

// ==================================================
// ACTUALIZAR RESUMEN DE CUPO DEL CLIENTE
// ==================================================

// Balance numbers and bar width always update together at their final value.
// The short cue is decorative, never an animated percentage or inferred debt.
function stopCustomerCreditMotion() {
  if(customerCreditMotion){
    try{customerCreditMotion.cancel();}catch{/* Optional decoration. */}
    customerCreditMotion=null;
  }
}
function beginCustomerCreditRead() {
  stopCustomerCreditMotion();
  return ++customerCreditRead;
}
const customerCreditReducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
customerCreditReducedMotion?.addEventListener?.('change',e=>{
  if(e.matches)stopCustomerCreditMotion();
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)stopCustomerCreditMotion();
});

function pintarResumenCupoCliente(account, read) {
  if(read<customerCreditPaintedRead||customerSection?.hidden)return;
  const barra = document.getElementById('customerCreditProgress');
  if (!barra) return;
  customerCreditPaintedRead=read;
  const total = Number(account?.approved_limit ?? 0);
  const disponible = Number(account?.available_balance ?? 0);
  const saldo = document.getElementById('customerCreditLimitLabel');
  if (saldo) saldo.textContent = money(disponible);
  const aprobado = document.getElementById('customerCreditApprovedLabel');
  if (aprobado) aprobado.textContent = `Cupo aprobado: ${money(total)}`;
  const porcentaje = total > 0 ? Math.max(0, Math.min(100, disponible / total * 100)) : 0;
  const intensidad = 1 - porcentaje / 100;
  const [r, g, b] = [214, 173, 85].map((color, i) =>
    Math.round(color + ([220, 53, 53][i] - color) * intensidad));
  barra.style.width = `${porcentaje}%`;
  barra.style.backgroundColor = `rgb(${r}, ${g}, ${b})`;

  // Remember only confirmed valid numbers for this session, even when their
  // section is hidden; reopening the same balance must not replay the cue.
  if(account!==null&&(account?.approved_limit==null||account?.available_balance==null))return;
  if(!Number.isFinite(total)||!Number.isFinite(disponible)||total<0||disponible<0||disponible>total)return;
  const previous=customerCreditConfirmed;
  customerCreditConfirmed={session:cartSession,total,available:disponible};
  // A later pending or failed refresh must not suppress valid numbers from an
  // earlier successful read, but that older result does not earn a motion cue.
  if(read!==customerCreditRead||
    (previous?.session===cartSession&&previous.total===total&&previous.available===disponible))return;
  const track=barra.closest('.credit-progress-track');
  if(document.hidden||barra.closest('[hidden]')||customerCreditReducedMotion?.matches||!track?.animate)return;
  try{
    const animation=track.animate(
      [{opacity:.78,transform:'scaleY(.9)'},{opacity:1,transform:'scaleY(1)'}],
      {duration:160,easing:'ease-out'}
    );
    customerCreditMotion=animation;
    animation.onfinish=()=>{
      if(customerCreditMotion===animation)customerCreditMotion=null;
    };
  }catch{/* A visual cue must never interfere with the confirmed balance. */}
}

async function cargarResumenCupoCliente() {
  try {
    const balanceSession=cartSession;
    if(!document.getElementById('customerCreditProgress'))return;
    const balanceRead=beginCustomerCreditRead();

    const { data: userData, error: userError } =
      await apReadAuthUser();

    if (userError) throw userError;

    const user = userData.user;
    if (!user) throw new Error('Sesión no activa.');

    const { data: customer, error: customerError } =
      await apReadCustomerId(user.id);

    if (customerError) throw customerError;

    const { data: account, error: accountError } =
      await supabaseClient
        .from('credit_accounts')
        .select('approved_limit, used_balance, available_balance, account_status')
        .eq('customer_id', customer.id)
        .maybeSingle();

    if (accountError) throw accountError;

    if (balanceSession===cartSession && !customerSection?.hidden) pintarResumenCupoCliente(account,balanceRead);
  } catch (error) {
    console.error('Error actualizando el resumen del cupo:', error);
  }
}

// ==================================================
// NAVEGACIÓN DEL CLIENTE
// ==================================================

function showCustomer(profile,userId) {
  if(catalogOwner!==userId){customerProducts=[];catalogRequest++;}
  prepareCustomerCart(userId);
  catalogOwner=userId;
  ocultarTodasLasPantallas();
  if (customerSection) customerSection.hidden = false;

  instalarEstilosPedidosCliente();
  instalarEstilosCheckout();

  if (customerName) {
    customerName.textContent = profile.full_name || 'cliente';
  }

  if (customerSearch) customerSearch.value = '';
  if (customerCategory) customerCategory.value = '';
  if(document.getElementById('customerSort'))document.getElementById('customerSort').value='name_asc';

  mostrarVistaCliente('home');
  prepararInterfazCarrito();
  renderizarCarrito();

  void hydrateCustomerCart();
  void loadCustomerCatalogueCategories();
  void cargarResumenCupoCliente();
  window.apCreditPayments?.startCustomer();
}



function mostrarVistaCliente(nombre, opciones = {}) {
  const wasCatalogue=customerCatalogVisible();
  if(nombre!=='account')stopCustomerCreditMotion();
  window.apBack?.before();
  const entrandoAPeople = nombre === 'apeople' && customerAPeopleView?.hidden;
  customerSection?.classList.toggle('apeople-feed-focus',nombre === 'apeople');


  if (customerCatalogView) {
    customerCatalogView.hidden = nombre !== 'catalog' && nombre !== 'home';
    const showcase=document.getElementById('apPremiumCustomer');
    if(showcase)showcase.hidden=nombre !== 'home';
    const account=document.getElementById('customerAccountView');
    if(account)account.hidden=nombre !== 'account';
  }

  if (customerOrdersView) {
    customerOrdersView.hidden = nombre !== 'orders';
  }

  if (customerCreditsView) {
    customerCreditsView.hidden = nombre !== 'credits';
  }

  if (customerAPeopleView) {
    customerAPeopleView.hidden = nombre !== 'apeople';
  }

  document.querySelectorAll('[data-customer-view]').forEach(button => {
    const active=button.dataset.customerView === nombre;
    button.classList.toggle('active',active||(nombre==='credits'&&button.dataset.customerView==='account'));
    if(active) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });

  const carritoFlotante = document.getElementById(
    'customerCartFab'
  );

  if (carritoFlotante) {
    carritoFlotante.hidden = nombre === 'apeople';
  }

  if(nombre==='catalog'&&!wasCatalogue){void cargarCatalogoClientes();void loadCustomerCatalogueCategories();}
  if (nombre==='account') cargarResumenCupoCliente();

  if (nombre === 'orders') {
    cargarPedidosCliente();
  }

  if (nombre === 'credits') {
    cargarCreditosCliente();
    window.apCreditPayments?.customer();
  }

  
if (nombre === 'apeople') {

  apeopleProductoFiltro = opciones.productoId || null;

  apeoplePedidoFiltro = opciones.pedidoId || null;

  mostrarVistaAPeople(opciones.vista || 'community');
  if (entrandoAPeople) window.scrollTo(0,0);

}

}



document.querySelectorAll('[data-customer-view]').forEach(button => {
  button.addEventListener('click', () => {
    const name=button.dataset.customerView;
    mostrarVistaCliente(name);
    const panel={home:customerCatalogView,catalog:customerCatalogView,orders:customerOrdersView,credits:customerCreditsView,account:document.getElementById('customerAccountView')}[name];
    if(!panel)return;
    requestAnimationFrame(()=>{
      if(panel.hidden||customerSection?.hidden)return;
      const bar=document.querySelector('.topbar');
      const offset=(bar?.offsetHeight||0)+12;
      const top=Math.max(0,window.scrollY+panel.getBoundingClientRect().top-offset);
      window.scrollTo(0,top);
    });
  });
});

document.getElementById('refreshCustomerOrdersBtn')
  ?.addEventListener('click', cargarPedidosCliente);

// ==================================================
// CAMBIAR ENTRE INICIO Y REGISTRO
// ==================================================

document.getElementById('showRegisterBtn')
  ?.addEventListener('click', showRegister);

document.querySelectorAll('[data-ap-register-back]').forEach(button => {
  button.addEventListener('click', () => {
    registerForm?.reset();
    showLogin('', true);
    document.getElementById('apPublicTitle')?.focus({preventScroll:true});
  });
});

document.getElementById('backToLoginBtn')
  ?.addEventListener('click', () => {
    registerForm?.reset();
    showLogin();
  });

// ==================================================
// REGISTRO DE CLIENTES
// ==================================================

registerForm?.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (registerBtn) registerBtn.disabled = true;
  if (registerMessage) registerMessage.textContent = 'Creando tu cuenta...';

  try {
    const fullName = document.getElementById('registerName').value.trim();
    const cedula = document.getElementById('registerCedula').value.trim();
    const phone = document.getElementById('registerPhone').value.trim();
    const email = document.getElementById('registerEmail').value.trim();
    const password = document.getElementById('registerPassword').value;
    const address = document.getElementById('registerAddress').value.trim();
    const barrio = document.getElementById('registerBarrio').value.trim();
    const city = document.getElementById('registerCity').value.trim();

    if (
      !fullName || !cedula || !phone || !email ||
      !password || !address || !barrio || !city
    ) {
      if (registerMessage) registerMessage.textContent = 'Completa todos los campos.';
      return;
    }

    if (password.length < 6) {
      if (registerMessage) {
        registerMessage.textContent = 'La contraseña debe tener al menos 6 caracteres.';
      }
      return;
    }

    if (!/^\d+$/.test(cedula)) {
      if (registerMessage) {
        registerMessage.textContent = 'Escribe la cédula solamente con números.';
      }
      return;
    }

    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: window.location.origin + window.location.pathname,
        data: {
          full_name: fullName,
          cedula,
          phone,
          address,
          barrio,
          city,
          ap_referral_token: window.apReferralSignupToken?.()
        }
      }
    });

    if (error) throw error;

    if (!data.user) {
      throw new Error('No se pudo crear la cuenta. Intenta nuevamente.');
    }

    registerForm.reset();

    showLogin(
      '¡Cuenta creada! Revisa tu correo electrónico y confirma tu dirección para activar tu cuenta. Después podrás iniciar sesión.'
    );

  } catch (error) {
    console.error('Error en el registro:', error);

    let message = error.message || 'No se pudo crear la cuenta.';

    if (
      message.toLowerCase().includes('customers_cedula_unique') ||
      message.toLowerCase().includes('duplicate key')
    ) {
      message = 'Esta cédula ya está registrada.';
    }

    if (
      message.toLowerCase().includes('already registered') ||
      message.toLowerCase().includes('user already registered')
    ) {
      message = 'Este correo ya tiene una cuenta registrada.';
    }

    if (registerMessage) registerMessage.textContent = 'Error: ' + message;

  } finally {
    if (registerBtn) registerBtn.disabled = false;
  }
});

// ==================================================
// OBTENER PERFIL Y DIRIGIR SEGÚN EL ROL
// ==================================================

async function dirigirSegunRol(user, epoch = ++apSessionEpoch) {
  if (!user?.id || epoch !== apSessionEpoch) return;
  let result;
  try {
    result = await supabaseClient.from('profiles')
      .select('full_name, role').eq('id', user.id).single();
  } catch {
    if (epoch === apSessionEpoch) mostrarSesionPendiente();
    return;
  }
  if (epoch !== apSessionEpoch) return;
  const { data: profile, error: profileError } = result;
  // No mostrar información privada hasta recibir el perfil del servidor.
  // PGRST116 refleja una consulta singular sin una fila válida, no un fallo de red.
  if (profileError && profileError.code !== 'PGRST116') {
    mostrarSesionPendiente();
    return;
  }
  if (profile && !profileError && profile.role === 'admin') {
    showAdmin(profile);
    return;
  }
  if (profile && !profileError && profile.role === 'customer') {
    notify('Bienvenido a AP ACCESORIOS');
    showCustomer(profile,user.id);
    return;
  }
  // Mantener la denegación de acceso para perfiles ausentes o roles inválidos.
  // No reintentar un rol no autorizado ni concederlo desde información local.
  const message = profile && !profileError
    ? 'Esta cuenta no tiene un rol autorizado para ingresar.'
    : 'No se encontró el perfil de esta cuenta. Contacta al administrador.';
  mostrarSesionPendiente(message);
  const retry = document.getElementById('apSessionRetry');
  apRoleClosePending = true;
  if (retry) retry.disabled = true;
  try {
    const { error } = await cerrarSesionConAvisos();
    if (epoch === apSessionEpoch) {
      if (error) mostrarSesionPendiente(message + ' No pudimos cerrar la sesión; reintenta al recuperar la conexión.');
      else showLogin(message);
    }
  } finally {
    apRoleClosePending = false;
    if (retry) retry.disabled = false;
  }
}

// ==================================================
// INICIAR SESIÓN
// ==================================================

if (loginForm) {
  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const epoch = ++apSessionEpoch;
    if (loginMessage) loginMessage.textContent = 'Verificando acceso...';

    const submitButton = loginForm.querySelector('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;

    try {
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;

      const { data, error } = await supabaseClient.auth.signInWithPassword({
        email,
        password
      });

      if (epoch !== apSessionEpoch) return;
      if (error) {
        if (loginMessage) {
          const code=error.code||'';
          loginMessage.textContent=code==='email_not_confirmed'
            ?'Revisa tu correo y confirma tu cuenta antes de entrar.'
            :code==='invalid_credentials'
            ?'El correo o la contraseña no coinciden. Puedes intentar de nuevo o recuperar tu contraseña.'
            :code==='over_request_rate_limit'||error.status===429
            ?'Hiciste varios intentos seguidos. Espera un momento y vuelve a probar.'
            :'No pudimos conectar con el servicio de ingreso. Revisa tu conexión y vuelve a intentar.';
        }
        return;
      }

      await dirigirSegunRol(data.user, epoch);

    } catch (error) {
      console.error('Error al iniciar sesión:', error);
      if (loginMessage) {
        loginMessage.textContent =
          'Ocurrió un error al iniciar sesión. Intenta nuevamente.';
      }

    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

// ==================================================
// RECUPERAR CONTRASEÑA
// ==================================================

const forgotPasswordBtn = document.getElementById('forgotPasswordBtn');

if (forgotPasswordBtn) {
  forgotPasswordBtn.addEventListener('click', async () => {
    const email = document.getElementById('email').value.trim();

    if (!email) {
      if (loginMessage) {
        loginMessage.textContent =
          'Escribe tu correo electrónico para recuperar tu contraseña.';
      }
      return;
    }

    forgotPasswordBtn.disabled = true;
    if (loginMessage) {
      loginMessage.textContent = 'Enviando solicitud de recuperación...';
    }

    try {
      const { error } = await supabaseClient.auth.resetPasswordForEmail(
        email,
        {
          redirectTo: window.location.origin + window.location.pathname
        }
      );

      if (error) throw error;

      if (loginMessage) {
        loginMessage.textContent =
          'Si el correo está registrado, recibirás un enlace para recuperar tu contraseña. Revisa también la carpeta de spam.';
      }

    } catch (error) {
      console.error('Error al recuperar contraseña:', error);
      if (loginMessage) {
        loginMessage.textContent =
          'No se pudo enviar el correo. Intenta nuevamente.';
      }

    } finally {
      forgotPasswordBtn.disabled = false;
    }
  });
}

// ==================================================
// GUARDAR NUEVA CONTRASEÑA
// ==================================================

const resetPasswordForm = document.getElementById('resetPasswordForm');

if (resetPasswordForm) {
  resetPasswordForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const newPassword = document.getElementById('newPassword').value;
    const confirmNewPassword = document.getElementById('confirmNewPassword').value;
    const resetMessage = document.getElementById('resetPasswordMessage');
    const submitButton = resetPasswordForm.querySelector('button[type="submit"]');

    if (newPassword.length < 6) {
      if (resetMessage) {
        resetMessage.textContent = 'La contraseña debe tener mínimo 6 caracteres.';
      }
      return;
    }

    if (newPassword !== confirmNewPassword) {
      if (resetMessage) {
        resetMessage.textContent = 'Las contraseñas no coinciden.';
      }
      return;
    }

    if (submitButton) submitButton.disabled = true;
    if (resetMessage) resetMessage.textContent = 'Actualizando contraseña...';

    try {
      const { error } = await supabaseClient.auth.updateUser({
        password: newPassword
      });

      if (error) throw error;

      resetPasswordForm.reset();
      await cerrarSesionConAvisos();
      showLogin('¡Contraseña actualizada correctamente! Ya puedes iniciar sesión.');

    } catch (error) {
      console.error('Error al actualizar contraseña:', error);
      if (resetMessage) {
        resetMessage.textContent =
          'No se pudo actualizar la contraseña. Solicita un nuevo enlace de recuperación.';
      }

    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

// ==================================================
// CERRAR SESIÓN
// ==================================================

async function cerrarSesion() {
  if (apExplicitLogout || apRoleClosePending) return;
  apExplicitLogout = true;
  apLogoutObserved = false;
  ++apSessionEpoch;
  try {
    const { error } = await cerrarSesionConAvisos();
    if (error && !apLogoutObserved) {
      notify('No se pudo cerrar la sesión. Revisa tu conexión e intenta de nuevo.');
      return;
    }
    if (!apLogoutObserved) limpiarSesionLocal();
  } finally {
    apExplicitLogout = false;
    apLogoutObserved = false;
  }
}

function limpiarSesionLocal() {
  window.apTransfer?.reset();
  limpiarFormulario();

  customerProducts = [];
  catalogOwner=null;catalogRequest++;catalogMoreObserver?.disconnect();
  try{localStorage.removeItem(AP_CATALOG_SNAPSHOT);}catch{}
  adminProducts = [];
  adminInventoryLoad = null;
  adminInventoryMoreObserver?.disconnect();adminInventoryMoreObserver=null;adminInventoryEnsure=null;
  productList?.replaceChildren();
  adminInventoryState = 'loading';
  clearTimeout(adminProductSearchTimer);
  selectedAdminCategory = '';
  if(adminProductSearch)adminProductSearch.value='';
  if(adminInventorySort)adminInventorySort.value='recent';
  if(adminInventoryStock)adminInventoryStock.value='all';
  if(clearAdminProductSearch)clearAdminProductSearch.hidden=true;

  actualizarSelectorCategoria('');
  adminOrders = [];
  excludedShippedOrders = new Set();
  shipRemovalReady = false;
  customerOrders = [];
  mediosPagoDisponibles = [];

  customerCatalog?.replaceChildren();
  customerOrdersList?.replaceChildren();

  carrito.clear();

  const cartModal = document.getElementById('customerCartModal');
  const cartFab = document.getElementById('customerCartFab');
  const cartStyles = document.getElementById('customerCartStyles');

  if (cartModal) cartModal.remove();
  if (cartFab) cartFab.remove();
  if (cartStyles) cartStyles.remove();

  // LIMPIAR DATOS DE APEOPLE

apeopleConsultaActual++;
apeopleSesionActual++;

  apeopleVistaActual = 'community';
  apeoplePublicaciones = [];
  apeopleExperiencias = [];
  apeopleMisPublicaciones = [];
  apeopleFiltroEstado = '';
  apeopleProductoFiltro = null;
  apeoplePedidoFiltro = null;
  apeopleOffset = 0;
  apeopleCargando = false;

  adminAPeopleResenas = [];
  adminAPeopleComentarios = [];

  [
    'apeopleFeed',
    'apeopleExperiencesList',
    'apeoplePublicationsList',
    'adminAPeopleReviewsList',
    'adminAPeopleCommentsList'
  ].forEach(id => {

    const elemento = document.getElementById(id);

    if (elemento) elemento.replaceChildren();

  });

  [
    'apeopleSurveyModal',
    'apeopleGalleryModal',
    'apeoplePhotoViewer'
  ].forEach(id => {

    const modal = document.getElementById(id);

    if (modal) {

      if (modal.open) modal.close();

      modal.remove();

    }

  });

  clearCustomerCartSession();
  showLogin('Sesión cerrada correctamente.', true);
}

document.getElementById('logoutBtn')
  ?.addEventListener('click', cerrarSesion);

document.getElementById('customerLogoutBtn')
  ?.addEventListener('click', cerrarSesion);
document.getElementById('apSessionLogout')?.addEventListener('click', cerrarSesion);

// ==================================================
// SUBIR FOTOGRAFÍA
// ==================================================

async function subirImagen(file) {
  const extensiones = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
  };

  const extension=extensiones[file.type];
  if(!extension)throw new Error('Formato de foto no permitido.');

  const nombreArchivo = `${crypto.randomUUID()}.${extension}`;

  const { error } = await supabaseClient.storage
    .from(BUCKET_NAME)
    .upload(nombreArchivo, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type
    });

  if (error) throw error;

  const { data } = supabaseClient.storage
    .from(BUCKET_NAME)
    .getPublicUrl(nombreArchivo);

  if (!data?.publicUrl) {
    throw new Error('No se pudo obtener la URL de la fotografía.');
  }

  return data.publicUrl;
}


// ==================================================
// LIMPIAR FORMULARIO
// ==================================================

const productCategorySelect = document.getElementById('productCategory');
const newProductCategory = document.getElementById('newProductCategory');
const newProductCategoryFields = document.getElementById('newProductCategoryFields');
const productCategoryStatus = document.getElementById('productCategoryStatus');
const retryProductCategories = document.getElementById('retryProductCategories');
const categoryCollator = new Intl.Collator('es', { sensitivity: 'base' });

function categoriasDelInventario() {
  return [...new Set(adminProducts
    .map(product => product.category)
    .filter(category => typeof category === 'string' && category.trim()))]
    .sort((a, b) => a.localeCompare(b, 'es'));
}

function valorCategoriaExistente(category) {
  return 'existing:' + category;
}

function normalizarNombreCategoria(value) {
  return value.trim().replace(/\s+/gu, ' ').normalize('NFC');
}

function mostrarCampoCategoriaNueva() {
  const creando = productCategorySelect?.value === 'new';
  if (newProductCategoryFields) newProductCategoryFields.hidden = !creando;
  if (newProductCategory) {
    newProductCategory.disabled = !creando;
    newProductCategory.required = creando;
  }
}

function actualizarSelectorCategoria(selected = productCategorySelect?.value || '') {
  if (!productCategorySelect) return;
  const categorias = categoriasDelInventario();
  if (editingProductCategory && !categorias.includes(editingProductCategory)) {
    categorias.push(editingProductCategory);
    categorias.sort((a, b) => a.localeCompare(b, 'es'));
  }

  const listo = adminInventoryState === 'ready';
  const fallo = adminInventoryState === 'error';
  const placeholder = listo || categorias.length
    ? 'Selecciona una categoría'
    : fallo ? 'Categorías no disponibles' : 'Cargando categorías…';
  const opciones = [new Option(placeholder, ''),
    ...categorias.map(category => new Option(category, valorCategoriaExistente(category)))];
  if (listo) opciones.push(new Option('+ Crear una categoría nueva', 'new'));
  productCategorySelect.replaceChildren(...opciones);
  productCategorySelect.disabled = !listo && !categorias.length;
  productCategorySelect.value = opciones.some(option => option.value === selected) ? selected : '';
  if (productCategoryStatus) {
    productCategoryStatus.hidden = !fallo;
    productCategoryStatus.textContent = fallo ? 'No se pudieron actualizar las categorías.' : '';
  }
  if (retryProductCategories) retryProductCategories.hidden = !fallo;
  mostrarCampoCategoriaNueva();
}

function categoriaDelFormulario() {
  const selected = productCategorySelect?.value || '';
  if (selected.startsWith('existing:')) return selected.slice('existing:'.length);
  if (selected !== 'new' || adminInventoryState !== 'ready') return '';
  const nombre = normalizarNombreCategoria(newProductCategory?.value || '');
  if (!nombre) return '';
  const categorias = categoriasDelInventario();
  return categorias.find(category => category === nombre) ??
    categorias.find(category => categoryCollator.compare(normalizarNombreCategoria(category), nombre) === 0) ??
    nombre;
}

productCategorySelect?.addEventListener('change', () => {
  mostrarCampoCategoriaNueva();
  if (productCategorySelect.value === 'new') newProductCategory?.focus();
});
retryProductCategories?.addEventListener('click', () => { void cargarProductos(); });

function limpiarFormulario() {
  productForm?.reset();
  editingProductCategory = '';
  actualizarSelectorCategoria('');

  const productIdInput = document.getElementById('productId');
  const formTitle = document.getElementById('formTitle');

  if (productIdInput) productIdInput.value = '';
  if (formTitle) formTitle.textContent = 'Registrar producto';
  if (saveProductBtn) saveProductBtn.textContent = 'Guardar producto';

  window.apProductGallery?.reset();
  editingProductStock=null;
  if (productMessage) productMessage.textContent = '';
}

document.getElementById('cancelEditBtn')
  ?.addEventListener('click', limpiarFormulario);

// ==================================================
// GUARDAR O ACTUALIZAR PRODUCTO
// ==================================================

productForm?.addEventListener('submit', async (event) => {
  event.preventDefault();

  if (saveProductBtn) saveProductBtn.disabled = true;
  if (productMessage) productMessage.textContent = 'Guardando producto...';
  let ticket=null;

  try {
    const id = document.getElementById('productId').value;
    const gallery = window.apProductGallery;
    if(!gallery)throw new Error('No se cargó la galería. Vuelve a abrir la app.');

    if (adminInventoryLoad) await adminInventoryLoad;
    const category = categoriaDelFormulario();
    if (!category) {
      if (productMessage) productMessage.textContent = 'Elige una categoría o escribe el nombre de una nueva.';
      return;
    }

    const product = {
      name: document.getElementById('productName').value.trim(),
      category,
      description: document.getElementById('productDescription').value.trim(),
      purchase_price: Number(
        document.getElementById('purchasePrice').value
      ),
      sale_price: Number(
        document.getElementById('salePrice').value
      ),
      stock: Number(
        document.getElementById('productStock').value
      )
    };

    if (
      !product.name ||
      !product.category ||
      !Number.isFinite(product.purchase_price) ||
      !Number.isFinite(product.sale_price) ||
      !Number.isInteger(product.stock) ||
      product.purchase_price < 0 ||
      product.sale_price < 0 ||
      product.stock < 0
    ) {
      if (productMessage) productMessage.textContent = 'Revisa los datos del producto.';
      return;
    }

    ticket=gallery.lock();
    const urls=await gallery.upload(ticket,subirImagen,(photo,total)=>{
      if(productMessage)productMessage.textContent='Subiendo foto '+photo+' de '+total+'…';
    });
    if(!gallery.current(ticket))return;
    if (productMessage) productMessage.textContent = 'Guardando información...';

    const result=await supabaseClient.rpc('admin_guardar_producto_galeria',{
      p_id:id || null,
      p_name:product.name,
      p_category:product.category,
      p_description:product.description || null,
      p_purchase_price:product.purchase_price,
      p_sale_price:product.sale_price,
      p_stock:id&&editingProductStock===product.stock?null:product.stock,
      p_image_urls:urls
    });

    if (result.error) throw result.error;
    if(!gallery.current(ticket))return;

    notify(
      id
        ? 'Producto actualizado correctamente'
        : 'Producto agregado correctamente'
    );

    limpiarFormulario();
    await cargarProductos();
    mostrarVistaAdmin('products');

  } catch (error) {
    console.error('Error guardando producto:', error);
    if (productMessage) productMessage.textContent = 'Error: ' + error.message;

  } finally {
    if(ticket!==null)window.apProductGallery?.release(ticket);
    if (saveProductBtn) saveProductBtn.disabled = false;
  }
});

// ==================================================
// CREAR TARJETA DE PRODUCTO ADMINISTRATIVO
// ==================================================

function crearFotoSimpleProducto(product,admin=false) {
  const url=urlFotoPedidoAdmin(product.image_url);
  if(!url)return null;
  const img=document.createElement('img');
  if(admin)img.className='product-photo';
  img.src=url;img.alt=product.name||'Producto';img.loading='lazy';img.decoding='async';
  img.addEventListener('error',()=>{img.hidden=true;},{once:true});
  return img;
}

function crearTarjeta(product) {
  const card = document.createElement('article');
  card.className = 'product-card';
  card.dataset.apBackProduct=product.id;

  const gallery=window.apProductGallery ? window.apProductGallery.carousel(product,{admin:true}) : crearFotoSimpleProducto(product,true);
  if(gallery)card.append(gallery);

  const name = document.createElement('strong');
  name.textContent = product.name;

  const category = document.createElement('p');
  category.textContent =
    'Categoría: ' + (product.category || 'Sin categoría');

  const price = document.createElement('p');
  price.textContent = 'Venta: ' + money(product.sale_price);

  const cost = document.createElement('p');
  cost.textContent = 'Compra: ' + money(product.purchase_price);

  const stock = document.createElement('p');
  stock.textContent = 'Existencias: ' + product.stock;

  const editButton = document.createElement('button');
  editButton.type = 'button';
  editButton.className = 'secondary-btn';
  editButton.textContent = 'Editar';
  editButton.addEventListener('click', () => editarProducto(product));

  const deleteButton = document.createElement('button');
  deleteButton.type = 'button';
  deleteButton.className = 'secondary-btn';
  deleteButton.textContent = 'Desactivar';
  deleteButton.addEventListener('click', () => desactivarProducto(product));

  card.append(
    name,
    category,
    price,
    cost,
    stock,
    editButton,
    deleteButton
  );

  const share=window.apProductShare?.button(product);
  if(share)card.insertBefore(share,deleteButton);

  return card;
}


// ==================================================
// CATEGORÍAS DEL INVENTARIO ADMINISTRATIVO
// ==================================================

function cargarCategoriasAdmin() {
  const container = document.getElementById('adminCategoryTabs');
  if (!container) return;

  const categorias = categoriasDelInventario();

  container.replaceChildren();

  const todas = document.createElement('button');
  todas.type = 'button';
  todas.className = 'category-tab';
  todas.textContent = 'Todos';
  todas.dataset.category = '';

  todas.addEventListener('click', () => {
    selectedAdminCategory = '';
    mostrarProductosAdmin();
  });

  container.appendChild(todas);

  categorias.forEach(category => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'category-tab';
    button.textContent = category;
    button.dataset.category = category;

    button.addEventListener('click', () => {
      selectedAdminCategory = category;
      mostrarProductosAdmin();
    });

    container.appendChild(button);
  });

  if (!categorias.includes(selectedAdminCategory)) {
    selectedAdminCategory = '';
  }
}

// ==================================================
// MOSTRAR PRODUCTOS ADMINISTRATIVOS
// ==================================================

function inventoryNumber(value){
  return value===null||value===undefined||value===''?null:Number.isFinite(Number(value))?Number(value):null;
}
function updateInventoryReset(){
  if(clearAdminProductSearch)clearAdminProductSearch.hidden=!(catalogText(adminProductSearch?.value)||
    selectedAdminCategory||(adminInventorySort?.value||'recent')!=='recent'||(adminInventoryStock?.value||'all')!=='all');
}
function mostrarProductosAdmin() {
  clearTimeout(adminProductSearchTimer);
  if (!productList) return;
  adminInventoryMoreObserver?.disconnect();adminInventoryMoreObserver=null;adminInventoryEnsure=null;
  productList.replaceChildren();
  const query=catalogText(adminProductSearch?.value);
  const terms=query?query.split(' '):[];
  const sort=adminInventorySort?.value||'recent';
  const stockFilter=adminInventoryStock?.value||'all';
  updateInventoryReset();

  document.querySelectorAll('#adminCategoryTabs button')
    .forEach(button => {
      const active=button.dataset.category===selectedAdminCategory;
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
    });

  const filtrados=adminProducts.filter(product=>{
    if(selectedAdminCategory&&product.category!==selectedAdminCategory)return false;
    const stock=inventoryNumber(product.stock);
    if(stockFilter==='in'&&(stock===null||stock<=0))return false;
    if(stockFilter==='out'&&(stock===null||stock>0))return false;
    if(!terms.length)return true;
    const text=catalogText([product.name,product.category,product.description,product.id].filter(Boolean).join(' '));
    return terms.every(term=>text.includes(term));
  });

  if(sort!=='recent'){
    const [field,direction]=sort.split('-');
    const compareName=(a,b)=>inventoryCollator.compare(a.name||'',b.name||'');
    const factor=direction==='desc'?-1:1;
    if(field==='name')filtrados.sort((a,b)=>factor*compareName(a,b));
    else if(field==='price'||field==='stock'){
      const key=field==='price'?'sale_price':'stock';
      filtrados.sort((a,b)=>{
        const x=inventoryNumber(a[key]),y=inventoryNumber(b[key]);
        if(x===null||y===null)return x===y?compareName(a,b):x===null?1:-1;
        return factor*(x-y)||compareName(a,b);
      });
    }
  }
  const message = document.getElementById('adminProductsMessage');
  if(message)message.textContent=filtrados.length+' '+(filtrados.length===1?'producto':'productos');

  if (!filtrados.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = stockFilter!=='all' ? 'No encontramos productos que coincidan con esos filtros.' :
      query ? 'No encontramos productos con esa búsqueda.' :
      selectedAdminCategory ? 'No hay productos en esta categoría.' : 'Todavía no tienes productos registrados.';

    productList.appendChild(empty);
    return;
  }

  const more=document.createElement('button');
  more.type='button';more.className='secondary-btn';more.style.gridColumn='1 / -1';
  more.textContent='Ver más productos';
  let rendered=0;
  const next=()=>{
    if(!more.isConnected||adminSection?.hidden||adminViews.products?.hidden)return;
    const end=Math.min(rendered+24,filtrados.length);
    const cards=document.createDocumentFragment();
    for(;rendered<end;rendered++)cards.append(crearTarjeta(filtrados[rendered]));
    more.before(cards);
    if(rendered===filtrados.length){adminInventoryMoreObserver?.disconnect();adminInventoryMoreObserver=null;more.remove();}
  };
  adminInventoryEnsure=id=>{
    const target=filtrados.findIndex(row=>row.id===id);
    if(target<0)return;
    while(rendered<=target&&more.isConnected&&!adminViews.products?.hidden&&!adminSection?.hidden)next();
  };
  more.addEventListener('click',next);
  productList.append(more);next();
  if(more.isConnected&&'IntersectionObserver' in window){
    adminInventoryMoreObserver=new IntersectionObserver(records=>{
      if(records.some(r=>r.isIntersecting))next();
    },{rootMargin:'350px 0px'});
    adminInventoryMoreObserver.observe(more);
  }
}

// ==================================================
// CONSULTAR INVENTARIO ADMINISTRATIVO
// ==================================================

adminProductSearch?.addEventListener('input',()=>{
  clearTimeout(adminProductSearchTimer);
  updateInventoryReset();
  adminProductSearchTimer=setTimeout(()=>{
    if(!adminSection?.hidden&&!adminViews.products?.hidden&&adminInventoryState==='ready')mostrarProductosAdmin();
  },150);
});
for(const control of [adminInventorySort,adminInventoryStock])control?.addEventListener('change',()=>{
  if(adminSection?.hidden||adminViews.products?.hidden)return;
  updateInventoryReset();
  if(adminInventoryState==='ready')mostrarProductosAdmin();
});
clearAdminProductSearch?.addEventListener('click',()=>{
  if(adminSection?.hidden||adminViews.products?.hidden)return;
  if(adminProductSearch){adminProductSearch.value='';adminProductSearch.focus({preventScroll:true});}
  selectedAdminCategory='';
  if(adminInventorySort)adminInventorySort.value='recent';
  if(adminInventoryStock)adminInventoryStock.value='all';
  clearAdminProductSearch.hidden=true;
  if(adminInventoryState==='ready')mostrarProductosAdmin();
});

function cargarProductos() {
  if (!productList) return Promise.resolve();
  if (adminInventoryLoad) return adminInventoryLoad;
  if (adminInventoryState !== 'ready') productList.textContent = 'Cargando productos...';

  const request = Promise.resolve().then(async () => {
    try {
      const { data, error } = await supabaseClient.rpc('admin_obtener_productos');
      if (adminInventoryLoad !== request) return;
      if (error) throw error;

      const rows = (data || []).sort((a, b) =>
        new Date(b.created_at || 0) - new Date(a.created_at || 0)
      );
      const unchanged=adminInventoryState==='ready'&&JSON.stringify(adminProducts)===JSON.stringify(rows);
      adminProducts=rows;
      adminInventoryState = 'ready';

      const productCountEl = document.getElementById('productCount');
      if (productCountEl) productCountEl.textContent = adminProducts.length;

      if (!unchanged && !adminViews.products?.hidden && !adminSection?.hidden) {
        cargarCategoriasAdmin();
        mostrarProductosAdmin();
      }
    } catch (error) {
      if (adminInventoryLoad !== request) return;
      adminInventoryState = 'error';
      productList.textContent = 'Error al cargar el inventario: ' + error.message;
      console.error('Error en admin_obtener_productos:', error);
    } finally {
      if (adminInventoryLoad === request) {
        adminInventoryLoad = null;
        actualizarSelectorCategoria();
      }
    }
  });

  adminInventoryLoad = request;
  return request;
}

// ==================================================
// CARGAR DIRECTORIO DE CLIENTES
// ==================================================

async function cargarClientes() {
  const lista=document.getElementById('adminCustomersList');
  const detalle=document.getElementById('adminCustomerDetail');
  if(!lista||adminSection?.hidden||adminViews.customers?.hidden)return;
  const directory=window.apCustomerDirectory;
  const token=directory?.begin();
  const active=()=>directory?directory.isCurrent(token):!adminSection?.hidden&&!adminViews.customers?.hidden;
  if(detalle){detalle.hidden=true;detalle.replaceChildren();}
  lista.hidden=false;lista.textContent='Cargando clientes…';
  try{
    const [{data,error},{data:flags,error:flagError}]=await Promise.all([
      supabaseClient.from('customers').select('id,user_id,full_name,cedula,phone,email,address,barrio,city,notes,created_at')
        .order('created_at',{ascending:false}),
      directory?supabaseClient.rpc('ap_admin_customer_directory_flags'):Promise.resolve({data:[]})
    ]);
    if(!active())return;
    if(error||flagError)throw error||flagError;
    directory?.complete(token,flags);
    adminCustomers=Array.isArray(data)?data:[];
    mostrarClientesAdmin();
  }catch{
    if(!active())return;
    directory?.complete(token,null);
    adminCustomers=[];
    lista.textContent='No pudimos cargar el directorio. Toca Actualizar lista para reintentar.';
  }
}

// ==================================================
// PROTEGER TEXTO HTML
// ==================================================

function escapeHTML(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, caracter => {
    const entidades = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    };

    return entidades[caracter];
  });
}

// ==================================================
// MOSTRAR LISTADO DE CLIENTES
// ==================================================

function mostrarClientesAdmin() {
  const lista = document.getElementById('adminCustomersList');
  if (!lista) return;

  const busqueda = (
    document.getElementById('adminCustomerSearch')?.value || ''
  ).trim().toLowerCase();

  const source=window.apCustomerDirectory?.select(adminCustomers)??adminCustomers;
  const filtrados = source.filter(cliente => {
    return [
      cliente.full_name,
      cliente.cedula,
      cliente.phone,
      cliente.email
    ].some(valor =>
      String(valor || '').toLowerCase().includes(busqueda)
    );
  });

  if (!filtrados.length) {
    lista.innerHTML = `
      <p class="muted">
        ${busqueda
          ? 'No se encontraron clientes.'
          : (window.apCustomerDirectory?.empty()||'Todavía no hay clientes registrados.')}
      </p>
    `;
    return;
  }

  lista.innerHTML = filtrados.map(cliente => `
    <article class="admin-customer-card">
      <div>
        <h3>${escapeHTML(cliente.full_name)}</h3>
        <p>${escapeHTML(cliente.phone || 'Sin teléfono')}</p>
        <small>${escapeHTML(cliente.email || 'Sin correo')}</small>
      </div>

      <button
        type="button"
        class="btn-secondary"
        data-customer-detail="${escapeHTML(cliente.id)}"
      >
        Ver ficha
      </button>
    </article>
  `).join('');
}

// ==================================================
// BUSCADOR DE CLIENTES
// ==================================================

document
  .getElementById('adminCustomerSearch')
  ?.addEventListener('input', mostrarClientesAdmin);

// ==================================================
// EDITAR PRODUCTO
// ==================================================

function editarProducto(product) {
  window.apBack?.before();
  const productIdInput = document.getElementById('productId');
  const formTitle = document.getElementById('formTitle');

  if (productIdInput) productIdInput.value = product.id;
  document.getElementById('productName').value = product.name;
  editingProductCategory = product.category || '';
  if (newProductCategory) newProductCategory.value = '';
  actualizarSelectorCategoria(editingProductCategory ? valorCategoriaExistente(editingProductCategory) : '');
  document.getElementById('productDescription').value = product.description || '';
  document.getElementById('purchasePrice').value = product.purchase_price;
  document.getElementById('salePrice').value = product.sale_price;
  document.getElementById('productStock').value = product.stock;
  editingProductStock=Number(product.stock);

  void window.apProductGallery?.select(product);

  if (formTitle) formTitle.textContent = 'Editar producto';
  if (saveProductBtn) saveProductBtn.textContent = 'Actualizar producto';

  mostrarVistaAdmin('register');
}

// ==================================================
// DESACTIVAR PRODUCTO
// ==================================================

async function desactivarProducto(product) {
  if (!confirm('¿Deseas desactivar este producto?')) return;

  const { error } = await supabaseClient.rpc(
    'admin_desactivar_producto',
    { p_id: product.id }
  );

  if (error) {
    console.error('Error desactivando producto:', error);
    notify('Error: ' + error.message);
    return;
  }

  notify('Producto desactivado');
  await cargarProductos();
}

// ==================================================
// ACTUALIZAR INVENTARIO
// ==================================================

document.getElementById('apLatePayments')
  ?.addEventListener('click',()=>transferModule()?.lateQueue());
document.getElementById('refreshProductsBtn')
  ?.addEventListener('click', cargarProductos);


// ==================================================
// ADMINISTRACIÓN DE PEDIDOS
// ==================================================

async function cargarPedidos() {
  if (cargandoPedidos) return;
  const ordersSession = cartSession;
  const liveOrders = () => ordersSession === cartSession && !adminSection?.hidden;

  const ordersList = document.getElementById('ordersList');
  const ordersMessage = document.getElementById('ordersMessage');
  const ordersCount = document.getElementById('ordersCount');

  if (!ordersList || !ordersMessage || !ordersCount) {
    console.error('No se encontraron los elementos HTML de pedidos.');
    return;
  }

  cargandoPedidos = true;

  ordersMessage.textContent = 'Consultando pedidos...';
  ordersList.replaceChildren();
  ordersCount.textContent = '...';

  try {
    const consultar = (conFotoGuardada) => supabaseClient
      .from('sales')
      .select(`
        id,
        sale_date,
        total,
        payment_type,
        payment_mode,
        payment_method_id,
        status,
        notes,
        shipping_scope, shipping_city, shipping_address, shipping_barrio,

        customers!sales_customer_id_fkey (
          full_name,
          phone,
          email,
          address,
          city,
          barrio
        ),

        sale_items!sale_items_sale_id_fkey (
          id,
          product_id,
          product_name,
          quantity,
          unit_price,
          subtotal
          ${conFotoGuardada ? ', product_image_snapshot, product_snapshot_captured' : ''}
        ),

        sale_payment_proofs!sale_payment_proofs_sale_id_fkey (
          id,
          proof_path,
          status,
          admin_observations,
          created_at
        )
      `)
      .order('sale_date', { ascending: false });

    const exclusions = Promise.resolve()
      .then(()=>supabaseClient.rpc('ap_admin_order_archives'))
      .catch(()=>({error:true}));
    let { data, error } = await consultar(true);
    if (error && ['42703','PGRST204'].includes(error.code) &&
        /product_snapshot_captured|product_image_snapshot/.test(error.message || '')) {
      ({ data, error } = await consultar(false));
    }
    if (error) throw error;

    const orders = data || [];
    if (!liveOrders()) return;
    const [removed] = await Promise.all([
      exclusions, cargarDestinatariosPedidos(orders), cargarRecibosCreditoDirecto(orders), window.apShipping?.loadDeliveryDetails(orders),
      cargarFotosHistoricasPedidosAdmin(orders), window.apCod?.load(orders),
      transferModule()?.adminFlags(orders).catch(()=>{})
    ]);
    if (!liveOrders()) return;
    shipRemovalReady=!removed?.error&&Array.isArray(removed?.data)&&removed.data.every(id=>typeof id==='string');
    if(shipRemovalReady)excludedShippedOrders=new Set(removed.data);
    adminOrders = orders;
    mostrarPedidosAdmin();

    ordersMessage.textContent = adminOrders.length
      ? (shipRemovalReady?'Pedidos consultados correctamente.':'Pedidos cargados. No pudimos comprobar las exclusiones de Despachados.')
      : 'Todavía no tienes pedidos registrados.';

  } catch (error) {
    if(!liveOrders())return;
    console.error('Error consultando pedidos:', error);

    ordersMessage.textContent =
      'No se pudieron cargar los pedidos: ' + error.message;

    const errorElement = document.createElement('p');
    errorElement.className = 'empty';
    errorElement.textContent =
      'Revisa la conexión o los permisos de consulta de pedidos.';

    ordersList.appendChild(errorElement);

  } finally {
    cargandoPedidos = false;
  }
}

// ==================================================
// MOSTRAR PEDIDOS ADMINISTRATIVOS
// ==================================================

function mostrarPedidosAdmin() {
  const ordersList = document.getElementById('ordersList');
  const ordersCount = document.getElementById('ordersCount');
  const categories = document.getElementById('ordersCategories');

  if (!ordersList || !ordersCount || !categories) return;

  const filtro = filtroPedidosAdmin;
  const counts = new Map();
  for (const order of adminOrders) {
    if(order.status==='shipped'&&excludedShippedOrders.has(order.id))continue;
    counts.set(order.status, (counts.get(order.status) ?? 0) + 1);
  }
  let titulo = 'Todos los pedidos';
  for (const button of categories.querySelectorAll('[data-order-filter]')) {
    const value = button.dataset.orderFilter;
    const count = counts.get(value) ?? 0;
    const counter = button.querySelector('[data-order-count]');
    counter.textContent = String(count);
    counter.setAttribute('aria-label', count + (count === 1 ? ' pedido' : ' pedidos'));
    const selected = filtro === value;
    button.setAttribute('aria-pressed', String(selected));
    if (selected) titulo = button.querySelector('[data-order-label]').textContent;
  }
  document.getElementById('ordersCategoryHeading').textContent = titulo;
  document.getElementById('showAllOrdersBtn').setAttribute('aria-pressed', String(!filtro));

  const pedidosFiltrados = adminOrders.filter(order => !filtro ||
    (order.status === filtro && !(filtro==='shipped'&&excludedShippedOrders.has(order.id))));
  ordersCount.textContent = pedidosFiltrados.length + (pedidosFiltrados.length === 1 ? ' pedido' : ' pedidos');
  ordersList.replaceChildren();

  if (!pedidosFiltrados.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';

    empty.textContent = filtro
      ? 'No hay pedidos con este estado.'
      : 'Todavía no tienes pedidos registrados.';

    ordersList.appendChild(empty);
    return;
  }

  pedidosFiltrados.forEach(order => {
    ordersList.appendChild(crearTarjetaPedido(order));
  });
}

// ==================================================
// CREAR TARJETA DE PEDIDO ADMINISTRATIVO
// ==================================================

async function cargarFotosHistoricasPedidosAdmin(orders) {
  const historical = orders.flatMap(order => Array.isArray(order.sale_items) ? order.sale_items : [])
    .filter(item => item.product_snapshot_captured !== true && item.product_id);
  const ids = [...new Set(historical.map(item => item.product_id))];
  const photos = new Map();
  for (let start=0;start<ids.length;start+=300) {
    await Promise.all([start,start+100,start+200].filter(i=>i<ids.length).map(async i=>{
      try {
        const {data,error}=await supabaseClient.rpc('admin_pedido_fotos',{p_product_ids:ids.slice(i,i+100)});
        if(!error)for(const product of data||[])photos.set(product.product_id,product.image_url);
      }catch{}
    }));
  }
  for (const item of historical) item.products = {image_url:photos.get(item.product_id)};
}

function urlFotoPedidoAdmin(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value);
    const base = new URL(SUPABASE_URL);
    if (url.protocol !== 'https:' || url.origin !== base.origin ||
        url.username || url.password ||
        !url.pathname.startsWith('/storage/v1/object/public/productos/')) return null;
    return url.href;
  } catch { return null; }
}

function crearProductoPedidoAdmin(item) {
  const row = document.createElement('div');
  row.className = 'order-line-item';
  const name = item.product_name || 'Producto sin nombre';
  const quantity = Number(item.quantity) || 0;
  const unitPrice = Number(item.unit_price) || 0;
  const subtotal = Number(item.subtotal ?? quantity * unitPrice) || 0;
  const catalogProduct = Array.isArray(item.products) ? item.products[0] : item.products;
  const saved = item.product_snapshot_captured === true;
  const path = urlFotoPedidoAdmin(saved ? item.product_image_snapshot : catalogProduct?.image_url);
  const noPhoto = document.createElement('span');
  noPhoto.className = 'order-line-placeholder';
  noPhoto.textContent = 'Sin foto';

  if (path) {
    const link = document.createElement('a');
    link.className = 'order-line-photo';
    link.href = path;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', 'Abrir foto de '+name);
    const image = document.createElement('img');
    image.loading = 'lazy';
    image.decoding = 'async';
    image.alt = name;
    if(window.apProductGallery?.loadPreview) window.apProductGallery.loadPreview(image,path,()=>link.replaceWith(noPhoto));
    else { image.addEventListener('error',()=>link.replaceWith(noPhoto),{once:true}); image.src=path; }
    link.appendChild(image);
    row.appendChild(link);
  } else row.appendChild(noPhoto);

  const text = document.createElement('div');
  text.className = 'order-line-text';
  const title = document.createElement('strong');
  title.textContent = name;
  const ref = document.createElement('p');
  ref.className = 'order-line-ref';
  ref.textContent = item.product_id ? 'Ref. interna: ' + item.product_id : 'Sin referencia registrada';
  const pack = document.createElement('p');
  pack.textContent = 'Cantidad: ' + quantity + ' · ' + money(unitPrice) + ' c/u';
  const cost = document.createElement('p');
  cost.textContent = 'Subtotal: ' + money(subtotal);
  text.append(title, ref, pack, cost);
  if (path && !saved) {
    const source = document.createElement('small');
    source.className = 'muted';
    source.textContent = 'Foto actual del catálogo';
    text.appendChild(source);
  }
  row.appendChild(text);
  return row;
}

// Changes the administrative queue only, not the status of a sale.
function controlPendienteDespacho(order){
  if(!shipRemovalReady||order.status!=='shipped')return null;
  const session=cartSession;
  const current=()=>session===cartSession&&!adminSection?.hidden;
  const removed=excludedShippedOrders.has(order.id);
  const area=document.createElement('details');area.className='ap-order-removal';
  const heading=document.createElement('summary');heading.textContent=removed?'Quitado de pendientes':'Eliminar de pendientes';
  const note=document.createElement('p');note.className='muted';
  note.textContent=removed?'Esta venta sigue en Ver todos. Quitarla no cambió su estado.':
    'Sale de Despachados. No registra una entrega ni modifica el pago, el inventario o el seguimiento del cliente.';
  const feedback=document.createElement('p');feedback.setAttribute('role','status');feedback.className='message';
  const actions=document.createElement('div');actions.className='ap-order-removal-actions';
  const button=(label,type='button')=>{
    const b=document.createElement('button');b.className='secondary-btn';b.type=type;b.textContent=label;return b;
  };
  area.append(heading,note);
  async function save(remove,observation,main){
    if(!current()||!area.isConnected||main.disabled)return;
    main.disabled=true;feedback.textContent='Guardando…';
    try{
      const {data,error}=await supabaseClient.rpc('ap_admin_order_set_archived',{
        p_sale_id:order.id,p_archived:remove,p_observacion:observation
      });
      if(!current())return;
      if(error||data!==remove)throw Error('queue update');
      if(remove)excludedShippedOrders.add(order.id);else excludedShippedOrders.delete(order.id);
      mostrarPedidosAdmin();
      document.getElementById('ordersMessage').textContent=remove?'Pedido quitado de Despachados.':'Pedido devuelto a Despachados.';
    }catch{
      if(current()&&area.isConnected)feedback.textContent='No se pudo aplicar el cambio. Actualiza Pedidos y vuelve a intentar.';
    }finally{
      if(current()&&main.isConnected)main.disabled=false;
    }
  }
  if(removed){
    const view=button('Ver observación'),restore=button('Volver a Despachados');
    const saved=document.createElement('p');saved.className='ap-order-removal-note';saved.hidden=true;
    view.addEventListener('click',async()=>{
      if(!current()||view.disabled)return;
      view.disabled=true;feedback.textContent='Consultando observación…';
      try{
        const {data,error}=await supabaseClient.rpc('ap_admin_order_archive_note',{p_sale_id:order.id});
        if(!current()||!area.isConnected)return;
        if(error)throw Error('observation');
        saved.textContent=typeof data==='string'&&data.trim()?data:'No hay una observación disponible.';
        saved.hidden=false;feedback.textContent='';
      }catch{if(current()&&area.isConnected)feedback.textContent='No pudimos consultar la observación.';}
      finally{if(current()&&view.isConnected)view.disabled=false;}
    });
    restore.addEventListener('click',()=>void save(false,null,restore));
    actions.append(view,restore);area.append(actions,saved);
  }else{
    const form=document.createElement('form');
    const label=document.createElement('label');label.textContent='Observación (solo administración)';
    const input=document.createElement('textarea');input.name='observacion';input.required=true;input.maxLength=300;input.rows=3;
    input.placeholder='Escribe el motivo por el que lo quitas de pendientes';
    label.append(input);
    const apply=button('Confirmar eliminación de pendientes','submit');
    const cancel=button('Volver sin cambios');
    cancel.addEventListener('click',()=>{if(!apply.disabled){form.reset();input.setCustomValidity('');feedback.textContent='';area.open=false;heading.focus();}});
    input.addEventListener('input',()=>input.setCustomValidity(''));
    form.addEventListener('submit',event=>{
      event.preventDefault();
      const verified=input.value.trim();
      if(!verified||verified.length>300){input.setCustomValidity('Escribe una observación de 1 a 300 caracteres.');input.reportValidity();return;}
      void save(true,verified,apply);
    });
    actions.append(apply,cancel);form.append(label,actions);area.append(form);
  }
  area.append(feedback);
  return area;
}

async function cargarRecibosCreditoDirecto(orders){
  const creditOrders=orders.filter(o=>o.payment_type==='credito'&&cartIdPattern.test(o.id||''));
  const byId=new Map(creditOrders.map(o=>[o.id,o]));
  const ids=[...byId.keys()];
  for(let i=0;i<ids.length;i+=100){
    try{
      const {data,error}=await supabaseClient.rpc('ap_credit_direct_receipts',{p_sale_ids:ids.slice(i,i+100)});
      if(!error&&Array.isArray(data))for(const row of data){const order=byId.get(row?.sale_id);if(order&&row.terms_quote?.terms_version==='AP-CREDITO-DIRECTO-1')order.directCreditReceipt=row;}
    }catch{/* Receipt read failure should not hide ordinary orders. */}
  }
}
function renderReciboCreditoDirecto(container,order,admin=false){
  const receipt=order.directCreditReceipt;
  if(!receipt)return;
  const q=receipt.terms_quote;
  const d=document.createElement('details');d.className='order-delivery-details';
  const title=document.createElement('summary');title.textContent='Condiciones aceptadas del crédito';
  const status=document.createElement('p');
  status.textContent=order.status==='pending'?'Pendiente de aprobación manual. No se ha generado deuda ni cupo nuevo.':
    order.status==='cancelled'?'Solicitud cancelada. No se crearon obligaciones nuevas por una solicitud sin aprobar.':
    'Compra aprobada. Consulta las fechas definitivas y los pagos en Créditos.';
  const amounts=document.createElement('p');amounts.textContent='Total financiado: '+money(Number(q.total))+' · Intereses: 0% E.A. · Cargos: '+money(Number(q.charges));
  const rows=document.createElement('ol');
  for(const row of Array.isArray(q.installments)?q.installments:[]){
    const li=document.createElement('li');li.textContent=money(Number(row.amount))+' · '+row.days_after_approval+' días desde la aprobación';rows.append(li);
  }
  const terms=document.createElement('p');terms.textContent=typeof q.terms_text==='string'?q.terms_text:'';
  const accepted=document.createElement('p');accepted.className='muted';accepted.textContent='Aceptación: '+formatoFecha(receipt.accepted_at);
  d.append(title,status,amounts,rows,terms,accepted);if(admin&&order.status==='pending')d.open=true;container.append(d);
}

function crearTarjetaPedido(order) {
  const card = document.createElement('article');
  card.className = 'product-card order-card';

  const customer = Array.isArray(order.customers)
    ? order.customers[0]
    : order.customers;

  const items = Array.isArray(order.sale_items)
    ? order.sale_items
    : [];

  const title = document.createElement('h3');
  title.textContent =
    'Pedido #' + String(order.id).slice(0, 8);

  const status = document.createElement('p');
  status.className = 'order-status';
  status.textContent = order.payment_type==='credito'&&order.status==='pending'?'Estado: compra a crédito pendiente de aprobación manual':
    'Estado: ' + (etiquetasEstadoPedido[order.status] || order.status);

  const date = document.createElement('p');
  date.textContent = 'Fecha: ' + formatoFecha(order.sale_date);

  const customerNameText = document.createElement('p');
  customerNameText.textContent =
    'Cliente: ' + (customer?.full_name || 'Cliente no disponible');

  const phone = document.createElement('p');
  phone.textContent =
    'Teléfono actual: ' + (customer?.phone || 'No registrado');

  const email = document.createElement('p');
  email.textContent =
    'Correo actual: ' + (customer?.email || 'No registrado');

  const address = document.createElement('p');
  const snapshot = [order.shipping_address,order.shipping_barrio,order.shipping_city].filter(Boolean);
  if (snapshot.length) {
    address.textContent = 'Dirección al hacer el pedido: ' + snapshot.join(', ');
  } else {
    address.textContent = 'Este pedido no tiene una dirección histórica guardada. Confirma el destino con el cliente antes de despachar.';
    const currentAddress = [customer?.address,customer?.barrio,customer?.city].filter(Boolean);
    if (currentAddress.length) {
      const current = document.createElement('small');
      const lineBreak = document.createElement('br');
      current.textContent = 'Dirección actual del perfil (referencia): ' + currentAddress.join(', ');
      address.append(lineBreak,current);
    }
  }

  const productsTitle = document.createElement('strong');
  productsTitle.textContent = 'Productos del pedido';

  const itemsContainer = document.createElement('div');
  itemsContainer.className = 'order-items';

  if (!items.length) {
    const noItems = document.createElement('p');
    noItems.textContent =
      'No hay productos asociados a este pedido.';

    itemsContainer.appendChild(noItems);
  }

  items.forEach(item => itemsContainer.appendChild(crearProductoPedidoAdmin(item)));

  const payment = document.createElement('p');
  payment.textContent =
    'Tipo de pago: ' +
    (order.payment_type || 'Pendiente de definir');

  const total = document.createElement('strong');
  total.textContent = 'Total del pedido: ' + money(order.total);

  const contact = document.createElement('details');
  contact.className = 'order-delivery-details';
  const contactToggle = document.createElement('summary');
  contactToggle.textContent = 'Datos de entrega y contacto';
  contact.append(contactToggle);
  if(order.entregaDireccion)window.apShipping?.renderDeliveryDetails(contact,order);
  else contact.append(address,phone,email);
  mostrarDestinatarioPedido(contact,order);

  card.append(
    title,
    status,
    date,
    customerNameText,
    productsTitle,
    itemsContainer,
    contact,
    payment,
    total
  );

  window.apCod?.renderDiscount(total,order);
  renderReciboCreditoDirecto(card,order,true);
  const paymentMode = document.createElement('p');

  if (order.payment_type === 'contado') {
    paymentMode.textContent =
      'Modalidad: ' +
      (order.payment_mode === 'transferencia'
        ? 'Transferencia o consignación'
        : order.payment_mode === 'contra_entrega'
          ? 'Pago contra entrega'
          : 'No especificada');

    card.appendChild(paymentMode);
    window.apCod?.render(card,order);
  }

  
  if (
    order.payment_type === 'contado' &&
    order.payment_mode === 'transferencia'
  ) {

    const proofData = order.sale_payment_proofs;

    const proof = Array.isArray(proofData)
      ? proofData[0] || null
      : proofData || null;

    const proofTitle = document.createElement('strong');

    proofTitle.textContent = 'Comprobante de pago';

    card.appendChild(proofTitle);

    const proofStatus = document.createElement('p');

    const proofLabels = {
      pending: 'Pendiente de revisión',
      approved: 'Aprobado',
      rejected: 'Rechazado'
    };

    proofStatus.textContent = proof

      ? 'Estado: ' +
        (proofLabels[proof.status] || proof.status)

      : 'No se encontró el comprobante.';

    card.appendChild(proofStatus);

    if (proof?.admin_observations) {

      const observations = document.createElement('p');

      observations.textContent =
        'Observaciones: ' + proof.admin_observations;

      card.appendChild(observations);

    }

    if (proof?.proof_path) {

      const viewButton = document.createElement('button');

      viewButton.type = 'button';

      viewButton.className = 'secondary-btn';

      viewButton.textContent = 'Ver comprobante';

      viewButton.addEventListener('click', async () => {

        viewButton.disabled = true;

        viewButton.textContent = 'Abriendo comprobante...';

        try {

          const { data, error } = await supabaseClient
            .storage
            .from('comprobantes_compras')
            .createSignedUrl(proof.proof_path, 60);

          if (error) throw error;

          if (!data?.signedUrl) {

            throw new Error(
              'No se pudo generar el enlace.'
            );

          }

          window.open(
            data.signedUrl,
            '_blank',
            'noopener'
          );

        } catch (error) {

          console.error(
            'Error abriendo comprobante:',
            error
          );

          notify(
            'No se pudo abrir el comprobante: ' +
            error.message
          );

        } finally {

          viewButton.disabled = false;

          viewButton.textContent = 'Ver comprobante';

        }

      });

      card.appendChild(viewButton);

      if (proof.status === 'pending') {

        const actions = document.createElement('div');

        actions.className = 'checkout-actions';

        const approveButton =
          document.createElement('button');

        approveButton.type = 'button';

        approveButton.className = 'primary-btn';

        approveButton.textContent =
          'Aprobar comprobante';

        const rejectButton =
          document.createElement('button');

        rejectButton.type = 'button';

        rejectButton.className = 'secondary-btn';

        rejectButton.textContent =
          'Rechazar comprobante';

        approveButton.addEventListener('click', async () => {

          if (
            !confirm(
              '¿Confirmas que el comprobante de este pedido es válido?'
            )
          ) return;

          approveButton.disabled = true;
          rejectButton.disabled = true;

          approveButton.textContent = 'Aprobando...';

          try {

            const operation=()=>supabaseClient.rpc('admin_aprobar_comprobante_compra',{
              p_sale_id:order.id,p_observaciones:null
            });
            const answer=await (transferModule()?.approve(order,operation)??operation());
            if(answer===null)return;
            const {error}=answer;

            if (error) throw error;

            notify(
              'Comprobante aprobado correctamente.'
            );

            await cargarPedidos();

          } catch (error) {

            console.error(
              'Error aprobando comprobante:',
              error
            );

            notify(
              'No se pudo aprobar: ' +
              error.message
            );

          } finally {

            approveButton.disabled = false;
            rejectButton.disabled = false;

            approveButton.textContent =
              'Aprobar comprobante';

          }

        });

        rejectButton.addEventListener('click', async () => {

          const observaciones = prompt(
            'Indica el motivo del rechazo del comprobante:'
          );

          if (observaciones === null) return;

          if (!observaciones.trim()) {

            notify(
              'Debes indicar el motivo del rechazo.'
            );

            return;
          }

          approveButton.disabled = true;
          rejectButton.disabled = true;

          rejectButton.textContent = 'Rechazando...';

          try {

            const { error } = await supabaseClient.rpc(

              'admin_rechazar_comprobante_compra',

              {
                p_sale_id: order.id,
                p_observaciones: observaciones.trim()
              }

            );

            if (error) throw error;

            notify('Comprobante rechazado.');

            await cargarPedidos();

          } catch (error) {

            console.error(
              'Error rechazando comprobante:',
              error
            );

            notify(
              'No se pudo rechazar: ' +
              error.message
            );

          } finally {

            approveButton.disabled = false;
            rejectButton.disabled = false;

            rejectButton.textContent =
              'Rechazar comprobante';

          }

        });

        actions.append(
          approveButton,
          rejectButton
        );

        card.appendChild(actions);

      }
    }
  }



// ==================================================
// OBSERVACIONES DEL PEDIDO
// ==================================================

  if (order.notes) {
    const notes = document.createElement('p');
    notes.textContent = 'Observaciones: ' + order.notes;
    card.appendChild(notes);
  }

// ==================================================
// ACTUALIZACIÓN DE ESTADOS
// ==================================================


  void window.apShipping?.guideBox(card,order,true);

  const nextStates = siguientesEstadosPedido[order.status] || [];

  if (nextStates.length) {
    const actionContainer = document.createElement('div');
    actionContainer.className = 'order-actions';

    const select = document.createElement('select');
    select.className = 'order-status-select';
    select.setAttribute('aria-label', 'Nuevo estado del pedido');

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Selecciona el siguiente estado';

    select.appendChild(placeholder);

    nextStates.forEach(nextStatus => {
      const option = document.createElement('option');
      option.value = nextStatus;
      option.textContent = order.payment_type==='credito'&&order.status==='pending'&&nextStatus==='confirmed'?'Aprobar compra a crédito':etiquetasEstadoPedido[nextStatus];
      select.appendChild(option);
    });

    const updateButton = document.createElement('button');
    updateButton.type = 'button';
    updateButton.className = 'secondary-btn';
    updateButton.textContent = order.payment_type==='credito'&&order.status==='pending'?'Aprobar compra a crédito':'Actualizar estado';

    updateButton.addEventListener('click', async () => {
      if (!select.value) {
        notify('Selecciona el nuevo estado del pedido.');
        return;
      }

      if(order.payment_type==='credito'&&order.status==='pending'&&select.value==='confirmed'&&!confirm('¿Apruebas manualmente este pedido a crédito por '+money(order.total)+'? Se generarán las cuotas y, si hace falta, se aumentará el cupo por el valor necesario.'))return;
      await actualizarEstadoPedido(
        order.id,
        select.value,
        updateButton
      );
    });

    actionContainer.append(select, updateButton);
    card.appendChild(actionContainer);
  }

  if (
    ['pending', 'confirmed', 'preparing'].includes(order.status)
  ) {
    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'secondary-btn';
    cancelButton.textContent = order.payment_type==='credito'&&order.status==='pending'?'Rechazar compra a crédito':'Cancelar pedido';

    cancelButton.addEventListener('click', async () => {
      const accepted = confirm(
        '¿Deseas cancelar este pedido?\n\n' +
        'Esta acción devolverá al inventario las unidades ' +
        'de los productos del pedido.\n\n' +
        'El pedido quedará marcado como cancelado y no podrá reactivarse.'
      );

      if (!accepted) return;

      await actualizarEstadoPedido(
        order.id,
        'cancelled',
        cancelButton
      );
    });

    card.appendChild(cancelButton);
  }

  const removal=controlPendienteDespacho(order);
  if(removal)card.appendChild(removal);
  return card;
}


// ==================================================
// ACTUALIZAR ESTADO DEL PEDIDO
// ==================================================

async function actualizarEstadoPedido(saleId, nuevoEstado, button) {
  if (procesandoPedido) return;

  procesandoPedido = true;

  if (button) {
    button.disabled = true;
    button.textContent = 'Procesando...';
  }

  try {
    const { error } = await supabaseClient.rpc(
      'admin_actualizar_estado_pedido',
      {
        p_sale_id: saleId,
        p_estado: nuevoEstado
      }
    );

    if (error) throw error;

    notify(
      nuevoEstado === 'cancelled'
        ? 'Pedido cancelado. Inventario actualizado.'
        : 'Estado del pedido actualizado.'
    );

    await cargarPedidos();

    if (nuevoEstado === 'cancelled') {
      await cargarProductos();
    }

  } catch (error) {
    console.error('Error actualizando pedido:', error);

    notify('No se pudo actualizar el pedido: ' + error.message);

    if (button) {
      button.disabled = false;
      button.textContent =
        nuevoEstado === 'cancelled'
          ? 'Cancelar pedido'
          : 'Actualizar estado';
    }

  } finally {
    procesandoPedido = false;
  }
}

// ==================================================
// ACTUALIZAR Y FILTRAR PEDIDOS ADMINISTRATIVOS
// ==================================================

document.getElementById('refreshOrdersBtn')
  ?.addEventListener('click', cargarPedidos);

document.getElementById('ordersCategories')?.addEventListener('click', event => {
  const button = event.target.closest('[data-order-filter]');
  if (!button || !event.currentTarget.contains(button)) return;
  filtroPedidosAdmin = button.dataset.orderFilter;
  mostrarPedidosAdmin();
});

document.getElementById('showAllOrdersBtn')?.addEventListener('click', () => {
  filtroPedidosAdmin = '';
  mostrarPedidosAdmin();
});

// ==================================================
// PEDIDOS DEL CLIENTE
// ==================================================

async function cargarPedidosCliente() {
  if (cargandoPedidosCliente||customerSection?.hidden) return;
  const ordersSession=cartSession;
  const ordersLive=()=>ordersSession===cartSession&&!customerSection?.hidden;

  cargandoPedidosCliente = true;

  if (customerOrdersMessage) {
    customerOrdersMessage.textContent = 'Consultando tus pedidos...';
  }

  if (!customerOrders.length) {
    if(customerOrdersCount)customerOrdersCount.textContent = 'Consultando...';
    customerOrdersList?.replaceChildren();
  }

  try {
    const { data: userData, error: userError } =
      await apReadAuthUser();

    if(!ordersLive())return;
    if (userError) throw userError;

    const user = userData?.user;
    if(!user||user.id!==cartOwner){
      customerOrders=[];customerOrdersList?.replaceChildren();
    }

    if (!user || user.id!==cartOwner) {
      throw new Error(
        'Tu sesión no está activa. Inicia sesión nuevamente.'
      );
    }

    const { data: customer, error: customerError } =
      await apReadCustomerId(user.id);

    if(!ordersLive())return;
    if (customerError) {
      if (customerError.code === 'PGRST116') {
        throw new Error(
          'No encontramos tu registro de cliente. Contacta al administrador.'
        );
      }

      throw customerError;
    }

    if (!customer) {
      throw new Error(
        'No encontramos tu información de cliente.'
      );
    }

    const { data, error } = await supabaseClient
      .from('sales')
      .select(`
        id,
        sale_date,
        total,
        payment_type,
        payment_mode,
        payment_method_id,
        status,
        delivered_at,
        repayment_frequency,
        shipping_scope, shipping_city,

        sale_items!sale_items_sale_id_fkey (
          id,
          product_name,
          quantity,
          unit_price,
          subtotal
        ),

        sale_payment_proofs (
          id,
          proof_path,
          status,
          admin_observations,
          created_at
        )
      `)
      .eq('customer_id', customer.id)
      .order('sale_date', { ascending: false });

    if(!ordersLive())return;
    if (error) throw error;

    if(!Array.isArray(data)||data.some(row=>!row||!cartIdPattern.test(row.id||'')))
      throw new Error('No recibimos una lista válida de pedidos.');
    const orders = data;
    await Promise.all([cargarDestinatariosPedidos(orders), cargarRecibosCreditoDirecto(orders), window.apShipping?.loadDeliveryDetails(orders),
      cargarBonosPedidosCliente(orders),
      transferModule()?.loadOrders(orders).catch(()=>{})]);
    if(!ordersLive())return;
    mostrarPedidosCliente(orders);
    customerOrders=orders;
    focusNewCustomerOrder();
    document.getElementById('apOrdersNextAction')?.remove();
    const first=orders.find(row=>['pending','confirmed','preparing','shipped'].includes(row.status));
    if(first && customerOrdersList){
      const next=document.createElement('section');
      next.id='apOrdersNextAction';
      next.className='ap-orders-next';
      const title=document.createElement('h3');
      title.textContent='Tu pedido en curso';
      const label=document.createElement('p');
      const note={pending:'Puedes consultar el avance del pedido y del pago.',confirmed:'Confirmamos tu pedido. Te avisaremos cuando avance.',preparing:'Estamos gestionando el envío.',shipped:'Tu pedido está en camino. Confirma la recepción cuando ya lo tengas.'};
      label.textContent=note[first.status];
      const act=document.createElement('button');
      act.type='button';act.className='secondary-btn';act.textContent='Ver pedido #'+String(first.id).slice(0,8);
      act.addEventListener('click',()=>{
        const target=[...customerOrdersList.querySelectorAll('[data-ap-customer-order]')].find(card=>card.dataset.apCustomerOrder===first.id);
        abrirDetallePedidoCliente(target,'start');
      });
      next.append(title,label,act);
      customerOrdersList.prepend(next);
    }

    if (customerOrdersMessage) {
      customerOrdersMessage.textContent =
        customerOrders.length ? '' : 'Aún no tienes pedidos.';
    }

  } catch (error) {
    if(!ordersLive())return;
    console.error(
      'Error consultando pedidos del cliente:',
      error
    );

    if(customerOrders.length){
      if(customerOrdersMessage)customerOrdersMessage.textContent='No pudimos actualizar tus pedidos. Ves la última información cargada. Intenta nuevamente.';
      return;
    }

    if (customerOrdersCount) {
      customerOrdersCount.textContent = '';
    }

    if (customerOrdersMessage) {
      customerOrdersMessage.textContent =
        'No pudimos consultar tus pedidos en este momento.';
    }

    customerOrdersList?.replaceChildren();

    if (customerOrdersList) {
      const message = document.createElement('p');
      message.className = 'customer-empty';
      message.textContent =
        'No fue posible cargar tus pedidos. Intenta nuevamente.';

      customerOrdersList.appendChild(message);
    }

  } finally {
    if(ordersSession===cartSession)cargandoPedidosCliente = false;
  }
}

// ==================================================
// MOSTRAR LOS PEDIDOS DEL CLIENTE
// ==================================================

function mostrarPedidosCliente(orders) {
  if (!customerOrdersList) return;

  const openIds=new Set([...customerOrdersList.querySelectorAll('.ap-order-fold[open]')]
    .map(fold=>fold.closest('[data-ap-customer-order]')?.dataset.apCustomerOrder));
  if(customerOrderMicroSession!==cartSession){
    customerOrderMicroSession=cartSession;customerOrderMicro.clear();
  }
  const previous=new Map([...customerOrdersList.querySelectorAll('[data-ap-customer-order]')]
    .map(node=>[node.dataset.apCustomerOrder,node.querySelector('.ap-order-summary-status')]));
  const cards=document.createDocumentFragment(),changed=[];
  for(const order of orders){
    const card=crearTarjetaPedidoCliente(order,openIds.has(order.id));
    if(customerOrderMicro.observe(order.id,order.status)&&!customerOrdersView?.hidden&&
       window.apOrderMicro.visible(previous.get(order.id)))changed.push(card);
    cards.append(card);
  }
  customerOrdersList.replaceChildren(cards);
  for(const card of changed)window.apOrderMicro.pulse(card.querySelector('.ap-order-summary-status'));

  if (customerOrdersCount) {
    customerOrdersCount.textContent =
      `${orders.length} ${orders.length===1?'pedido':'pedidos'}`;
  }

  if (!orders.length) {
    const empty = document.createElement('p');
    empty.className = 'customer-empty';

    empty.textContent =
      'Cuando compres, aquí podrás seguir tu pedido y consultar el estado del pago.';
    const browse=document.createElement('button');
    browse.type='button';
    browse.className='primary-btn';
    browse.textContent='Explorar el catálogo';
    browse.addEventListener('click',()=>{
      mostrarVistaCliente('catalog');
      document.querySelector('[data-customer-view="catalog"]')?.focus({preventScroll:true});
      customerCatalogView?.scrollIntoView({block:'start'});
    });
    customerOrdersList.append(empty,browse);
    return;
  }

}


// ==================================================
// CRÉDITOS DEL CLIENTE Y CONSULTA DESDE ADMIN
// ==================================================

async function cargarCreditosCliente(
  targetCustomerId = null,
  targetContainerId = null
) {
  if (cargandoCreditosCliente) return;

  const contenedor = targetContainerId
    ? document.getElementById(targetContainerId)
    : customerCreditsContent;

  if (!contenedor) return;

  const creditViewSession=cartSession;
  const balanceRead=targetCustomerId?null:beginCustomerCreditRead();
  cargandoCreditosCliente = true;

  contenedor.textContent =
    'Consultando información de créditos...';

  try {
    let customerId = targetCustomerId;
    let authUserId = null;

    const { data: userData, error: userError } =
      await apReadAuthUser();

    if (userError) throw userError;

    const user = userData.user;

    if (!user) {
      throw new Error(
        'Tu sesión no está activa. Inicia sesión nuevamente.'
      );
    }

    authUserId = user.id;

    if (!customerId) {
      const { data: customer, error: customerError } =
        await apReadCustomerId(user.id);

      if (customerError) throw customerError;

      customerId = customer.id;
    }

    const [
      { data: account, error: accountError },
      { data: creditos, error: creditosError },
      { data: applications, error: applicationsError }
    ] = await Promise.all([
      supabaseClient
        .from('credit_accounts')
        .select(`
          approved_limit,
          used_balance,
          available_balance,
          account_status,
          total_verified_payments
        `)
        .eq('customer_id', customerId)
        .maybeSingle(),
      supabaseClient
        .from('credits')
        .select(`
          id,
          principal,
          interest_rate,
          interest_amount,
          total_amount,
          paid_amount,
          status,
          created_at,
          repayment_frequency,
          installment_count,
          installments (
            id,
            installment_number,
            due_date,
            amount,
            paid_amount,
            status
          )
        `)
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false }),
      targetCustomerId ? Promise.resolve({data:null,error:null}) : supabaseClient
        .from('credit_applications')
        .select(`
          id,
          reviewed_at,
          requested_limit,
          status,
          admin_observations,
          created_at
        `)
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false })
        .limit(1)
    ]);
    if (accountError) throw accountError;
    if (creditosError) throw creditosError;
    if (applicationsError) throw applicationsError;
    if (creditViewSession !== cartSession) return;

    if (!targetCustomerId) {
      pintarResumenCupoCliente(account,balanceRead);
      const solicitud = applications?.[0] || null;
      const corrigiendo = solicitud?.status === 'correction_required';
      const puedeRetirar = ['pending','correction_required'].includes(solicitud?.status);
      const cupoVigente=account?.account_status==='active'&&Number(account.approved_limit)>0;
      const estadoCuenta={active:'Activa',suspended:'Suspendida',rejected:'No aprobada',pending:'Pendiente'};

      let contenido = '';

      // La continuación de esta función sigue en la parte 17.



// ==================================================
// MOSTRAR INFORMACIÓN DEL CUPO
// ==================================================

if (account) {
  contenido += `
    <div class="customer-detail-section">
      <h3>Mi cupo de crédito</h3>

      <p>Cupo aprobado:
        <strong>${money(account.approved_limit)}</strong>
      </p>

      <p>Crédito utilizado:
        <strong>${money(account.used_balance)}</strong>
      </p>

      <p>Saldo disponible:
        <strong>${money(account.available_balance)}</strong>
      </p>

      <p>Estado de la cuenta:
        <strong>${escapeHTML(estadoCuenta[account.account_status]||account.account_status)}</strong>
      </p>
      ${cupoVigente?'<p class="muted">Puedes usar tu cupo en el pago de una compra o solicitar una aprobación manual si necesitas más.</p>':''}
    </div>
  `;
} else {
  contenido += `
    <div class="customer-detail-section">
      <h3>Mi cupo de crédito</h3>
      <p>Tu primera compra a crédito será revisada por AP. El cupo inicial se establece por el valor financiado al aprobarla.</p>
    </div>
  `;
}

// ==================================================
// MOSTRAR ESTADO DE LA SOLICITUD
// ==================================================

if (solicitud) {
  const estados = {
    pending: 'Pendiente de revisión',
    approved: 'Aprobada',
    rejected: 'Rechazada',
    cancelled: 'Cancelada',
    correction_required: 'Requiere correcciones'
  };

  contenido += `
    <div class="customer-detail-section">
      <h3>Historial de la solicitud anterior</h3>

      <p>Cupo solicitado:
        <strong>${money(solicitud.requested_limit)}</strong>
      </p>

      <p>Estado:
        <strong>${escapeHTML(
          estados[solicitud.status] || solicitud.status
        )}</strong>
      </p>

      ${
        solicitud.admin_observations
          ? `<p>Observaciones: ${escapeHTML(
              solicitud.admin_observations
            )}</p>`
          : ''
      }
      ${puedeRetirar ? '<button type="button" class="secondary-btn" id="withdrawCreditApplication">Cancelar solicitud</button><p id="withdrawCreditMessage" class="message" aria-live="polite"></p>' : ''}
    </div>
  `;
}
  contenido += `
    <div class="customer-detail-section">
      <h3>Compras a crédito</h3>
      <p>Elige un producto del catálogo, inicia tu pedido y selecciona <strong>Comprar a crédito</strong>. No necesitas enviar fotografías ni solicitar cupo por separado. AP revisa manualmente tu compra. Si la aprueba, encontrarás las cuotas en esta sección.</p>
      <p class="muted">Si el valor supera el cupo disponible, también puedes solicitar la aprobación manual. Mantén tus pagos al día para volver a comprar a crédito.</p>
      <button type="button" id="apDirectCreditCatalog" class="primary-btn">Explorar catálogo</button>
    </div>
  `;
// ==================================================
// INSERTAR INFORMACIÓN EN PANTALLA
// ==================================================

contenedor.innerHTML = contenido;
contenedor.querySelector('#apDirectCreditCatalog')?.addEventListener('click',()=>mostrarVistaCliente('catalog'));

const retirar = contenedor.querySelector('#withdrawCreditApplication');
retirar?.addEventListener('click', async () => {
  if (retirar.disabled || !window.confirm('¿Cancelar esta solicitud de crédito? No se modificarán tus créditos ni saldos. Podrás presentar una solicitud nueva.')) return;
  retirar.disabled = true;
  const message = contenedor.querySelector('#withdrawCreditMessage');
  try {
    const {data,error} = await supabaseClient.rpc('ap_cliente_cancelar_solicitud',{
      p_application_id:solicitud.id,p_expected_status:solicitud.status,
      p_expected_review:solicitud.reviewed_at
    });
    if (error || !data) throw error || new Error('No se confirmó la cancelación.');
    notify('Solicitud cancelada.');
    if (!customerSection?.hidden && !customerCreditsView?.hidden) await cargarCreditosCliente();
  } catch (error) {
    message.textContent = error?.code === 'P0001' ? error.message : 'No se confirmó la cancelación. Actualiza antes de reintentar.';
    retirar.disabled = false;
  }
});

// ==================================================
// FINALIZAR VISTA DEL CLIENTE
// ==================================================

return;
}

// ==================================================
// VISTA DETALLADA PARA EL ADMINISTRADOR
// ==================================================

const listaCreditos = creditos || [];
let html = '';

if (account) {
  html += `
    <div class="customer-credit-summary">

      <div class="customer-credit-metric">
        <span>Cupo aprobado</span>
        <strong>${money(account.approved_limit)}</strong>
      </div>

      <div class="customer-credit-metric">
        <span>Crédito utilizado</span>
        <strong>${money(account.used_balance)}</strong>
      </div>

      <div class="customer-credit-metric">
        <span>Saldo disponible</span>
        <strong>${money(account.available_balance)}</strong>
      </div>

      <div class="customer-credit-metric">
        <span>Pagos verificados</span>
        <strong>${money(account.total_verified_payments)}</strong>
      </div>

      <p class="muted">
        Estado de la cuenta:
        ${escapeHTML(account.account_status || 'Sin estado')}
      </p>

    </div>
  `;
} else {
  html += `
    <p class="muted">
      Este cliente todavía no tiene una cuenta de crédito registrada.
    </p>
  `;
}

if (!listaCreditos.length) {
  html += `
    <p class="muted">
      No hay créditos registrados para este cliente.
    </p>
  `;
}

html += listaCreditos.map(credito => {
  const cuotas = credito.installments || [];
  const anulado = status => status==='cancelled'||status==='canceled';
  const creditoAnulado = anulado(credito.status);
  const saldoCredito = creditoAnulado ? 0 : cuotas.length
    ? cuotas.reduce((total,cuota)=>total+(anulado(cuota.status)?0:Math.max(0,
        Number(cuota.amount || 0)-Number(cuota.paid_amount || 0))),0)
    : Math.max(0,Number(credito.total_amount || 0)-Number(credito.paid_amount || 0));

  return `
    <article class="customer-credit-card">

      <div class="customer-credit-card-header">
        <strong>Crédito</strong>
        <span>${escapeHTML(creditoAnulado?'Anulado':credito.status || 'Sin estado')}</span>
      </div>

      <div class="customer-credit-data">

        <p>
          Fecha:
          ${escapeHTML(
            new Date(credito.created_at).toLocaleDateString('es-CO')
          )}
        </p>

        <p>Capital: ${money(credito.principal)}</p>
        <p>Intereses: ${money(credito.interest_amount)}</p>
        <p>Total: ${money(credito.total_amount)}</p>
        <p>Pagado: ${money(credito.paid_amount)}</p>
        <p>${creditoAnulado?'Crédito anulado · no se cobra':'Saldo pendiente: '+money(saldoCredito)}</p>

        <p>
          Frecuencia:
          ${escapeHTML(
            (credito.repayment_frequency || 'No definida')
              .replace(/_/g, ' ')
          )}
        </p>

        <p>
          Número de cuotas:
          ${Number(credito.installment_count) || cuotas.length}
        </p>

      </div>

      <h4>Cuotas</h4>

      ${
        cuotas.length
          ? `
            <div class="customer-installments">

              ${cuotas
                .sort((a, b) =>
                  Number(a.installment_number) -
                  Number(b.installment_number)
                )
                .map(cuota => `
                  <div class="customer-installment">

                    <strong>
                      Cuota ${Number(cuota.installment_number) || '-'}
                    </strong>

                    <span>
                      ${creditoAnulado||anulado(cuota.status)?'Fecha original:':'Vence:'}
                      ${escapeHTML(
                        new Date(cuota.due_date+'T12:00:00Z')
                          .toLocaleDateString('es-CO', {timeZone:'UTC'})
                      )}
                    </span>

                    <span>Valor: ${money(cuota.amount)}</span>
                    <span>Pagado: ${money(cuota.paid_amount)}</span>

                    <span>
                      ${creditoAnulado||anulado(cuota.status)?'Cuota anulada · no se cobra':
                        'Saldo: '+money(Math.max(0,Number(cuota.amount || 0)-Number(cuota.paid_amount || 0)))}
                    </span>

                    <span>
                      Estado:
                      ${escapeHTML(creditoAnulado||anulado(cuota.status)?'Anulada':cuota.status || 'Sin estado')}
                    </span>

                  </div>
                `).join('')}

            </div>
          `
          : '<p class="muted">Este crédito no tiene cuotas registradas.</p>'
      }

    </article>
  `;
}).join('');

contenedor.innerHTML = html;

} catch (error) {
  if (creditViewSession !== cartSession) return;
  console.error('ERROR AL CARGAR CRÉDITOS:', error);

  if (contenedor === customerCreditsContent && !targetCustomerId) {
    const aviso = document.createElement('div');
    aviso.className = 'ap-credit-load-error';
    const texto = document.createElement('p');
    texto.setAttribute('role', 'status');
    texto.textContent = 'No pudimos consultar tus créditos. Vuelve a intentarlo.';
    const reintentar = document.createElement('button');
    reintentar.type = 'button';
    reintentar.className = 'secondary-btn';
    reintentar.textContent = 'Volver a intentar';
    reintentar.addEventListener('click', () => void cargarCreditosCliente());
    aviso.append(texto, reintentar);
    contenedor.replaceChildren(aviso);
  } else {
    contenedor.textContent = error.message || 'No fue posible consultar los créditos.';
  }

} finally {
  cargandoCreditosCliente = false;
}
}


// ==================================================
// CONFIRMAR RECEPCIÓN DEL PEDIDO
// ==================================================

async function confirmarRecepcionPedido(saleId, button, national=false) {
  if (!national && !confirm(
    '¿Confirmas que ya recibiste este pedido?\n\n' +
    'Al confirmar, el pedido quedará registrado como entregado.'
  )) {
    return;
  }

  button.disabled = true;
  button.textContent = 'Confirmando recepción...';

  try {
    let data;
    if(national){
      if(!window.apShipping?.confirmReceipt)throw new Error('No se pudo abrir la confirmación. Vuelve a abrir la app.');
      data=await window.apShipping.confirmReceipt(saleId);
      if(data===null){button.disabled=false;button.textContent='Confirmar que recibí mi pedido';return;}
    }else{
      const result=await supabaseClient.rpc('confirmar_entrega_pedido_cliente',{p_sale_id:saleId});
      if(result.error)throw result.error;
      data=result.data;
    }

    if (data !== true) {
      throw new Error(
        'No fue posible confirmar la recepción del pedido.'
      );
    }

    notify('¡Recepción confirmada! Gracias por tu compra.');

await cargarPedidosCliente();

if (customerAPeopleTab && !customerAPeopleTab.hidden) {

  const deseaCalificar = confirm(
    '¿Te gustaría calificar tu compra y compartir tu experiencia en APeople?'
  );

  if (deseaCalificar) {

    mostrarVistaCliente('apeople', {
      pedidoId: saleId,
      vista: 'experiences'
    });

  }
}

  } catch (error) {
    console.error('Error confirmando entrega:', error);

    notify('No se pudo confirmar la entrega: ' + error.message);

    button.disabled = false;
    button.textContent = 'Confirmar que recibí mi pedido';
  }
}

// ==================================================
// CREAR TARJETA DE SEGUIMIENTO DEL CLIENTE
// ==================================================

async function cargarBonosPedidosCliente(orders) {
  if(!orders.length) return;
  try {
    const {data,error}=await supabaseClient.rpc('ap_referrals_order_discounts',{p_sales:orders.slice(0,100).map(o=>o.id)});
    if(error || !Array.isArray(data)) return;
    const discounts=new Map(data.map(d=>[d.sale_id,Number(d.discount)]));
    for(const order of orders) order.referralDiscount=discounts.get(order.id);
  } catch { /* Unavailable metadata must not block access to orders. */ }
}
function crearTarjetaPedidoCliente(order,expanded=false) {
  const card = document.createElement('article');
  card.className = 'customer-order-card';
  if(typeof order.id==='string'&&cartIdPattern.test(order.id)){
    card.dataset.apCustomerOrder=order.id;
    card.tabIndex=-1;
  }

  const fold=document.createElement('details');
  fold.className='ap-order-fold';
  fold.open=expanded;
  const summary=document.createElement('summary');
  const label=(value,cls)=>{
    const span=document.createElement('span');
    span.className=cls;
    span.textContent=value;
    return span;
  };
  const orderStatus=etiquetasEstadoPedido[order.status]||'Estado no disponible';
  const orderTitle='Pedido #'+String(order.id).slice(0,8);
  const summaryMain=label('','ap-order-summary-main');
  summaryMain.append(label(orderTitle,'ap-order-summary-title'),label(orderStatus,'ap-order-summary-status'));
  const cta=label('','ap-order-summary-cta');
  cta.append(label('Ver detalles','ap-order-show'),label('Ocultar detalles','ap-order-hide'));
  summary.append(summaryMain,label('Total: '+money(order.total),'ap-order-summary-total'),cta);
  const details=document.createElement('div');
  details.className='ap-order-details';
  fold.append(summary,details);
  window.apOrderMicro.bind(fold,details);
  card.append(fold);

  const date = document.createElement('p');
  date.textContent =
    'Fecha: ' + formatoFecha(order.sale_date);

  const status = document.createElement('div');
  status.className = 'customer-order-status';

  status.textContent =
    'Estado: ' +
    (etiquetasEstadoPedido[order.status] || 'Estado no disponible');

  const progress = document.createElement('div');
  progress.className = 'customer-order-progress';

  const estados = [
    'pending',
    'confirmed',
    'preparing',
    'shipped',
    'delivered'
  ];

  const nombresEstados = estados.map(estado => etiquetasEstadoPedido[estado]);

  const currentIndex = estados.indexOf(order.status);

  if (order.status === 'cancelled') {
    const cancelled = document.createElement('p');
    cancelled.className = 'customer-order-cancelled';
    cancelled.textContent = 'Este pedido fue cancelado.';

    progress.appendChild(cancelled);

  } else {
    estados.forEach((state, index) => {
      const step = document.createElement('div');
      step.className = 'customer-order-step';

      if (currentIndex >= index) {
        step.classList.add('completed');
      }

      if (currentIndex === index) {
        step.classList.add('current');
        step.setAttribute('aria-current','step');
      }

      const circle = document.createElement('span');
      circle.className = 'customer-order-circle';

      circle.textContent =
        currentIndex >= index ? '✓' : String(index + 1);

      const label = document.createElement('small');
      label.textContent = nombresEstados[index];

      step.append(circle, label);
      progress.appendChild(step);
    });
  }

  const productsTitle = document.createElement('strong');
  productsTitle.textContent = 'Productos de tu pedido';

  const itemsContainer = document.createElement('div');
  itemsContainer.className = 'customer-order-items';

  const items = Array.isArray(order.sale_items)
    ? order.sale_items
    : [];

  if (!items.length) {
    const emptyItems = document.createElement('p');
    emptyItems.textContent =
      'No hay productos asociados a este pedido.';

    itemsContainer.appendChild(emptyItems);
  }

  items.forEach(item => {
    const row = document.createElement('p');

    const quantity = Number(item.quantity) || 0;
    const price = Number(item.unit_price) || 0;

    const subtotal =
      Number(item.subtotal) || quantity * price;

    row.textContent =
      `${item.product_name || 'Producto'} · ` +
      `${quantity} unidad(es) · ${money(subtotal)}`;

    itemsContainer.appendChild(row);
  });


// ==================================================
// FORMA DE PAGO Y TOTAL DEL PEDIDO
// ==================================================

const payment = document.createElement('p');

payment.textContent =
  'Forma de pago: ' +
  (order.payment_type || 'Pendiente de definir');

if (order.payment_type === 'contado' && order.payment_mode) {
  payment.textContent +=
    ' · Modalidad: ' +
    (order.payment_mode === 'transferencia'
      ? 'Transferencia o consignación'
      : 'Pago contra entrega');
}

if (order.repayment_frequency) {
  payment.textContent +=
    ' · Frecuencia: ' +
    (order.repayment_frequency === 'weekly'
      ? 'Semanal'
      : 'Quincenal');
}

const total = document.createElement('strong');
total.className = 'customer-order-total';
total.textContent = 'Total: ' + money(order.total);

// ==================================================
// AGREGAR INFORMACIÓN A LA TARJETA
// ==================================================

details.append(
  date,
  status,
  progress,
  productsTitle,
  itemsContainer,
  payment,
  total
);
renderReciboCreditoDirecto(details,order);
if (order.referralDiscount > 0) {
  const discount=document.createElement('p');
  discount.textContent='Bono de referidos: −'+money(order.referralDiscount);
  total.before(discount);
}

if(order.payment_type==='contado' && order.payment_mode==='transferencia'){
  const proofs=Array.isArray(order.sale_payment_proofs)?order.sale_payment_proofs:[order.sale_payment_proofs].filter(Boolean);
  const proof=proofs.slice().sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))[0];
  if(proof){
    const paymentStatus=document.createElement('p');
    const state={pending:'Recibimos tu comprobante. Está en revisión.',approved:'Tu pago fue verificado.',rejected:'Tu comprobante no fue aprobado.'}[proof.status];
    if(state){
      paymentStatus.className='ap-order-payment-status';
      paymentStatus.textContent='Pago: '+state;
      total.after(paymentStatus);
      if(proof.status==='rejected' && proof.admin_observations){
        const note=document.createElement('p');
        note.textContent='Motivo: '+proof.admin_observations;
        paymentStatus.after(note);
      }
    }
  }
}

// ==================================================
window.apShipping?.renderDeliveryDetails(details,order);
mostrarDestinatarioPedido(details, order);
void window.apShipping?.guideBox(details,order);
transferModule()?.customerBox(details,order,cargarPedidosCliente);

// CONFIRMAR RECEPCIÓN DEL PEDIDO
// ==================================================

// Solo aparece cuando el pedido está enviado.
// El administrador no puede confirmar la entrega.

if (order.status === 'shipped') {
  const deliveryButton = document.createElement('button');

  deliveryButton.type = 'button';
  deliveryButton.className = 'customer-delivery-confirm';

  deliveryButton.textContent =
    'Confirmar que recibí mi pedido';

  deliveryButton.addEventListener('click', () => {
    confirmarRecepcionPedido(order.id, deliveryButton, order.shipping_scope==='national');
  });

  details.appendChild(deliveryButton);
}

// ==================================================
// RECEPCIÓN CONFIRMADA Y ACCESO A APEOPLE
// ==================================================

if (order.status === 'delivered' && order.delivered_at) {
  const delivered = document.createElement('p');

  delivered.textContent =
    'Recepción confirmada: ' +
    formatoFecha(order.delivered_at);

  details.appendChild(delivered);

  const accesoAPeople = document.getElementById(
    'customerAPeopleTab'
  );

  if (accesoAPeople && !accesoAPeople.hidden) {
    const calificar = document.createElement('button');

    calificar.type = 'button';

    calificar.className =
      'primary-btn apeople-order-review-btn';

    calificar.textContent = '★ Calificar mi compra';

    calificar.addEventListener('click', () => {
      mostrarVistaCliente('apeople', {
        pedidoId: order.id,
        vista: 'experiences'
      });
    });

    details.appendChild(calificar);
  }
}

// ==================================================
// DEVOLVER TARJETA DEL PEDIDO
// ==================================================

window.apPosventa?.mount(details,order);
return card;

}


// ==================================================
// CARRITO FLOTANTE DEL CLIENTE
// ==================================================

// Shared local-cart action. It never cancels, creates or updates an order.
function montarLimpiezaCarrito(target, options) {
  if (!target) return null;
  const makeButton = (text, className) => {
    const button=document.createElement('button');
    button.type='button';
    button.className=className;
    button.textContent=text;
    return button;
  };
  const open=makeButton('Limpiar carrito','secondary-btn');
  const box=document.createElement('div');
  box.id=target.id+'Question';
  box.className='ap-cart-clear-question';
  box.hidden=true;
  open.setAttribute('aria-expanded','false');
  open.setAttribute('aria-controls',box.id);
  const question=document.createElement('p');
  question.textContent='¿Quitar todos los productos del carrito?';
  const actions=document.createElement('div');
  actions.className='ap-cart-clear-actions';
  const keep=makeButton('Conservar productos','secondary-btn');
  const remove=makeButton('Sí, limpiar carrito','primary-btn');
  actions.append(keep,remove);
  box.append(question,actions);
  target.classList.add('ap-cart-clear');
  target.append(open,box);
  let pending=false;
  function reset() {
    box.hidden=true;
    open.setAttribute('aria-expanded','false');
  }
  function update() {
    target.hidden=!options.canClear();
    if(target.hidden)reset();
  }
  open.addEventListener('click',()=>{
    if(pending||!options.canClear())return;
    box.hidden=false;
    open.setAttribute('aria-expanded','true');
    keep.focus();
  });
  keep.addEventListener('click',()=>{
    if(pending)return;
    reset();
    open.focus({preventScroll:true});
  });
  remove.addEventListener('click',async()=>{
    if(pending||box.hidden||!options.canClear())return;
    pending=true;
    remove.disabled=keep.disabled=true;
    try{
      if(await options.clear()){
        reset();
        const focus=options.focusAfter?.();
        if(focus?.isConnected&&!focus.closest('dialog:not([open]), [hidden]'))focus.focus({preventScroll:true});
      }
    }finally{
      pending=false;
      remove.disabled=keep.disabled=false;
      update();
    }
  });
  update();
  return {update,reset};
}

let limpiarCarritoClienteUI=null;

function prepararInterfazCarrito() {
  if (document.getElementById('customerCartModal')) {
    const fabExisting = document.getElementById('customerCartFab');

    if (fabExisting) fabExisting.hidden = false;

    return;
  }

  const styles = document.createElement('style');
  styles.id = 'customerCartStyles';

  styles.textContent = `
    #customerCartFab {
      position: fixed !important;
      right: 18px !important;
      bottom: calc(85px + env(safe-area-inset-bottom)) !important;
      z-index: 10000 !important;
    }

    #customerCartFab svg {
      width: 29px;
      height: 29px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `;

  document.head.appendChild(styles);

  const fab = document.createElement('button');
  fab.type = 'button';
  fab.id = 'customerCartFab';
  fab.setAttribute('aria-label', 'Abrir mi carrito');

  fab.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="9" cy="21" r="1"></circle>
      <circle cx="19" cy="21" r="1"></circle>
      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
    </svg>
    <span id="cartFloatingCount">0</span>
  `;

  document.body.appendChild(fab);

  // ==================================================
  // VENTANA DEL CARRITO
  // ==================================================

  const modal = document.createElement('div');

  modal.id = 'customerCartModal';
  modal.hidden = true;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Mi carrito de compras');

  modal.innerHTML = `
    <section id="customerCartPanel">

      <header id="customerCartHeader">
        <h2>Mi carrito de compras</h2>

        <button
          type="button"
          id="closeCustomerCart"
          aria-label="Cerrar carrito"
        >
          ×
        </button>
      </header>

      <div id="cartItems">
        <p class="cart-empty">
          Todavía no has agregado productos.
        </p>
      </div>

      <div class="cart-total">
        <span>Total estimado:</span>
        <span id="cartTotal">$0</span>
      </div>

      <button
        type="button"
        id="confirmOrderBtn"
        disabled
      >
        Continuar con la entrega
      </button>

      <div id="customerCartClearTools"></div>

      <div id="checkoutArea" hidden>

        <h3>Finalizar compra</h3>

        <div id="checkoutDeliveryStep">
          <fieldset class="ap-delivery-fields">
            <legend><strong>Datos de entrega</strong></legend>
            <p class="muted">Escribe adónde enviamos este pedido. No cambiaremos los datos de tu perfil.</p>
            <label for="checkoutDeliveryCity">Ciudad o municipio en Colombia</label>
            <input id="checkoutDeliveryCity" autocomplete="off" maxlength="120" required placeholder="Ej.: Cartago, Valle del Cauca">
            <label for="checkoutDeliveryAddress">Dirección de entrega</label>
            <input id="checkoutDeliveryAddress" autocomplete="off" maxlength="300" required>
            <label for="checkoutDeliveryBarrio">Barrio</label>
            <input id="checkoutDeliveryBarrio" autocomplete="off" maxlength="120" required>
            <label for="checkoutDeliveryPhone">Teléfono de contacto para la entrega</label>
            <input id="checkoutDeliveryPhone" autocomplete="off" type="tel" maxlength="30" required>
            <label for="checkoutDeliveryReference">Punto de referencia (opcional)</label>
            <input id="checkoutDeliveryReference" autocomplete="off" maxlength="300">
            <label for="checkoutDeliveryInstructions">Instrucciones de entrega (opcional)</label>
            <textarea id="checkoutDeliveryInstructions" autocomplete="off" maxlength="300" rows="2"></textarea>
          </fieldset>
        <fieldset id="checkoutRecipient" class="ap-delivery-recipient">
          <legend><strong>¿Quién recibirá el pedido?</strong></legend>
          <label class="checkout-option">
            <input type="radio" name="checkoutRecipientMode" value="anyone">
            <span>Puede recibirlo cualquier persona en la dirección de entrega</span>
          </label>
          <label class="checkout-option">
            <input type="radio" name="checkoutRecipientMode" value="named">
            <span>Lo recibirá una persona específica</span>
          </label>
          <div id="checkoutRecipientNameArea" hidden>
            <label for="checkoutRecipientName">Nombre de quien recibe</label>
            <input type="text" id="checkoutRecipientName" autocomplete="off" maxlength="100">
          </div>
        </fieldset>
          <button id="checkoutConfirmDelivery" type="button">Confirmar datos y continuar al pago</button>
        </div>
        <div id="checkoutPaymentStep" hidden>
          <div id="apShippingCheckout" class="ap-shipping-box" role="status"></div>
          <button id="checkoutEditDelivery" class="secondary-btn" type="button">Cambiar datos de entrega</button>
          <p>Selecciona cómo deseas pagar tu pedido.</p>
          <p id="checkoutCreditAvailability" class="muted" role="status" hidden></p>
        <div id="checkoutPaymentOptions">

          <label class="checkout-option">
            <input
              type="radio"
              name="checkoutPaymentType"
              value="contado"
              checked
            >

            <span>
              <strong>Pago de contado</strong>
              <small>
                Selecciona uno de los medios de pago disponibles.
              </small>
            </span>
          </label>

          <label class="checkout-option">
            <input
              type="radio"
              name="checkoutPaymentType"
              value="credito"
            >

            <span>
              <strong>Comprar a crédito</strong>
              <small>
                Disponible en Cartago, sujeto a revisión y aprobación manual de AP.
              </small>
            </span>
          </label>

        </div>

        <div id="checkoutMethodArea"></div>



        <div class="checkout-summary">
          <span>Resumen de tu compra</span>

          <div id="checkoutSummaryItems"></div>

          <strong id="checkoutSummaryTotal">$0</strong>
        </div>

        <div class="checkout-actions">

          <button
            type="button"
            id="checkoutSubmitBtn"
          >
            Confirmar pedido
          </button>

        </div>
        </div>
        <div class="checkout-back-actions">
          <button type="button" id="checkoutBackBtn" class="secondary-btn">Volver al carrito</button>
        </div>

        <p
          id="checkoutMessage"
          class="checkout-message"
        ></p>

      </div>

      <p id="cartMessage" role="status"></p>

    </section>
  `;

  document.body.appendChild(modal);

  limpiarCarritoClienteUI=montarLimpiezaCarrito(document.getElementById('customerCartClearTools'),{
    canClear:()=>!checkoutAbierto&&!enviandoPedido&&(carrito.size>0||cartPending.size>0),
    clear:async()=>{
      const session=cartSession;
      await cartReady;
      if(session!==cartSession||modal.hidden||checkoutAbierto||enviandoPedido)return false;
      carrito.clear();
      cartPending.clear();
      storeCustomerCart();
      renderizarCarrito();
      const message=document.getElementById('cartMessage');
      if(message)message.textContent='Carrito limpio.';
      return true;
    },
    focusAfter:()=>document.getElementById('closeCustomerCart')
  });

  // ==================================================
  // EVENTOS DEL CARRITO
  // ==================================================

  fab.addEventListener('click', abrirCarrito);

  document.getElementById('closeCustomerCart')
    ?.addEventListener('click', cerrarCarrito);

  modal.addEventListener('click', event => {
    if (event.target === modal) cerrarCarrito();
  });

  document.getElementById('cartItems')
    ?.addEventListener('click', event => {
      const button = event.target.closest(
        'button[data-action]'
      );

      if (!button) return;

      const action = button.dataset.action;
      const productId = button.dataset.id;

      if (action === 'increase') {
        cambiarCantidad(productId, 1);
      }

      if (action === 'decrease') {
        cambiarCantidad(productId, -1);
      }

      if (action === 'remove') {
        quitarDelCarrito(productId);
      }
    });

  document.getElementById('confirmOrderBtn')
    ?.addEventListener('click', abrirCheckout);

  document.getElementById('checkoutBackBtn')
    ?.addEventListener('click', volverAlCarrito);

  document.getElementById('checkoutSubmitBtn')
    ?.addEventListener('click', confirmarPedido);

  document.querySelectorAll(
    'input[name="checkoutPaymentType"]'
  ).forEach(input => {
    input.addEventListener('change', async () => {
      tipoPagoSeleccionado = input.value;
      await actualizarOpcionesCheckout();
    });
  });

  document.addEventListener(
    'keydown',
    manejarEscapeCarrito
  );
}


// ==================================================
// ABRIR Y CERRAR CARRITO
// ==================================================

// Feedback visual sobre cambios ya realizados; no se espera ninguna animación.
const apCartMotion = (() => {
  const preference=window.matchMedia('(prefers-reduced-motion: reduce)');
  const active=new Map();
  function stopWithin(root){
    for(const [target,animation] of active){
      if(!root||target===root||root.contains(target)){
        active.delete(target);animation.cancel();
      }
    }
  }
  preference.addEventListener?.('change',()=>{if(preference.matches)stopWithin();});
  const frames={
    quantity:[{opacity:.78,transform:'scale(.92)'},{opacity:1,transform:'scale(1)'}],
    removed:[{opacity:.9,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],
    open:[{opacity:.9,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}]
  };
  function play(target,kind){
    if(!target||document.hidden||preference.matches||!target.isConnected||typeof target.animate!=='function')return;
    const old=active.get(target);if(old){active.delete(target);old.cancel();}
    try{
      const animation=target.animate(frames[kind],{duration:kind==='open'?165:135,easing:'cubic-bezier(.2,.75,.25,1)'});
      active.set(target,animation);
      const done=()=>{if(active.get(target)===animation)active.delete(target);};
      animation.onfinish=done;animation.oncancel=done;
    }catch{} // Visual only; no cart action depends on animation support.
  }
  return {play,stopWithin};
})();

function apCustomerCartFeedback(productId,removed,focusAction){
  const modal=document.getElementById('customerCartModal');
  const list=document.getElementById('cartItems');
  if(!modal||modal.hidden||!list)return;
  const row=list.querySelector('[data-ap-cart-product="'+CSS.escape(String(productId))+'"]');
  if(removed)apCartMotion.play(list,'removed');
  else apCartMotion.play(row?.querySelector('[data-ap-cart-quantity]'),'quantity');
  // The current render replaces the control, so restore the exact keyboard
  // focus where it still exists; after a removal use a remaining control.
  if(focusAction){
    const target=row?.querySelector('[data-action="'+focusAction+'"]')||
      list.querySelector('button[data-action]')||document.getElementById('closeCustomerCart');
    target?.focus({preventScroll:true});
  }
}

function abrirCarrito() {
  const modal = document.getElementById('customerCartModal');
  if (!modal) return;

  const wasHidden=modal.hidden;
  modal.hidden = false;
  renderizarCarrito();
  if(!cartReadDone||cartPending.size)void hydrateCustomerCart();
  if(wasHidden)apCartMotion.play(document.getElementById('customerCartPanel'),'open');
}

function cerrarCarrito() {
  const modal = document.getElementById('customerCartModal');

  if (modal) {modal.hidden = true;apCartMotion.stopWithin(modal);}
  limpiarCarritoClienteUI?.reset();
}

function manejarEscapeCarrito(event) {
  if (event.key === 'Escape') cerrarCarrito();
}

// ==================================================
// AGREGAR PRODUCTOS AL CARRITO
// ==================================================

function agregarAlCarrito(product, quantity = 1, feedbackButton = null) {
  if(customerSection?.hidden||enviandoPedido)return;
  const existente = carrito.get(product.id);
  if(!existente&&!cartPending.has(product.id)&&new Set([...carrito.keys(),...cartPending.keys()]).size>=CART_PRODUCT_LIMIT){
    notify('El carrito admite hasta 100 productos diferentes.');return;
  }
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>CART_QUANTITY_LIMIT-(existente?.quantity||0)){
    notify('Llegaste al máximo de unidades por producto.');return;
  }

  if (existente) {
    existente.quantity += quantity;
  } else {
    carrito.set(product.id, {
      product,
      quantity
    });
  }

  checkoutAbierto = false;

  const checkoutArea = document.getElementById('checkoutArea');

  if (checkoutArea) checkoutArea.hidden = true;

  storeCustomerCart();
  renderizarCarrito();

  if(feedbackButton) apCatalogConfirmAdded(feedbackButton, 'cartFloatingCount');
  else notify('Producto agregado al carrito');
  return true;
}

// ==================================================

async function agregarCompartidoAlCarritoCliente(product, isCurrent, quantity = 1){
  const owner=cartOwner, session=cartSession;
  await cartReady;
  if(!isCurrent()||!owner||owner!==cartOwner||session!==cartSession||customerSection?.hidden||enviandoPedido)return 'view';
  if(!cartIdPattern.test(product?.id)||product.available!==true)return 'stock';
  const currentQuantity=carrito.get(product.id)?.quantity||cartPending.get(product.id)||0;
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>CART_QUANTITY_LIMIT-currentQuantity)return 'quantity';
  if(!currentQuantity&&new Set([...carrito.keys(),...cartPending.keys()]).size>=CART_PRODUCT_LIMIT)return 'limit';
  reconcileCustomerCart([product]);
  return agregarAlCarrito(product, quantity)?'added':'view';
}

// CAMBIAR CANTIDAD
// ==================================================

function cambiarCantidad(productId, cambio) {
  if(customerSection?.hidden||enviandoPedido)return;
  const item = carrito.get(productId);
  if (!item) return;
  if(cambio>0&&item.quantity>=CART_QUANTITY_LIMIT){
    notify('Llegaste al máximo de unidades por producto.');return;
  }
  const focusAction=document.activeElement?.dataset.id===productId?document.activeElement.dataset.action:null;
  const previous=item.quantity;
  item.quantity += cambio;

  if (item.quantity <= 0) {
    carrito.delete(productId);
  }

  storeCustomerCart();
  renderizarCarrito();
  if(item.quantity!==previous)apCustomerCartFeedback(productId,item.quantity<=0,focusAction);
}

// ==================================================
// ELIMINAR PRODUCTO DEL CARRITO
// ==================================================

function quitarDelCarrito(productId) {
  if(customerSection?.hidden||enviandoPedido)return;
  const focusAction=document.activeElement?.dataset.id===productId?document.activeElement.dataset.action:null;
  const removed=carrito.delete(productId);
  cartPending.delete(productId);
  storeCustomerCart();

  renderizarCarrito();
  if(removed)apCustomerCartFeedback(productId,true,focusAction);

  notify('Producto eliminado del carrito');
}

// ==================================================
// CALCULAR TOTAL
// ==================================================

function calcularTotalCarrito() {
  return Array.from(carrito.values()).reduce(
    (sum, item) =>
      sum +
      Number(item.product.sale_price) * item.quantity,
    0
  );
}

// ==================================================
// MOSTRAR CARRITO
// ==================================================

function renderizarCarrito() {
  const cartItems = document.getElementById('cartItems');
  const cartTotal = document.getElementById('cartTotal');

  const confirmButton = document.getElementById(
    'confirmOrderBtn'
  );

  const floatingCount = document.getElementById(
    'cartFloatingCount'
  );

  let cantidadTotal = [...cartPending.values()].reduce((sum,n)=>sum+n,0);

  carrito.forEach(item => {
    cantidadTotal += item.quantity;
  });

  if (floatingCount) {
    floatingCount.textContent = cantidadTotal;
  }

  if (!cartItems || !cartTotal || !confirmButton) return;
  showRegisteredCodRecovery();
  limpiarCarritoClienteUI?.update();

  apCartMotion.stopWithin(cartItems);
  cartItems.replaceChildren();

  if (carrito.size === 0) {
    const empty = document.createElement('p');

    empty.className = 'cart-empty';

    empty.textContent =
      !cartReadDone||cartPending.size?'Verificando tus productos guardados…':'Todavía no has agregado productos.';

    cartItems.appendChild(empty);
  }

  carrito.forEach((item, productId) => {
    const product = item.product;
    const quantity = item.quantity;

    const subtotal =
      Number(product.sale_price) * quantity;

    const row = document.createElement('div');
    row.className = 'cart-item';
    row.dataset.apCartProduct=productId;

    if (product.image_url) {
      const image = document.createElement('img');

      image.src = product.image_url;
      image.alt = apCatalogDisplayName(product);

      image.onerror = () => {
        image.hidden = true;
      };

      row.appendChild(image);
    }

    const info = document.createElement('div');
    info.className = 'cart-item-info';

    const name = document.createElement('strong');
    name.textContent = apCatalogDisplayName(product);

    const price = document.createElement('small');

    price.textContent =
      `${money(product.sale_price)} c/u · Subtotal: ${money(subtotal)}`;

    const controls = document.createElement('div');
    controls.className = 'cart-controls';

    const decrease = document.createElement('button');

    decrease.type = 'button';
    decrease.textContent = '−';
    decrease.dataset.action = 'decrease';
    decrease.dataset.id = productId;

    const quantityText = document.createElement('span');
    quantityText.dataset.apCartQuantity='';
    quantityText.style.display='inline-block';
    quantityText.textContent = quantity;

    const increase = document.createElement('button');

    increase.type = 'button';
    increase.textContent = '+';
    increase.dataset.action = 'increase';
    increase.dataset.id = productId;

    controls.append(
      decrease,
      quantityText,
      increase
    );

    info.append(
      name,
      price,
      controls
    );

    const remove = document.createElement('button');

    remove.type = 'button';
    remove.className = 'cart-remove';
    remove.textContent = 'Quitar';
    remove.dataset.action = 'remove';
    remove.dataset.id = productId;

    row.append(info, remove);

    cartItems.appendChild(row);
  });

  cartTotal.textContent = money(
    calcularTotalCarrito()
  );

  if(cartPending.size){
    const retry=document.createElement('button');
    retry.type='button';retry.className='secondary-btn';retry.textContent='Verificar carrito guardado';
    retry.addEventListener('click',()=>void hydrateCustomerCart());cartItems.append(retry);
  }
  confirmButton.disabled =
    carrito.size === 0 || enviandoPedido || !cartReadDone || cartPending.size>0;

  if (checkoutAbierto) {
    actualizarResumenCheckout();
  }
}

// ==================================================
// ABRIR CHECKOUT
// ==================================================

async function abrirCheckout() {
  if (carrito.size === 0 || enviandoPedido || !cartReadDone || cartPending.size) return;
  document.getElementById('customerOrderResult')?.remove();

  checkoutAbierto = true;
  limpiarCarritoClienteUI?.update();
  checkoutShippingGeneration++;

  tipoPagoSeleccionado = 'contado';
medioPagoSeleccionado = '';
modalidadContadoSeleccionada = '';
comprobanteCompraSeleccionado = null;
frecuenciaSeleccionada = '';

  document.querySelectorAll(
    'input[name="checkoutPaymentType"]'
  ).forEach(input => {
    input.checked = input.value === 'contado';
  });

  const cartItemsEl = document.getElementById('cartItems');
  const cartTotalEl = document.querySelector('.cart-total');
  const confirmOrderBtnEl = document.getElementById('confirmOrderBtn');
  const checkoutAreaEl = document.getElementById('checkoutArea');
  const cartMessageEl = document.getElementById('cartMessage');

  if (cartItemsEl) cartItemsEl.hidden = true;
  if (cartTotalEl) cartTotalEl.hidden = true;
  if (confirmOrderBtnEl) confirmOrderBtnEl.hidden = true;
  if (checkoutAreaEl) checkoutAreaEl.hidden = false;
  if (cartMessageEl) cartMessageEl.textContent = '';

  actualizarResumenCheckout();

  const checkoutSubmit=document.getElementById('checkoutSubmitBtn');
  if(checkoutSubmit)checkoutSubmit.disabled=true;
  document.getElementById('checkoutMethodArea')?.replaceChildren();
  const paymentOptions=document.querySelectorAll('input[name="checkoutPaymentType"]');
  paymentOptions.forEach(option=>{option.disabled=true;});
  const recipient = document.getElementById('checkoutRecipient');
  if (recipient) {
    recipient.querySelectorAll('input[type="radio"]').forEach(input => { input.checked=false; });
    const name=document.getElementById('checkoutRecipientName');
    const nameArea=document.getElementById('checkoutRecipientNameArea');
    if(name){name.value='';name.disabled=true;}
    if(nameArea)nameArea.hidden=true;
    recipient.onchange=(event)=>{
      if(event.target.name!=='checkoutRecipientMode')return;
      const named=event.target.value==='named';
      if(name)name.disabled=!named;
      if(nameArea)nameArea.hidden=!named;
      if(named)name?.focus();
    };
  }
  resetCheckoutDeliveryInputs();
  document.getElementById('checkoutConfirmDelivery').onclick=()=>void prepararPagoConDestino();
  document.getElementById('checkoutEditDelivery').onclick=()=>editarEntregaCheckout();
  editarEntregaCheckout();

}

function resetCheckoutDeliveryInputs(){
  for(const suffix of ['City','Address','Barrio','Phone','Reference','Instructions']){
    const field=document.getElementById('checkoutDelivery'+suffix);
    if(field)field.value='';
  }
  for(const option of document.querySelectorAll('input[name="checkoutRecipientMode"]'))option.checked=false;
  const name=document.getElementById('checkoutRecipientName');
  if(name){name.value='';name.disabled=true;}
  const nameArea=document.getElementById('checkoutRecipientNameArea');
  if(nameArea)nameArea.hidden=true;
}

let bonoCheckout = { available: 0, use: false, credit: null };
function totalBonoCheckout() {
  const gross = Math.round(calcularTotalCarrito() * 100);
  const off = bonoCheckout.use ? Math.round(gross / 10) : 0;
  return { gross: gross / 100, off: off / 100, net: (gross - off) / 100 };
}
function actualizarBonoCheckout() {
  const summary = document.getElementById('checkoutSummaryTotal');
  if (!summary) return;
  let panel = document.getElementById('apCheckoutCoupon');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'apCheckoutCoupon';
    const couponLabel = document.createElement('label');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.style.width = 'auto';
    const copy = document.createElement('span');
    copy.id = 'apCheckoutCouponLabel';
    couponLabel.append(check, copy);
    const hint = document.createElement('p');
    hint.className = 'muted';
    hint.id = 'apCheckoutCouponHint';
    panel.append(couponLabel, hint);
    summary.insertAdjacentElement('beforebegin',panel);
    check.addEventListener('change', () => {
      if (enviandoPedido) { check.checked = bonoCheckout.use; return; }
      bonoCheckout.use = check.checked;
      if (actualizarCupoConBono()) void actualizarOpcionesCheckout();
      else actualizarResumenCheckout();
    });
  }
  const check = panel.querySelector('input');
  const context = window.apShipping?.get();
  const local = context?.shipping_scope === 'local';
  const paymentStep = document.getElementById('checkoutPaymentStep');
  const transfer = tipoPagoSeleccionado === 'contado' && modalidadContadoSeleccionada === 'transferencia';
  const canUse = Boolean(local && !transfer && bonoCheckout.available > 0 && paymentStep && !paymentStep.hidden);
  panel.hidden = !(paymentStep && !paymentStep.hidden && bonoCheckout.available > 0);
  if (!canUse) bonoCheckout.use = false;
  check.disabled = !canUse;
  check.checked = bonoCheckout.use;
  panel.querySelector('#apCheckoutCouponLabel').textContent = ' Usar un bono del 10%';
  const { off } = totalBonoCheckout();
  panel.querySelector('#apCheckoutCouponHint').textContent = !local || transfer
    ? 'Los bonos solo se pueden usar a crédito o contra entrega. No aplican a transferencias.'
    : off > 0 ? 'Descuento en productos: ' + money(off) : 'Un bono por pedido. No aplica sobre el envío.';
}
function actualizarCupoConBono() {
  const context = window.apShipping?.get();
  const prior = window.apShipping?.confirmed();
  const credit = bonoCheckout.credit;
  if (!credit || !prior || context?.shipping_scope !== 'local') return false;
  const available = credit.available_balance != null ? Number(credit.available_balance) : null;
  const insufficient = Number.isFinite(available) && available < totalBonoCheckout().net;
  const canCredit = credit.eligible;
  window.apShipping.approveCheckout(prior.delivery,prior.receiver,canCredit);
  const option = document.querySelector('input[name="checkoutPaymentType"][value="credito"]');
  if (option) option.disabled = !canCredit;
  const info = document.getElementById('checkoutCreditAvailability');
  if (info && credit.eligible) {
    info.hidden = !insufficient;
    info.textContent = insufficient ? 'Este pedido requiere que AP apruebe manualmente el valor solicitado. Aún no se amplía tu cupo.' : '';
  }
  if (tipoPagoSeleccionado !== 'credito' || canCredit) return false;
  tipoPagoSeleccionado = 'contado';
  modalidadContadoSeleccionada = '';
  frecuenciaSeleccionada = '';
  if (option) option.checked = false;
  const contado = document.querySelector('input[name="checkoutPaymentType"][value="contado"]');
  if(contado) contado.checked=true;
  return true;
}
function editarEntregaCheckout(){
  if(enviandoPedido)return;
  checkoutShippingGeneration++;
  window.apShipping?.reset();
  document.getElementById('checkoutPaymentStep').hidden=true;
  document.getElementById('checkoutDeliveryStep').hidden=false;
  document.getElementById('checkoutConfirmDelivery').disabled=false;
  document.querySelectorAll('#checkoutDeliveryStep fieldset').forEach(field=>{field.disabled=false;});
  document.getElementById('checkoutSubmitBtn').disabled=true;
  document.getElementById('checkoutCreditAvailability').hidden=true;
  document.getElementById('checkoutMethodArea')?.replaceChildren();
  document.getElementById('checkoutMessage').textContent='';
  bonoCheckout = { available: 0, use: false, credit: null };
  tipoPagoSeleccionado='contado';
  actualizarResumenCheckout();
  modalidadContadoSeleccionada='';
  medioPagoSeleccionado='';
  comprobanteCompraSeleccionado=null;
  frecuenciaSeleccionada='';
  for(const option of document.querySelectorAll('input[name="checkoutPaymentType"]')){
    option.disabled=true;
    option.checked=option.value==='contado';
  }
}

function leerDatosEntregaCheckout(){
  const field=id=>(document.getElementById('checkoutDelivery'+id)?.value||'').trim();
  const datos={city:field('City'),address:field('Address'),barrio:field('Barrio'),phone:field('Phone'),reference:field('Reference'),instructions:field('Instructions')};
  if(datos.city.length<2||datos.city.length>120||datos.address.length<3||datos.address.length>300||
     datos.barrio.length<2||datos.barrio.length>120||datos.reference.length>300||datos.instructions.length>300){
    throw new Error('Completa la ciudad, la dirección y el barrio para este pedido.');
  }
  const digits=datos.phone.replace(/\D/g,'');
  if(datos.phone.length>30||!/^[+0-9(). -]+$/.test(datos.phone)||digits.length<7||digits.length>15){
    throw new Error('Escribe un teléfono de contacto válido para esta entrega.');
  }
  return datos;
}

async function prepararPagoConDestino(){
  if(!checkoutAbierto||enviandoPedido)return;
  const message=document.getElementById('checkoutMessage');
  const next=document.getElementById('checkoutConfirmDelivery');
  if(next.disabled)return;
  let delivery,receiver;
  try{delivery=leerDatosEntregaCheckout();receiver=leerDestinatarioCheckout();}
  catch(error){message.textContent=error.message;return;}
  const generation=++checkoutShippingGeneration;
  next.disabled=true;
  document.querySelectorAll('#checkoutDeliveryStep fieldset').forEach(field=>{field.disabled=true;});
  message.textContent='Validando la ciudad de entrega…';
  try{
    if(!window.apShipping?.checkout) throw new Error('Vuelve a abrir la app para comprobar tu destino.');
    const shipping=await window.apShipping.checkout(delivery,receiver);
    if(!checkoutAbierto||generation!==checkoutShippingGeneration)return;
    if(!shipping||shipping.shipping_scope==='unknown')throw new Error('No se pudo confirmar la ciudad de entrega. Revisa los datos e intenta de nuevo.');
    const national=shipping.shipping_scope==='national';
    let credit={eligible:false,reason:'unavailable'};
    if(!national){
      try{
        const out=await supabaseClient.rpc('ap_checkout_direct_credit_status');
        if(!out.error&&out.data&&typeof out.data.eligible==='boolean')credit=out.data;
      }catch{/* El pago de contado sigue disponible. */}
    }
    if(!checkoutAbierto||generation!==checkoutShippingGeneration)return;
    const available=credit.available_balance!=null?Number(credit.available_balance):null;
    const insufficient=Number.isFinite(available)&&available<calcularTotalCarrito();
    const canCredit=credit.eligible;
    window.apShipping.approveCheckout(delivery,receiver,canCredit);
    const canCheckout=!national||shipping.national_enabled===true;
    if(national&&canCheckout)modalidadContadoSeleccionada='transferencia';
    for(const option of document.querySelectorAll('input[name="checkoutPaymentType"]')){
      option.disabled=!canCheckout||(option.value==='credito'&&(national||!canCredit));
      if(option.value==='credito')option.closest('label').hidden=national;
    }
    const info=document.getElementById('checkoutCreditAvailability');
    const reasons={
      overdue:'No puedes comprar a crédito mientras tengas cuotas vencidas. Puedes pagar de contado o ponerte al día en Créditos.',
      inactive:'Tu cuenta de crédito no está activa. Consulta Ayuda AP o paga de contado.',
      unavailable:'No pudimos verificar el crédito. El pago de contado sigue disponible.'
    };
    info.hidden=national||(canCredit&&!insufficient);
    info.textContent=insufficient&&credit.eligible?'Este pedido requiere que AP apruebe manualmente el valor solicitado. Aún no se amplía tu cupo.':reasons[credit.reason]||reasons.unavailable;
    document.getElementById('checkoutPaymentStep').hidden=false;
    document.getElementById('checkoutDeliveryStep').hidden=true;
    document.getElementById('checkoutSubmitBtn').disabled=!canCheckout;
    message.textContent=canCheckout?'':'El envío nacional no está disponible para este pedido.';
    if(canCheckout) {
      bonoCheckout.credit=credit;
      void supabaseClient.rpc('ap_referrals_checkout_balance').then(({data,error})=>{
        if(error || !checkoutAbierto || generation!==checkoutShippingGeneration) return;
        const available=Number(data?.coupons)-Number(data?.reserved);
        bonoCheckout.available=Number.isInteger(available)&&available>0 ? available : 0;
        actualizarResumenCheckout();
      },()=>{});
      await actualizarOpcionesCheckout();
    }
    document.getElementById('apShippingCheckout').scrollIntoView({block:'nearest'});
  }catch(error){if(checkoutAbierto&&generation===checkoutShippingGeneration)message.textContent=error.message;}
  finally{if(generation===checkoutShippingGeneration){next.disabled=false;document.querySelectorAll('#checkoutDeliveryStep fieldset').forEach(field=>{field.disabled=false;});}}
}

// ==================================================
// VOLVER AL CARRITO
// ==================================================

function volverAlCarrito() {
  checkoutAbierto = false;
  limpiarCarritoClienteUI?.update();
  checkoutShippingGeneration++;
  window.apShipping?.reset();
  resetCheckoutDeliveryInputs();

  const cartItemsEl = document.getElementById('cartItems');
  const cartTotalEl = document.querySelector('.cart-total');
  const confirmOrderBtnEl = document.getElementById('confirmOrderBtn');
  const checkoutAreaEl = document.getElementById('checkoutArea');
  const checkoutMessageEl = document.getElementById('checkoutMessage');

  if (cartItemsEl) cartItemsEl.hidden = false;
  if (cartTotalEl) cartTotalEl.hidden = false;
  if (confirmOrderBtnEl) confirmOrderBtnEl.hidden = false;
  if (checkoutAreaEl) checkoutAreaEl.hidden = true;
  if (checkoutMessageEl) checkoutMessageEl.textContent = '';
}

// ==================================================
// RESUMEN DEL CHECKOUT
// ==================================================

function actualizarResumenCheckout() {
  const container = document.getElementById('checkoutSummaryItems');
  const totalElement = document.getElementById('checkoutSummaryTotal');

  if (!container || !totalElement) return;

  container.replaceChildren();

  carrito.forEach(item => {
    const line = document.createElement('p');

    line.textContent =
      `${item.quantity} × ${apCatalogDisplayName(item.product)}: ` +
      money(Number(item.product.sale_price) * item.quantity);

    container.appendChild(line);
  });

  actualizarBonoCheckout();
  totalElement.textContent = money(totalBonoCheckout().net);
}

// ==================================================
// CARGAR MEDIOS DE PAGO DESDE SUPABASE
// ==================================================

function transferModule(){ return window.apTransfer?.init(supabaseClient); }

async function cargarMediosPagoClientes() {
  const { data, error } = await supabaseClient.rpc(
    'ap_transfer_methods'
  );

  if (error) {
    console.error('Error cargando medios de pago:', error);

    throw new Error(
      'No fue posible consultar los medios de pago. Intenta nuevamente.'
    );
  }

  mediosPagoDisponibles = data || [];

  return mediosPagoDisponibles;
}

// ==================================================
// MOSTRAR DETALLE DEL MEDIO DE PAGO
// ==================================================

function mostrarDetalleMedioPago(metodo) {
  const detail = document.getElementById('checkoutPaymentDetail');

  if (!detail || !metodo) return;

  detail.replaceChildren();

  const fields = [
    ['Entidad', metodo.entity],
    ['Tipo de cuenta', metodo.account_type],
    ['Número de cuenta', metodo.account_number],
    ['Titular', metodo.account_holder],
    ['Documento del titular', metodo.holder_document],
    ['Instrucciones', metodo.instructions]
  ];

  fields.forEach(([label, value]) => {
    if (!value) return;

    const row = document.createElement('p');
    const strong = document.createElement('strong');

    strong.textContent = label + ': ';

    row.append(strong, document.createTextNode(value));

    detail.appendChild(row);
  });
}

// ==================================================
// ACTUALIZAR OPCIONES DE CHECKOUT
// ==================================================

async function actualizarOpcionesCheckout() {
  const area = document.getElementById('checkoutMethodArea');
  const message = document.getElementById('checkoutMessage');

  if (!area) return;

  const generation=checkoutShippingGeneration;
  const turn=++checkoutPaymentRender;
  const stillCurrent=()=>generation===checkoutShippingGeneration&&turn===checkoutPaymentRender&&checkoutAbierto;
  area.replaceChildren();

  if (message) message.textContent = '';
  const submit=document.getElementById('checkoutSubmitBtn');
  if(submit)submit.textContent=tipoPagoSeleccionado==='contado'&&modalidadContadoSeleccionada==='transferencia'?'Reservar pedido':tipoPagoSeleccionado==='credito'?'Solicitar compra a crédito':'Confirmar pedido';
  actualizarResumenCheckout();
  actualizarCupoConBono();

  if (tipoPagoSeleccionado === 'contado') {

    const title = document.createElement('p');
    title.textContent = '¿Cómo deseas pagar?';

    area.appendChild(title);

    // TRANSFERENCIA O CONSIGNACIÓN

    const transferencia = document.createElement('label');

    transferencia.className = 'checkout-option';

    transferencia.innerHTML = `
      <input
        type="radio"
        name="checkoutCashMode"
        value="transferencia"
      >

      <span>
        <strong>Transferencia o consignación</strong>
        <small>
          Primero reserva tu pedido. Luego podrás transferir y enviar el comprobante.
        </small>
      </span>
    `;

    // PAGO CONTRA ENTREGA

    const contraEntrega = document.createElement('label');

    contraEntrega.className = 'checkout-option';

    contraEntrega.innerHTML = `
      <input
        type="radio"
        name="checkoutCashMode"
        value="contra_entrega"
      >

      <span>
        <strong>Pago contra entrega</strong>
        <small>
          Paga cuando recibas tu pedido.
        </small>
      </span>
    `;

    area.append(transferencia);
    if(window.apShipping?.get()?.shipping_scope!=='national')area.append(contraEntrega);

    area.querySelectorAll(
      'input[name="checkoutCashMode"]'
    ).forEach(input => {

      input.checked =
        input.value === modalidadContadoSeleccionada;

      input.addEventListener('change', async () => {

        modalidadContadoSeleccionada = input.value;

        medioPagoSeleccionado = '';

        comprobanteCompraSeleccionado = null;

        await actualizarOpcionesCheckout();

      });

    });

    if (!modalidadContadoSeleccionada) {

      medioPagoSeleccionado = '';

      comprobanteCompraSeleccionado = null;

      return;
    }

    // ==================================================
    // MODALIDAD CONTRA ENTREGA
    // ==================================================

    if (
      modalidadContadoSeleccionada === 'contra_entrega'
    ) {

      medioPagoSeleccionado = '';

      comprobanteCompraSeleccionado = null;

      const note = document.createElement('p');

      note.textContent =
        'Tu pedido será enviado para aprobación. Pagarás al recibirlo.';

      area.appendChild(note);

      return;
    }

    // ==================================================
    // CONSULTAR MEDIOS DE PAGO
    // ==================================================

    const loading = document.createElement('p');

    loading.textContent =
      'Consultando medios de pago disponibles...';

    area.appendChild(loading);

    try {

      await cargarMediosPagoClientes();
      if(!stillCurrent())return;

      area.querySelectorAll('p').forEach(p => {

        if (p === loading) p.remove();

      });

      if (!mediosPagoDisponibles.length) {

        const empty = document.createElement('p');

        empty.textContent =
          'No hay medios de pago activos. Contacta al administrador.';

        area.appendChild(empty);

        medioPagoSeleccionado = '';

        return;
      }

      // ==================================================
      // SELECCIONAR MEDIO DE PAGO
      // ==================================================

      const field = document.createElement('div');

      field.className = 'checkout-field';

      const label = document.createElement('label');

      label.textContent =
        'Selecciona tu medio de pago';
      label.htmlFor='checkoutPaymentMethod';

      const select = document.createElement('select');

      select.id = 'checkoutPaymentMethod';

      const placeholder = document.createElement('option');

      placeholder.value = '';

      placeholder.textContent =
        'Elige un medio de pago';

      select.appendChild(placeholder);

      mediosPagoDisponibles.forEach(method => {

        const option = document.createElement('option');

        option.value = method.id;

        option.textContent =
          method.name +
          (method.entity ? ' · ' + method.entity : '');

        select.appendChild(option);

      });

      select.addEventListener('change', () => {

        medioPagoSeleccionado = select.value;

      });
      field.append(label, select);
      area.append(field, document.createTextNode('Mostraremos los datos y el monto exacto después de reservar tu pedido.'));
      medioPagoSeleccionado = '';

    } catch (error) {
      if(!stillCurrent())return;

      area.replaceChildren();

      const errorElement = document.createElement('p');

      errorElement.textContent = error.message;

      area.appendChild(errorElement);

    }

  }

// ==================================================
// OPCIONES DE COMPRA A CRÉDITO
// ==================================================

  else {
    medioPagoSeleccionado = '';
    modalidadContadoSeleccionada = '';
    comprobanteCompraSeleccionado = null;

    const field = document.createElement('div');

    field.className = 'checkout-field';

    const label = document.createElement('label');

    label.textContent =
      'Selecciona la frecuencia de pago';

    // PAGO SEMANAL

    const weekly = document.createElement('label');

    weekly.className = 'checkout-option';

    weekly.innerHTML = `
      <input
        type="radio"
        name="checkoutFrequency"
        value="weekly"
        ${frecuenciaSeleccionada === 'weekly' ? 'checked' : ''}
      >

      <span>
        <strong>Semanal</strong>
        <small>
          4 cuotas, con vencimientos cada 7 días.
        </small>
      </span>
    `;

    // PAGO QUINCENAL

    const biweekly = document.createElement('label');

    biweekly.className = 'checkout-option';

    biweekly.innerHTML = `
      <input
        type="radio"
        name="checkoutFrequency"
        value="biweekly"
        ${frecuenciaSeleccionada === 'biweekly' ? 'checked' : ''}
      >

      <span>
        <strong>Quincenal</strong>
        <small>
          2 cuotas, con vencimientos cada 15 días.
        </small>
      </span>
    `;

    weekly.querySelector('input')
      .addEventListener('change', () => {
        frecuenciaSeleccionada = 'weekly';
      });

    biweekly.querySelector('input')
  .addEventListener('change', () => {
    frecuenciaSeleccionada = 'biweekly';
  });

    field.append(
      label,
      weekly,
      biweekly
    );

    const note = document.createElement('p');

    note.textContent =
      'AP revisará esta solicitud antes de confirmar la compra. ' +
      'Si se aprueba, se generarán tus cuotas por el valor aceptado.';

    area.append(field, note);
  }
}

// ==================================================
// VALIDAR DATOS DEL CHECKOUT
// ==================================================

async function cargarDestinatariosPedidos(orders) {
  const orderMap = new Map(orders.map(order => [order.id, order]));
  const ids = [...orderMap.keys()];
  for (let offset=0; offset<ids.length; offset+=100) {
    try {
      const {data, error}=await supabaseClient.rpc('ap_order_recipients', {p_sale_ids:ids.slice(offset,offset+100)});
      if(error)continue;
      for(const row of data||[]){
        const order=orderMap.get(row.sale_id);
        if(order)order.entregaDestinatario=row;
      }
    } catch { /* A temporary read failure must not hide the order itself. */ }
  }
}

function mostrarDestinatarioPedido(card,order) {
  const indicacion=order.entregaDestinatario;
  if(!indicacion)return;
  const line=document.createElement('p');
  line.textContent=indicacion.recipient_mode==='named'
    ? 'Recibe: '+indicacion.recipient_name
    : 'Puede recibirlo cualquier persona en la dirección de entrega.';
  card.append(line);
}

function leerDestinatarioCheckout(){
  const mode=document.querySelector('input[name="checkoutRecipientMode"]:checked')?.value;
  if(!['anyone','named'].includes(mode))throw new Error('Indica quién puede recibir el pedido.');
  if(mode==='anyone')return {mode,name:null};
  const name=(document.getElementById('checkoutRecipientName')?.value||'').normalize().trim().replace(/\s+/g,' ');
  if(name.length<2||name.length>100||!/\p{L}/u.test(name)||/[^\p{L} '’.\-]/u.test(name)){
    throw new Error('Escribe un nombre válido de 2 a 100 caracteres para la persona que recibe.');
  }
  return {mode,name};
}

function validarCheckout() {
  const shipping=window.apShipping?.get();
  if(!window.apShipping?.confirmed())throw new Error('Primero confirma los datos de entrega de este pedido.');
  if(tipoPagoSeleccionado==='credito'&&window.apShipping?.confirmed()?.canCredit!==true)throw new Error('Esta compra no está habilitada a crédito.');
  if(shipping?.shipping_scope==='unknown')throw new Error('No se pudo confirmar la ciudad de entrega. Vuelve al carrito e intenta de nuevo.');
  if(shipping?.shipping_scope==='national'){
    if(!shipping.national_enabled)throw new Error('El envío nacional aún no está habilitado para tu destino.');
    if(tipoPagoSeleccionado!=='contado'||modalidadContadoSeleccionada!=='transferencia')throw new Error('Los envíos fuera de Cartago requieren pago de contado por transferencia con comprobante.');
  }


  if (carrito.size === 0) {
    throw new Error('Tu carrito está vacío.');
  }

  // ==================================================
  // VALIDAR PAGO DE CONTADO
  // ==================================================

  if (tipoPagoSeleccionado === 'contado') {

    if (![
      'transferencia',
      'contra_entrega'
    ].includes(modalidadContadoSeleccionada)) {

      throw new Error(
        'Selecciona cómo deseas pagar.'
      );
    }

    // PAGO CONTRA ENTREGA

    if (
      modalidadContadoSeleccionada === 'contra_entrega'
    ) {
      return;
    }

    // TRANSFERENCIA O CONSIGNACIÓN

    if (!medioPagoSeleccionado) {
      throw new Error(
        'Selecciona un medio de pago.'
      );
    }

    const existe = mediosPagoDisponibles.some(
      method => method.id === medioPagoSeleccionado
    );

    if (!existe) {
      throw new Error(
        'El medio de pago seleccionado ya no está disponible. Vuelve a seleccionarlo.'
      );
    }

    return;
  }

  // ==================================================
  // VALIDAR COMPRA A CRÉDITO
  // ==================================================

  if (tipoPagoSeleccionado === 'credito') {

    if (
      !['weekly', 'biweekly'].includes(
        frecuenciaSeleccionada
      )
    ) {
      throw new Error(
        'Selecciona una frecuencia de pago válida.'
      );
    }

    return;
  }

  throw new Error(
    'Selecciona una modalidad de pago válida.'
  );
}

// ==================================================
// CONFIRMAR PEDIDO
// ==================================================

function mostrarConfirmacionCredito(quote,delivery,recipient,frequency){
  const dialog=document.createElement('dialog');
  dialog.className='ap-profile-dialog ap-credit-checkout-dialog';
  dialog.setAttribute('aria-labelledby','apCreditCheckoutTitle');
  const title=document.createElement('h2');
  title.id='apCreditCheckoutTitle';title.textContent='Revisa tu compra a crédito';
  const list=document.createElement('dl');
  const format=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0,maximumFractionDigits:2});
  const amount=v=>format.format(Number(v));
  const date=v=>v.split('-').reverse().join('/');
  [
    ['Productos',amount(quote.gross)],
    ...(Number(quote.discount)>0?[['Bono de referidos','−'+amount(quote.discount)]]:[]),
    ['Capital',amount(quote.principal)],['Intereses y cargos',amount(quote.charges)],['Tasa de interés efectiva anual','0%'],['Total a pagar',amount(quote.total)]
  ].forEach(([label,value])=>{
    const dt=document.createElement('dt');const dd=document.createElement('dd');
    dt.textContent=label;dd.textContent=value;list.append(dt,dd);
  });
  const description=document.createElement('p');
  description.textContent=(frequency==='weekly'?'Semanal. ':'Quincenal. ')+
    'Si el pedido se aprueba el '+date(quote.reference_date)+', las cuotas quedarían así. Las fechas definitivas se cuentan desde la aprobación.';
  const rows=document.createElement('ol');
  quote.installments.forEach((row,index)=>{
    const li=document.createElement('li');
    if(index===0){const first=document.createElement('strong');first.textContent='Primera cuota: ';li.append(first);}
    li.append(document.createTextNode(amount(row.amount)+' · '+date(row.example_due_date)+' ('+row.days_after_approval+' días después)'));
    rows.append(li);
  });
  const destination=document.createElement('p');
  destination.textContent='Entrega: '+delivery.address+', '+delivery.barrio+', '+delivery.city+'. Teléfono: '+delivery.phone+'. Recibe: '+
    (recipient.name||'Cualquier persona en la dirección')+'.';
  const form=document.createElement('form');
  form.method='dialog';form.className='checkout-actions';
  const terms=document.createElement('p');terms.className='muted';terms.textContent=quote.terms_text;
  const acceptance=document.createElement('label');
  acceptance.className='checkout-option';
  const check=document.createElement('input');check.type='checkbox';check.required=true;
  const acceptanceText=document.createElement('span');acceptanceText.textContent='Acepto el valor, las cuotas y estas condiciones. Entiendo que AP debe aprobar manualmente mi solicitud antes de generar una deuda.';
  acceptance.append(check,acceptanceText);
  const back=document.createElement('button');back.value='back';back.className='secondary-btn';back.textContent='Volver';back.autofocus=true;back.formNoValidate=true;
  const proceed=document.createElement('button');proceed.value='confirm';proceed.className='primary-btn';proceed.textContent='Solicitar compra a crédito';proceed.disabled=true;
  check.addEventListener('change',()=>{proceed.disabled=!check.checked;});
  form.append(acceptance,back,proceed);
  dialog.append(title,list,description,rows,destination,terms,form);
  document.body.append(dialog);
  return new Promise((resolve,reject)=>{
    dialog.addEventListener('close',()=>{const ok=dialog.returnValue==='confirm'&&check.checked;dialog.remove();resolve(ok);},{once:true});
    try{dialog.showModal();}catch(error){dialog.remove();reject(error);}
  });
}

async function confirmarPedido() {
  if (enviandoPedido || carrito.size === 0 || customerSection?.hidden) return;
  const buyerSession=cartSession;
  const checkoutLive=()=>buyerSession===cartSession&&!customerSection?.hidden;
  const transferOrder=tipoPagoSeleccionado==='contado'&&modalidadContadoSeleccionada==='transferencia';
  const codMode=tipoPagoSeleccionado==='contado'&&modalidadContadoSeleccionada==='contra_entrega';
  let codAttempt=null,codCleared=true;

  const confirmButton =
    document.getElementById('checkoutSubmitBtn');

  const message =
    document.getElementById('checkoutMessage');

  if (!confirmButton || !message) return;

  try {
    enviandoPedido=true;
    confirmButton.disabled=true;
    // VERIFICAR SESIÓN

    const { data: sessionData, error: sessionError } =
      await supabaseClient.auth.getSession();

    if (!checkoutLive()) return;
    if (sessionError) throw sessionError;

    if (!sessionData.session) {
      throw new Error(
        'Tu sesión ha terminado. Inicia sesión nuevamente para confirmar el pedido.'
      );
    }

    await cartReady;
    if(!checkoutLive())return;
    if(sessionData.session.user.id!==cartOwner)throw Error('Tu sesión cambió. Vuelve a revisar el carrito.');
    const pendingCod=readRegisteredCod();
    if(pendingCod&&!codMode){
      const registered=await checkRegisteredCodStatus(pendingCod,checkoutLive);
      if(!checkoutLive())return;
      if(registered){await finishRecoveredCod(pendingCod,registered,checkoutLive);return;}
      message.textContent='Hay un pedido contra entrega pendiente. Consulta o resuelve el intento anterior antes de hacer otra compra.';
      return;
    }
    if(codMode&&!pendingCod&&codRefreshRequired){
      const refreshed=await refreshRegisteredCodQuote(checkoutLive);
      if(checkoutLive())message.textContent=refreshed?'Actualizamos los precios y el bono. Revisa el total y confirma nuevamente.':'No pudimos actualizar el precio. Reintenta o actualiza el carrito.';
      return;
    }

    // VALIDAR CHECKOUT

    validarCheckout();
    const {delivery,receiver:destinatario}=window.apShipping.confirmed();

    // PREPARAR PRODUCTOS

    const productosParaEnviar = Array.from(
      carrito.entries()
    ).map(([productId, item]) => ({
      product_id: productId,
      quantity: item.quantity
    }));

    // VALIDAR IDENTIFICADORES Y CANTIDADES

    const productosValidos = productosParaEnviar.every(item => {
      const idValido =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
          .test(item.product_id);

      return idValido &&
        Number.isInteger(item.quantity) &&
        item.quantity > 0 &&
        item.quantity <= 10000;
    });

    if (!productosValidos || productosParaEnviar.length === 0) {
      throw new Error(
        'Hay productos o cantidades inválidas en el carrito.'
      );
    }

    // CALCULAR TOTAL

    let useReferralCoupon=bonoCheckout.use && (
      tipoPagoSeleccionado==='credito' ||
      (tipoPagoSeleccionado==='contado'&&modalidadContadoSeleccionada==='contra_entrega')
    );
    let {gross,off,net}=totalBonoCheckout();
    let codProposal=null;
    if(codMode){
      const intent=await registeredCodIntent(productosParaEnviar,delivery,destinatario);
      if(!checkoutLive())return;
      if(pendingCod&&pendingCod.intent!==intent.intent){
        const registered=await checkRegisteredCodStatus(pendingCod,checkoutLive);
        if(!checkoutLive())return;
        if(registered){await finishRecoveredCod(pendingCod,registered,checkoutLive);return;}
        message.textContent='Este carrito o entrega cambió. Primero consulta o resuelve el intento anterior; no se ha enviado otro pedido.';
        return;
      }
      if(pendingCod){
        // Retry the earlier accepted amount and coupon, never a changed total.
        useReferralCoupon=pendingCod.coupon;gross=pendingCod.gross/100;net=pendingCod.net/100;off=gross-net;
      }
      codProposal={...intent,gross:Math.round(gross*100),net:Math.round((useReferralCoupon?net:gross)*100),coupon:useReferralCoupon};
    }
    const totalEstimado = useReferralCoupon ? net : gross;
    const esCredito=tipoPagoSeleccionado==='credito';
    const frecuenciaCotizada=frecuenciaSeleccionada;
    let cotizacion=null;
    if(esCredito){
      message.textContent='Calculando tus cuotas…';
      const out=await supabaseClient.rpc('ap_cotizar_solicitud_credito',{
        p_productos:productosParaEnviar,p_frequency:frecuenciaCotizada,p_coupon:useReferralCoupon
      });
      if(out.error)throw out.error;
      const q=out.data;
      const expectedCount=frecuenciaCotizada==='weekly'?4:2;
      const asCents=v=>{
        if(v===null||!['number','string'].includes(typeof v)||String(v).trim()==='')return NaN;
        const n=Number(v)*100;
        const cents=Math.round(n);
        return Number.isSafeInteger(cents)&&Math.abs(n-cents)<0.0001?cents:NaN;
      };
      const values=[q?.gross,q?.discount,q?.principal,q?.charges,q?.total].map(asCents);
      const [grossCents,discountCents,principalCents,chargesCents,totalCents]=values;
      const days=frecuenciaCotizada==='weekly'?7:15;
      if(q?.terms_version!=='AP-CREDITO-DIRECTO-1'||typeof q.terms_text!=='string'||!q.terms_text.trim()||Number(q.interest_rate)!==0||q?.currency!=='COP'||!/^\d{4}-\d{2}-\d{2}$/.test(q.reference_date)||
          !Array.isArray(q.installments)||q.installments.length!==expectedCount||
          !values.every(Number.isSafeInteger)||grossCents<=0||discountCents<0||principalCents<=0||chargesCents<0||
          grossCents-discountCents!==principalCents||principalCents+chargesCents!==totalCents||chargesCents!==0||
          !q.installments.every((row,index)=>row&&row.number===index+1&&asCents(row.amount)>0&&
            row.days_after_approval===days*(index+1)&&/^\d{4}-\d{2}-\d{2}$/.test(row.example_due_date))||
          q.installments.reduce((sum,row)=>sum+asCents(row.amount),0)!==totalCents){
        throw new Error('No pudimos obtener un plan de cuotas válido. No se ha registrado tu pedido.');
      }
      cotizacion=q;
    }


    if(tipoPagoSeleccionado==='contado' && modalidadContadoSeleccionada==='transferencia'){
      const transfer=transferModule();
      if(!transfer)throw new Error('Vuelve a abrir la app para reservar tu pedido.');
      enviandoPedido=true;
      confirmButton.disabled=true;
      confirmButton.textContent='Reservando…';
      message.textContent='Comprobando el total y reservando los productos…';
      const shippingScope=window.apShipping?.get()?.shipping_scope;
      try{
        const data=await transfer.reserve(sessionData.session.user.id,{
          p_products:productosParaEnviar,p_delivery:delivery,p_recipient_mode:destinatario.mode,
          p_recipient_name:destinatario.name||null,p_payment_method_id:medioPagoSeleccionado,p_expected_total:gross
        });
        if(!checkoutLive())return;
        carrito.clear();
        storeCustomerCart();
        volverAlCarrito();
        cerrarCarrito();
        mostrarVistaCliente('orders');
        void transfer.open({...data,shipping_scope:shippingScope||null},cargarPedidosCliente);
        void cargarCatalogoClientes();
      }catch(error){
        if(!checkoutLive())return;
        message.textContent=(error.message||'No pudimos confirmar la reserva.')+' Si hubo un problema de conexión, revisa Mis pedidos antes de volver a intentar. Aún no transfieras.';
      }
      return;
    }
    let detallePago=tipoPagoSeleccionado==='credito'
      ?'Compra a crédito · Frecuencia: '+(frecuenciaSeleccionada==='weekly'?'Semanal':'Quincenal')
      :'Pago contra entrega';

    // CONFIRMAR CON EL CLIENTE

    if(window.apShipping?.get()?.shipping_scope==='national'){
      detallePago+='\nEl flete se paga por separado a la transportadora al recibir.';
    }
    const mensajeConfirmacion =
      (codMode&&pendingCod?'¿Deseas reintentar el mismo pedido anterior? No se enviará dos veces. Se conserva el importe que ya habías aceptado.\n\n':'¿Deseas confirmar tu pedido?\n\n') +
      `Productos diferentes: ${productosParaEnviar.length}\n` +
      (useReferralCoupon ? `Bono de referidos: −${money(off)}\n` : '') +
      `Total estimado: ${money(totalEstimado)}\n\n` +
      `${detallePago}\n\n` +
      `Entrega: ${delivery.address}, ${delivery.barrio}, ${delivery.city}.\n` +
      `Teléfono de entrega: ${delivery.phone}.\n` +
      `Recibe: ${destinatario.name || 'Cualquier persona en la dirección de entrega'}.\n\n` +
      `El pedido será enviado al administrador para su gestión.`;

    if(esCredito){
      if(!await mostrarConfirmacionCredito(cotizacion,delivery,destinatario,frecuenciaCotizada))return;
      if(!checkoutLive())return;
    }else if(!confirm(mensajeConfirmacion))return;

    // BLOQUEAR ENVÍO DUPLICADO

    enviandoPedido = true;

    confirmButton.disabled = true;

    confirmButton.textContent = 'Enviando pedido...';

    message.textContent =
      'Verificando disponibilidad, pago y registrando tu pedido...';

    // ==================================================
    // REGISTRAR PEDIDO EN SUPABASE
    // ==================================================

    if(!checkoutLive())return;
    message.textContent = 'Registrando tu pedido...';

    const directPayload=esCredito?{
        p_products:productosParaEnviar,p_frequency:frecuenciaCotizada,p_coupon:useReferralCoupon,
        p_expected_gross:cotizacion.gross,p_expected_total:cotizacion.total,
        p_recipient_mode:destinatario.mode,p_recipient_name:destinatario.name,
        p_delivery:delivery,p_confirm_delivery:true,p_terms_version:cotizacion.terms_version,p_accept_terms:true
      }:null;
    if(esCredito)directPayload.p_request_id=await directCreditRequestId(directPayload);
    if(!checkoutLive())return;
    if(codMode)codAttempt=await reserveRegisteredCod(codProposal,checkoutLive);
    if(!checkoutLive())return;
    const { data, error } = await supabaseClient.rpc(
      esCredito ? 'ap_solicitar_compra_credito' : 'ap_registered_cod_create',
      esCredito ? directPayload : {
        p_request_id:codAttempt.id,
        p_productos:codProposal.products,
        p_recipient_mode:destinatario.mode,
        p_recipient_name:destinatario.name||null,
        p_delivery:codProposal.delivery,
        p_confirm_delivery:true,
        p_expected_merchandise:codAttempt.gross/100,
        p_expected_total:codAttempt.net/100,
        p_use_coupon:codAttempt.coupon
      }
    );

    if(!checkoutLive())return;
    if (error) throw error;

    if (typeof data!=='string'||!cartIdPattern.test(data)) {
      throw new Error(
        'No recibimos la confirmación del pedido. Revisa Mis pedidos antes de volver a intentarlo.'
      );
    }

    // ==================================================
    // LIMPIAR CARRITO Y REINICIAR CHECKOUT
    // ==================================================

    if(esCredito)clearDirectCreditAttempt();
    else if(codAttempt){codCleared=await clearRegisteredCod(codAttempt.id);if(!checkoutLive())return;}
    carrito.clear();
    cartPending.clear();
    storeCustomerCart();
    window.apShipping?.reset();
    resetCheckoutDeliveryInputs();

    checkoutAbierto = false;
    medioPagoSeleccionado = '';
    modalidadContadoSeleccionada = '';
    comprobanteCompraSeleccionado = null;
    frecuenciaSeleccionada = '';
tipoPagoSeleccionado = 'contado';

    renderizarCarrito();

    const checkoutAreaEl =
      document.getElementById('checkoutArea');

    const cartItemsEl =
      document.getElementById('cartItems');

    const cartTotalEl =
      document.querySelector('.cart-total');

    const confirmOrderBtnEl =
      document.getElementById('confirmOrderBtn');

    const cartMessageEl =
      document.getElementById('cartMessage');

    if (checkoutAreaEl) checkoutAreaEl.hidden = true;
    if (cartItemsEl) cartItemsEl.hidden = false;
    if (cartTotalEl) cartTotalEl.hidden = false;
    if (confirmOrderBtnEl) confirmOrderBtnEl.hidden = false;

    if (cartMessageEl) {
      cartMessageEl.textContent =
        '¡Tu pedido fue registrado correctamente!';
    }

    message.textContent = '';

    notify('¡Pedido registrado correctamente!');

    if(!transferOrder){
      cerrarCarrito();
      showCustomerOrderResult(data,esCredito);
      if(!codCleared){const notice=document.querySelector('#customerOrderResult [role=status]');if(notice)notice.textContent+=' No pudimos cerrar el registro local. Consulta el mismo intento antes de otra compra.';}
      void cargarCatalogoClientes();
      return;
    }
    await cargarCatalogoClientes();
    if(!checkoutLive())return;
    await cargarPedidosCliente();
    if(checkoutLive())message.textContent =
      '¡Tu pedido fue registrado correctamente! Ya puedes consultar su estado en Mis pedidos.';

  } catch (error) {

    // ==================================================
    // MANEJO DE ERRORES
    // ==================================================

    if(!checkoutLive())return;
    if(codAttempt){
      const detail=String(error?.message||'');
      const code=String(error?.code||'');
      if(code==='22023'&&detail.startsWith('AP_COD_PRICE_CHANGED:')){
        const resolution=await closeRejectedRegisteredCod(codAttempt,checkoutLive);
        if(!checkoutLive()||resolution==='recovered'||resolution==='inactive')return;
        if(resolution!=='closed'){message.textContent='Cambió el precio o bono, pero no pudimos resolver el intento anterior. Consulta o resuelve ese intento antes de confirmar otro.';return;}
        codRefreshRequired=true;
        message.textContent='El precio o bono cambió. Actualizando el total antes de pedirte una nueva confirmación…';
        const refreshed=await refreshRegisteredCodQuote(checkoutLive);
        if(checkoutLive())message.textContent=refreshed?'Cambió el precio o bono. Revisa el nuevo total y confirma nuevamente; no se registró un pedido.':'El precio o bono cambió. No se registró un pedido. Reintenta para actualizar el total.';
        return;
      }
      if(code==='22023'&&detail.startsWith('AP_COD_REQUEST_ABANDONED:')){
        const cleared=await clearRegisteredCod(codAttempt.id);if(!checkoutLive())return;
        if(!cleared){message.textContent='El intento anterior está cerrado, pero no pudimos quitar su registro local. Resuélvelo antes de otra compra.';return;}
        message.textContent='El intento anterior ya está cerrado. Revisa tu carrito y confirma nuevamente.';
        return;
      }
      // Only a transaction-level validation rejection may release the attempt.
      // A conflict, gateway, timeout, missing body or unknown code remains uncertain.
      if(code==='P0001'||(code==='22023'&&!detail.startsWith('AP_COD_REQUEST_CONFLICT:'))){
        const resolution=await closeRejectedRegisteredCod(codAttempt,checkoutLive);
        if(!checkoutLive()||resolution==='recovered'||resolution==='inactive')return;
        if(resolution!=='closed'){message.textContent='No pudimos resolver el intento anterior. Consulta o resuelve ese intento antes de otra compra.';return;}
        message.textContent='No se registró el pedido. '+(detail||'Revisa el carrito e intenta nuevamente.');
        return;
      }
      message.textContent='No recibimos la confirmación del pedido. Consulta el intento anterior o vuelve a confirmar exactamente el mismo pedido; no se duplicará.';
      return;
    }
    console.error('Error confirmando pedido:', error);

    let mensajeError =
      error.message || 'No se pudo confirmar el pedido.';

    const errorLower = mensajeError.toLowerCase();

    if (tipoPagoSeleccionado==='credito'&&(errorLower.includes('cuotas vencidas')||errorLower.includes('cuenta de crédito')||errorLower.includes('correo confirmado'))) {
      mensajeError=error.message;
    } else if (
      errorLower.includes('existencias insuficientes') ||
      errorLower.includes('stock insuficiente')
    ) {
      mensajeError =
        'No hay suficientes existencias de uno de los productos. Actualiza el catálogo.';

    } else if (
      errorLower.includes('ya no está disponible') ||
      errorLower.includes('no está activo')
    ) {
      mensajeError =
        'Uno de los productos ya no está disponible. Actualiza el catálogo.';

    } else if (
      errorLower.includes('cupo insuficiente')
    ) {
      mensajeError =
        'No tienes suficiente cupo disponible para esta compra.';

    } else if (
      errorLower.includes('crédito aprobado') ||
      errorLower.includes('cuenta de crédito')
    ) {
      mensajeError =
        'AP no pudo validar esta solicitud de compra a crédito. Consulta Ayuda AP o compra de contado.';

    } else if (
      errorLower.includes('medio de pago')
    ) {
      mensajeError =
        'El medio de pago no está disponible. Vuelve a seleccionarlo.';

    } else if (
      errorLower.includes('frecuencia')
    ) {
      mensajeError =
        'Debes seleccionar una frecuencia semanal o quincenal.';

    } else if (
      errorLower.includes('autenticado') ||
      errorLower.includes('sesión')
    ) {
      mensajeError =
        'Tu sesión no está activa. Inicia sesión nuevamente.';
    }

    message.textContent = 'Error: ' + mensajeError + (tipoPagoSeleccionado==='credito'?' Si la conexión falló, revisa Mis pedidos antes de hacer otra solicitud. Puedes reintentar la misma solicitud sin duplicarla.':'');

    notify('No se pudo confirmar el pedido');

  } finally {

    // ==================================================
    // RESTABLECER BOTÓN DE CONFIRMACIÓN
    // ==================================================

    if(checkoutLive()){
      enviandoPedido = false;

      if (confirmButton) {
        confirmButton.disabled = false;
        confirmButton.textContent = checkoutAbierto&&tipoPagoSeleccionado==='contado'&&modalidadContadoSeleccionada==='transferencia'?'Reservar pedido':tipoPagoSeleccionado==='credito'?'Solicitar compra a crédito':'Confirmar pedido';
      }

      renderizarCarrito();
    }
  }
}

// ==================================================
// CATÁLOGO DE CLIENTES
// ==================================================

function customerCatalogVisible(){
  const showcase=document.getElementById('apPremiumCustomer');
  return !customerSection?.hidden&&!customerCatalogView?.hidden&&(!showcase||showcase.hidden);
}
function loadCustomerCatalogueCategories(){
  if(catalogueCategoryJob||catalogueCategoryNames.length)return catalogueCategoryJob;
  const owner=catalogOwner,generation=cartSession;
  const job=Promise.resolve().then(()=>supabaseClient.rpc('ap_public_catalogue_categories')).then(({data,error})=>{
    if(owner!==catalogOwner||generation!==cartSession||customerSection?.hidden||error||!Array.isArray(data))return;
    catalogueCategoryNames=data.map(x=>x?.category).filter(x=>typeof x==='string'&&x.trim());
    cargarCategoriasClientes();
  }).catch(()=>{}).finally(()=>{if(catalogueCategoryJob===job)catalogueCategoryJob=null;});
  catalogueCategoryJob=job;return job;
}
function cargarCatalogoClientes(){
  if(!customerCatalogVisible())return Promise.resolve();
  if(catalogLoadJob)return catalogLoadJob;
  const job=loadCustomerCatalogueNow().finally(()=>{if(catalogLoadJob===job)catalogLoadJob=null;});
  catalogLoadJob=job;return job;
}
async function loadCustomerCatalogueNow() {
  if (!customerMessage || !customerCatalog) return;

  const generation=++catalogRequest;
  const owner=catalogOwner;
  const pendingCart=cartReady;
  const current=()=>generation===catalogRequest&&owner===catalogOwner&&!customerSection?.hidden;
  const snapshot=owner?cachedCatalog(owner):null;
  if(snapshot?.length){
    customerProducts=snapshot;
    // Cached catalogue rows are a visual preview, not a saved-cart verification.
    cargarCategoriasClientes();
    mostrarProductosClientes();
    customerMessage.textContent=snapshot.length+' producto(s) en nuestro catálogo.';
  }else if(!customerProducts.length){
    customerMessage.textContent='Cargando catálogo...';
    customerCatalog.replaceChildren();
  }

  // Paint the first page without waiting for later pages or saved-cart hydration.
  const data=[];
  let error=null, complete=false;
  const canPreview=customerProducts.length===0;
  catalogPartial=false;catalogLoadingMore=false;
  try {
    let offset=0;
    while(offset<1000){
      const limit=offset===0?30:Math.min(250,1000-offset);
      const page=await supabaseClient.rpc('ap_public_catalogue_v2',{p_offset:offset,p_limit:limit});
      if(!current())return;
      if(page.error||!Array.isArray(page.data))throw page.error||Error('Catálogo no disponible');
      data.push(...page.data);
      if(page.data.length<limit){complete=true;break;}
      if(offset===0&&canPreview){
        catalogLoadingMore=true;
        customerProducts=[...data];
        cargarCategoriasClientes();
        mostrarProductosClientes();
        customerMessage.textContent='Mostrando los primeros productos. Cargando el resto del catálogo…';
      }
      offset+=page.data.length;
    }
  } catch(problem) {
    error=problem;
    if(!data.length&&problem?.code==='PGRST202'){
      const legacy=await supabaseClient.from('catalogo_clientes')
        .select('id,name,description,category,sale_price,image_url').order('name',{ascending:true}).order('id',{ascending:true});
      if(!current())return;
      if(!legacy.error&&Array.isArray(legacy.data)){
        data.splice(0,data.length,...legacy.data);error=null;complete=data.length<1000;
      }
    }
  }
  if(!current())return;
  catalogLoadingMore=false;
  const retry=label=>{
    const b=document.createElement('button');
    b.type='button';b.className='secondary-btn';b.textContent='Reintentar';
    b.addEventListener('click',()=>void cargarCatalogoClientes());
    customerMessage.replaceChildren(document.createTextNode(label+' '),b);
  };
  const paint=rows=>{
    customerProducts=rows;
    cargarCategoriasClientes();
    mostrarProductosClientes();
  };
  if(error){
    if(canPreview&&data.length){
      catalogPartial=true;
      paint(data);
      retry('Mostrando parte del catálogo. No pudimos cargar el resto.');
      void pendingCart.then(()=>{if(current()){reconcileCustomerCart(data);renderizarCarrito();}});
    }else if(customerProducts.length){
      retry('Mostrando el catálogo guardado. No se pudo actualizar.');
    }else{
      retry('No se pudo cargar el catálogo.');
      customerCatalog.textContent='No fue posible consultar los productos.';
    }
    return;
  }

  catalogPartial=!complete;
  const unchanged=!!snapshot?.length&&JSON.stringify(snapshot)===JSON.stringify(data);
  if(!unchanged)paint(data);
  if(complete)saveCatalog(owner,data);
  document.dispatchEvent(new Event('ap:catalogue-ready'));
  customerMessage.textContent=complete
    ?data.length+' producto(s) en nuestro catálogo.'
    :'Mostrando los primeros '+data.length+' productos del catálogo.';
  await pendingCart;
  if(!current())return;
  // Incomplete or capped results must not remove previously saved items.
  reconcileCustomerCart(data,complete);
  renderizarCarrito();
}

// ==================================================
// CATEGORÍAS DEL CATÁLOGO DE CLIENTES
// ==================================================

function catalogText(value){
  return String(value??'').normalize('NFD').replace(/\p{M}/gu,'')
    .toLocaleLowerCase('es').trim().replace(/\s+/g,' ');
}
function catalogSearchMarkers(text){
  return text.replace(/(^|[^\p{L}\p{N}_])(?:([0-9]+)\s*-?\s*)?([ap])\s*\.?\s*m(?![\p{L}\p{N}_])\.?/gu,
    (_,separator,number,side)=>separator+(number||'')+side+'m');
}
function catalogSearchMatcher(query){
  const terms=catalogSearchMarkers(catalogText(query)).trim().split(/\s+/).filter(Boolean);
  const markerTerms=terms.filter(term=>/^(?:[0-9]+)?(?:am|pm)$/.test(term));
  const ordinary=terms.filter(term=>!markerTerms.includes(term));
  return product=>{
    if(!terms.length)return true;
    const body=catalogText([product.name,product.description,product.category].filter(Boolean).join(' '));
    if(!ordinary.every(term=>body.includes(term)))return false;
    if(!markerTerms.length)return true;
    const title=catalogSearchMarkers(catalogText(product.name)).split(/[^\p{L}\p{N}_]+/u);
    const candidates=title.some(term=>/^[0-9]+(?:am|pm)$/.test(term))?title:
      catalogSearchMarkers(body).split(/[^\p{L}\p{N}_]+/u);
    return markerTerms.every(term=>term==='am'||term==='pm'
      ? candidates.some(token=>token===term||(/^[0-9]+(?:am|pm)$/.test(token)&&token.endsWith(term)))
      : candidates.includes(term));
  };
}
function cargarCategoriasClientes() {
  if (!customerCategory) return;

  const categoriaActual = customerCategory.value;

  customerCategory.replaceChildren();

  const todas = document.createElement('option');

  todas.value = '';

  todas.textContent = 'Todas';

  customerCategory.appendChild(todas);

  const labels=new Map(catalogueCategoryNames.map(name=>[catalogText(name),name]));
  for(const product of customerProducts){
    const key=catalogText(product.category);
    if(key&&!labels.has(key))labels.set(key,product.category.trim());
  }
  const categorias=[...labels.values()].sort((a,b)=>a.localeCompare(b,'es'));

  categorias.forEach(category => {
    const option = document.createElement('option');

    option.value = category;

    option.textContent = category;

    customerCategory.appendChild(option);
  });

  const recuperada=labels.get(catalogText(categoriaActual));
  if(recuperada)customerCategory.value=recuperada;
}

// ==================================================
// TARJETA DE PRODUCTO PARA CLIENTES
// ==================================================

// Shared catalogue icons use a 24px viewBox and keep visible/accessible labels.
function apCatalogIcon(kind) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('fill','none');
  svg.setAttribute('stroke','currentColor');
  svg.setAttribute('stroke-width','1.8');
  svg.setAttribute('stroke-linecap','round');
  svg.setAttribute('stroke-linejoin','round');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('focusable','false');
  const path = document.createElementNS(ns,'path');
  const paths = {
    cart:'M2 3h3l2.5 12h11l2-8h-3M7 7h4M14 3v8M10 7h8M9 21h.01M18 21h.01',
    share:'M12 15V3m-4 4 4-4 4 4M5 11v9h14v-9',
    check:'m5 12 4 4L19 6',
    reviews:'m12 3 2.8 5.7 6.3.9-4.5 4.4 1 6.2-5.6-2.9-5.6 2.9 1-6.2-4.5-4.4 6.3-.9z'
  };
  path.setAttribute('d',paths[kind]);
  svg.append(path);
  if(kind==='cart'){
    for(const x of [9,18]){
      const wheel=document.createElementNS(ns,'circle');
      wheel.setAttribute('cx',x);wheel.setAttribute('cy','19.5');wheel.setAttribute('r','1.2');svg.append(wheel);
    }
  }
  return svg;
}
// Customer-facing labels only; inventory records, IDs, references and prices
// remain authoritative and unchanged.
function apCatalogDisplayName(value){
  const item=value&&typeof value==='object'?value:null;
  const original=String((item?item.name:value)??'Producto').trim()||'Producto';
  // Labels verified against the public catalog identities and photographs.
  // Keep inventory names and IDs untouched; never infer a variant from price.
  if(item?.id==='45226bb0-b4e7-4ce8-a42d-73ccd093e950'&&original==='Bharara · King')return 'Bharara King con perfumero';
  if(item?.id==='cad21b7d-b374-49ed-a90b-971d810919c3'&&original==='Bharara King')return 'Bharara King cofre de madera';
  return original
    .replace(/\b([AP])\.M\./gi,(_,letter)=>letter.toUpperCase()+'M')
    .replace(/^(9 AM)\s*[·–-]\s*Presentación rosada$/i,'$1')
    .replace(/^(9 PM)\s*[·–-]\s*Presentación negra$/i,'$1')
    .replace(/^(Emeer)\s*[·–-]\s*Presentación dorada$/i,'$1')
    .replace(/\s*[·–]\s*Presentación\s+/gi,' ')
    .replace(/\s*·\s*/g,' ')
    .replace(/\s+/g,' ').trim() || original;
}
function apCatalogActionLabel(button,kind,label){
  const content=document.createElement('span');content.className='ap-catalog-action-content';
  const text=document.createElement('span');text.textContent=label;
  content.append(apCatalogIcon(kind),text);
  button.replaceChildren(content);
}
const apCatalogFeedbackTimers=new WeakMap();
const apCatalogBadgeAnimations=new WeakMap();
function apCatalogConfirmAdded(button,badgeId){
  if(!button?.isConnected||button.disabled)return;
  clearTimeout(apCatalogFeedbackTimers.get(button));
  button.dataset.apAdded='true';
  apCatalogActionLabel(button,'check','Agregado');
  let status=button.closest('.ap-catalog-card')?.querySelector('.ap-catalog-feedback');
  if(!status){
    status=document.createElement('span');status.className='ap-catalog-feedback';
    status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    button.closest('.ap-catalog-card')?.append(status);
  }
  if(status)status.textContent='Producto agregado al carrito.';
  const badge=document.getElementById(badgeId);
  if(badge?.animate&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    apCatalogBadgeAnimations.get(badge)?.cancel();
    apCatalogBadgeAnimations.set(badge,badge.animate(
      [{transform:'scale(1)'},{transform:'scale(1.22)'},{transform:'scale(1)'}],
      {duration:350,easing:'ease-out'}
    ));
  }
  const timer=setTimeout(()=>{
    delete button.dataset.apAdded;
    if(button.isConnected&&!button.disabled)apCatalogActionLabel(button,'cart','Agregar');
    if(status)status.textContent='';
    apCatalogFeedbackTimers.delete(button);
  },1450);
  apCatalogFeedbackTimers.set(button,timer);
}
function apCatalogTitle(product){
  const name = document.createElement('h3');
  const title = document.createElement('button');
  title.type='button';title.className='ap-catalog-name';
  const text=document.createElement('span');text.textContent=apCatalogDisplayName(product);
  title.append(text);title.setAttribute('aria-label','Ver producto: '+text.textContent);
  title.title='Ver detalles de '+text.textContent;
  title.addEventListener('click',()=>void window.apProductShare?.open(product.id));
  name.append(title);return name;
}
function apCatalogShare(product){
  const share=window.apProductShare?.button(product);
  if(share){
    share.classList.add('ap-catalog-mini-action');share.title='Compartir producto';
    apCatalogActionLabel(share,'share','Compartir');
  }
  return share;
}
function apCatalogAdd(button, available, label){
  button.classList.add('ap-catalog-add');
  button.setAttribute('aria-label',available?label:'Agotado');
  button.title=available?label:'Agotado';
  if(available)apCatalogActionLabel(button,'cart','Agregar');
  else {button.textContent='Agotado';button.classList.add('ap-catalog-sold-out');}
}
function crearTarjetaCliente(product, priority = false) {
  const card = document.createElement('article');
  card.className = 'customer-product ap-catalog-card';
  card.dataset.apBackProduct=product.id;

  // Keep the real photo carousel and expanded viewer accessible, without filler.
  const gallery=window.apProductGallery ? window.apProductGallery.carousel(product,{priority}) : crearFotoSimpleProducto(product);
  const photo=document.createElement('div');photo.className='ap-catalog-image';
  if(gallery)photo.append(gallery);
  else {const missing=document.createElement('span');missing.className='ap-catalog-missing';missing.textContent='Sin foto';photo.append(missing);}
  card.append(photo);

  const info = document.createElement('div');
  info.className = 'customer-product-info ap-catalog-info';
  // The full name and description are readable on the product detail screen.
  info.append(apCatalogTitle(product));

  const actions=document.createElement('div');actions.className='ap-catalog-actions';
  const accesoAPeople = document.getElementById('customerAPeopleTab');
  if (accesoAPeople && !accesoAPeople.hidden) {
    const opiniones = document.createElement('button');
    opiniones.type = 'button';
    opiniones.className = 'secondary-btn apeople-product-reviews-btn ap-catalog-review';
    opiniones.title='Ver opiniones en APeople';
    opiniones.setAttribute('aria-label','Ver opiniones en APeople');
    opiniones.append(apCatalogIcon('reviews'));
    opiniones.addEventListener('click', () => {
      mostrarVistaCliente('apeople', { productoId: product.id, vista: 'community' });
    });
    photo.append(opiniones);
  }
  const share=apCatalogShare(product);
  if(share)actions.append(share);
  const buy=actions;buy.classList.add('ap-catalog-buy');
  const price=document.createElement('p');price.className='customer-product-price ap-catalog-price';
  price.textContent=money(product.sale_price);
  const addButton=document.createElement('button');addButton.type='button';addButton.className='add-cart-btn';
  addButton.disabled=product.available===false;
  apCatalogAdd(addButton,!addButton.disabled,'Agregar al carrito');
  addButton.addEventListener('click', async () => {
    const session=cartSession;
    await cartReady;
    if(session!==cartSession||customerSection?.hidden)return;
    const current=customerProducts.find(item=>item.id===product.id);
    if(!current||current.available===false)return;
    reconcileCustomerCart([current]);
    agregarAlCarrito(current,1,addButton);
  });
  info.append(price);card.append(info);
  buy.append(addButton);card.append(buy);
  return card;
}

// ==================================================
// MOSTRAR PRODUCTOS DEL CLIENTE
// ==================================================

function mostrarProductosClientes() {
  if (!customerCatalog) return;
  catalogMoreObserver?.disconnect();
  catalogMoreObserver=null;

  const search=catalogText(customerSearch?.value);
  const matchesSearch=catalogSearchMatcher(search);
  const category=catalogText(customerCategory?.value);
  const order=document.getElementById('customerSort')?.value;
  const filtrados=customerProducts.filter(product=>{
    const productCategory=catalogText(product.category);
    return (!category||productCategory===category)&&matchesSearch(product);
  });
  const collator=new Intl.Collator('es',{sensitivity:'base'});
  filtrados.sort((a,b)=>{
    const title=collator.compare(a.name,b.name);
    const byPrice=Number(a.sale_price)-Number(b.sale_price);
    return (order==='name_desc'?-title:order==='price_asc'?byPrice||title:order==='price_desc'?-byPrice||title:title)
      ||String(a.id).localeCompare(String(b.id));
  });

  customerCatalog.replaceChildren();

  if (!filtrados.length) {
    const empty=document.createElement('div');
    empty.className='customer-empty';
    empty.style.gridColumn='1 / -1';
    const message=document.createElement('p');
    message.textContent=catalogLoadingMore?'Buscando en el resto del catálogo…'
      :catalogPartial?'Sin coincidencias en los productos cargados.'
      :search||category?'No encontramos productos con esos filtros.'
      :'Todavía no hay productos disponibles.';
    empty.append(message);
    if(search||category){
      const reset=document.createElement('button');
      reset.type='button';reset.className='secondary-btn';reset.textContent='Limpiar filtros';
      reset.addEventListener('click',()=>{
        if(customerSearch)customerSearch.value='';
        if(customerCategory)customerCategory.value='';
        mostrarProductosClientes();
        customerSearch?.focus({preventScroll:true});
      });
      empty.append(reset);
    }
    customerCatalog.append(empty);
    return;
  }

  const more=document.createElement('button');
  more.type='button';more.className='secondary-btn';
  more.style.gridColumn='1 / -1';
  more.textContent='Ver más productos';
  let rendered=0;
  function nextPage(){
    if(!more.isConnected)return;
    const end=Math.min(rendered+16,filtrados.length);
    const cards=document.createDocumentFragment();
    for(;rendered<end;rendered++)cards.append(crearTarjetaCliente(filtrados[rendered],rendered<4));
    more.before(cards);
    if(rendered===filtrados.length){
      catalogMoreObserver?.disconnect();
      catalogMoreObserver=null;
      more.remove();
    }
  }
  more.addEventListener('click',nextPage);
  customerCatalog.append(more);
  nextPage();
  if(more.isConnected&&'IntersectionObserver' in window){
    catalogMoreObserver=new IntersectionObserver(records=>{
      if(records.some(r=>r.isIntersecting))nextPage();
    },{rootMargin:'350px 0px'});
    catalogMoreObserver.observe(more);
  }
}

// ==================================================
// EVENTOS DEL BUSCADOR Y CATEGORÍAS
// ==================================================

customerSearch?.addEventListener(
  'input',
  mostrarProductosClientes
);

customerCategory?.addEventListener(
  'change',
  mostrarProductosClientes
);

document.getElementById('customerSort')?.addEventListener('change',mostrarProductosClientes);

// ==================================================
// CAMBIAR TEMA
// ==================================================

const themeButton = document.getElementById('themeBtn');
const themeMeta = document.querySelector('meta[name="theme-color"]');

function aplicarTemaAP(claro) {
  document.documentElement.classList.toggle('light', claro);
  document.body.classList.toggle('light', claro);
  themeMeta?.setAttribute('content', claro ? '#f4f4f2' : '#090909');
  themeButton?.setAttribute('aria-pressed', String(claro));
  themeButton?.setAttribute('title', claro ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro');
  themeButton?.setAttribute('aria-label', claro ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro');
}

let temaClaroGuardado = false;
try { temaClaroGuardado = localStorage.getItem('ap-tema') === 'light'; } catch {}
aplicarTemaAP(temaClaroGuardado);
themeButton?.addEventListener('click', () => {
  const claro = !document.body.classList.contains('light');
  aplicarTemaAP(claro);
  try { localStorage.setItem('ap-tema', claro ? 'light' : 'dark'); } catch {}
});

// ==================================================
// DETECTAR RECUPERACIÓN DE CONTRASEÑA
// ==================================================

supabaseClient.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') {
    ++apSessionEpoch;
    showResetPassword();
  }
  if (event === 'SIGNED_OUT') {
    ++apSessionEpoch;
    if (apExplicitLogout) {
      apLogoutObserved = true;
      limpiarSesionLocal();
      return;
    }
    if (cartOwner || catalogOwner || (adminSection && !adminSection.hidden) ||
        (customerSection && !customerSection.hidden)) limpiarSesionLocal();
    else if (apSessionWaiting || apSessionJob || (resetPasswordSection && !resetPasswordSection.hidden))
      showLogin('Sesión cerrada.', true);
  }
});

// ==================================================
// COMPROBAR Y RESTAURAR SESIÓN EXISTENTE
// ==================================================

function iniciarAplicacion() {
  if (apSessionJob || apExplicitLogout || apRoleClosePending) return apSessionJob || Promise.resolve();
  const epoch = ++apSessionEpoch;
  const retry = document.getElementById('apSessionRetry');
  if (retry) retry.disabled = true;
  const job = (async () => {
    let result;
    try { result = await supabaseClient.auth.getSession(); }
    catch {
      if (epoch === apSessionEpoch) mostrarSesionPendiente();
      return;
    }
    if (epoch !== apSessionEpoch) return;
    const { data, error } = result;
    if (error) {
      if (sesionTerminada(error)) showLogin('Tu sesión ha finalizado. Vuelve a iniciar sesión.', true);
      else mostrarSesionPendiente();
      return;
    }
    if (!data?.session) {
      showLogin('', true);
      return;
    }
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('type') === 'recovery') {
      showResetPassword();
      return;
    }
    await dirigirSegunRol(data.session.user, epoch);
  })().finally(() => {
    if (apSessionJob === job) apSessionJob = null;
    if (retry) retry.disabled = false;
  });
  apSessionJob = job;
  return job;
}

document.getElementById('apSessionRetry')?.addEventListener('click', () => void iniciarAplicacion());
window.addEventListener('online', () => {
  if (apSessionWaiting) void iniciarAplicacion();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && apSessionWaiting) void iniciarAplicacion();
});

// ==================================================
// APEOPLE - VARIABLES GENERALES
// ==================================================

let apeopleVistaActual = 'community';
let apeoplePublicaciones = [];
let apeopleExperiencias = [];
let apeopleMisPublicaciones = [];
let apeopleFiltroEstado = '';
let apeopleProductoFiltro = null;
let apeoplePedidoFiltro = null;
let apeopleOffset = 0;
let apeopleCargando = false;
let apeopleConsultaActual = 0;
let apeopleSesionActual = 0;

// ==================================================
// APEOPLE - NAVEGACIÓN INTERNA DEL CLIENTE
// ==================================================

function ubicarFeedAPeople(enAdmin) {
  const feed = document.getElementById('apeopleCommunityView');
  if (!feed) return;
  if (enAdmin) {
    const destino = document.getElementById('adminAPeopleFeedSlot');
    if (destino && feed.parentNode !== destino) destino.append(feed);
  } else {
    const ancla = document.getElementById('customerAPeopleFeedAnchor');
    if (ancla && ancla.nextElementSibling !== feed) ancla.after(feed);
  }
}

function mostrarVistaAPeople(nombre) {
  window.apBack?.before();

  ubicarFeedAPeople(false);

  const vistas = {
    community: document.getElementById(
      'apeopleCommunityView'
    ),

    experiences: document.getElementById(
      'apeopleExperiencesView'
    ),

    publications: document.getElementById(
      'apeoplePublicationsView'
    )
  };

  if (!vistas[nombre]) return;

  apeopleVistaActual = nombre;

  Object.entries(vistas).forEach(([key, section]) => {

    if (section) {
      section.hidden = key !== nombre;
    }

  });

  document.querySelectorAll(
    '[data-apeople-view]'
  ).forEach(button => {

    const activa =
      button.dataset.apeopleView === nombre;

    button.classList.toggle('active', activa);

    button.setAttribute(
      'aria-pressed',
      String(activa)
    );

  });

  if (nombre === 'community') {
    cargarComunidadAPeople(true);
  }

  if (nombre === 'experiences') {
    cargarExperienciasAPeople();
  }

  if (nombre === 'publications') {
    cargarMisPublicacionesAPeople();
  }
}

document.querySelectorAll(
  '[data-apeople-view]'
).forEach(button => {

  button.addEventListener('click', () => {

    mostrarVistaAPeople(
      button.dataset.apeopleView
    );

  });

});

// ==================================================
// APEOPLE - NAVEGACIÓN INTERNA DEL ADMINISTRADOR
// ==================================================

function mostrarVistaAPeopleAdmin(nombre) {
  window.apBack?.before();

  const vistas = {
    feed: document.getElementById('adminAPeopleFeedView'),

    reviews: document.getElementById(
      'adminAPeopleReviewsView'
    ),

    comments: document.getElementById(
      'adminAPeopleCommentsView'
    )

  };

  if (!vistas[nombre]) return;

  Object.entries(vistas).forEach(([key, section]) => {

    if (section) {
      section.hidden = key !== nombre;
    }

  });

  document.querySelectorAll(
    '[data-admin-apeople-view]'
  ).forEach(button => {

    const activa =
      button.dataset.adminApeopleView === nombre;

    button.classList.toggle('active', activa);

    button.setAttribute(
      'aria-pressed',
      String(activa)
    );

  });

  const metricas = document.getElementById('adminAPeopleMetrics');
  if (metricas) metricas.hidden = nombre !== 'reviews';

  if (nombre === 'feed') {
    ubicarFeedAPeople(true);
    const feed = document.getElementById('apeopleCommunityView');
    if (feed) feed.hidden = false;
    apeopleProductoFiltro = null;
    apeoplePedidoFiltro = null;
    cargarComunidadAPeople(true);
  }

  if (nombre === 'reviews') {
    cargarResenasAPeopleAdmin();
  }

  if (nombre === 'comments') {
    cargarComentariosAPeopleAdmin();
  }
}

document.querySelectorAll(
  '[data-admin-apeople-view]'
).forEach(button => {

  button.addEventListener('click', () => {

    mostrarVistaAPeopleAdmin(
      button.dataset.adminApeopleView
    );

  });

});

// ==================================================
// APEOPLE - CARGAR PUBLICACIONES DE LA COMUNIDAD
// ==================================================

async function cargarComunidadAPeople(reiniciar = true) {

  const feed = document.getElementById(
    'apeopleFeed'
  );

  const mensaje = document.getElementById(
    'apeopleCommunityMessage'
  );

  const cargarMas = document.getElementById(
    'apeopleLoadMoreBtn'
  );

  if (!feed || !mensaje) return;

  if (apeopleCargando && !reiniciar) return;

  const consulta = ++apeopleConsultaActual;

  const productoFiltro = apeopleProductoFiltro;
  const sesionInicioFeed = apeopleSesionActual;
  const role=adminSection?.hidden?'customer':'admin';
  const sameFeed=feed.apDisplayKey?.session===sesionInicioFeed&&
    feed.apDisplayKey?.filter===productoFiltro&&feed.apDisplayKey?.role===role;
  const retain=reiniciar&&sameFeed&&apeoplePublicaciones.length>0;
  const oldMoreHidden=cargarMas?.hidden ?? true;
  const feedTurn=reiniciar?(feed.apFeedTurn=(feed.apFeedTurn||0)+1):feed.apFeedTurn;

  apeopleCargando = true;

  if (cargarMas) cargarMas.hidden = true;

  if(reiniciar&&!retain){
    apeopleOffset=0;
    apeoplePublicaciones=[];
    feed.replaceChildren();
    feed.apDisplayKey=null;
  }

  mensaje.replaceChildren();

  const aviso = document.createElement('p');

  aviso.textContent =
    'Consultando publicaciones...';

  mensaje.appendChild(aviso);

  // MOSTRAR TODA LA COMUNIDAD

  if (productoFiltro) {

    const verTodas = document.createElement('button');

    verTodas.type = 'button';

    verTodas.className = 'secondary-btn';

    verTodas.textContent = 'Ver toda la comunidad';

    verTodas.addEventListener('click', () => {
      window.apBack?.before();
      apeopleProductoFiltro = null;

      cargarComunidadAPeople(true);

    });

    mensaje.appendChild(verTodas);
  }

  try {

    const { data, error } = await supabaseClient.rpc(
      'apeople_obtener_publicaciones',
      {
        p_product_id: productoFiltro,
        p_limit: 20,
        p_offset: reiniciar?0:apeopleOffset
      }
    );

    if (consulta !== apeopleConsultaActual) return;

    if (error) throw error;

    if(reiniciar&&retain){
      apeopleOffset=0;
      apeoplePublicaciones=[];
      feed.replaceChildren();
    }
    feed.apDisplayKey={session:sesionInicioFeed,filter:productoFiltro,role};
    const publicaciones = data || [];

    const vistas = new Set(apeoplePublicaciones.map(p => p.id));
    const nuevas = publicaciones.filter(p => {
      if (vistas.has(p.id)) return false;
      vistas.add(p.id);
      return true;
    });
    apeoplePublicaciones.push(...nuevas);
    apeopleOffset += publicaciones.length;
    renderizarComunidadAPeople(nuevas);
    if (window.apReviewPhotos) {
      void window.apReviewPhotos.attachFeed(supabaseClient,feed,nuevas,
        () => feedTurn === feed.apFeedTurn && productoFiltro === apeopleProductoFiltro &&
          sesionInicioFeed === apeopleSesionActual,
        fotos => abrirVisorFotosAPeople(fotos,0,{title:'Fotos compartidas por el comprador'})).catch(()=>{});
    }
    // Las reseñas aparecen al llegar; los comentarios de muestra no detienen el feed.
    void cargarMuestraComentariosAPeople(nuevas).then(previas => {
      if (feedTurn !== feed.apFeedTurn || productoFiltro !== apeopleProductoFiltro ||
          sesionInicioFeed !== apeopleSesionActual) return;
      for (const publicacion of nuevas) {
        const tarjeta = feed.querySelector('.apeople-feed-review[data-review-id="'+CSS.escape(String(publicacion.id))+'"]');
        if (!tarjeta) continue;
        publicacion.comentariosPrevios = previas.get(publicacion.id) || [];
        mostrarComentarioPrevioAPeople(tarjeta, publicacion.comentariosPrevios);
      }
    });

    if (!apeoplePublicaciones.length) {

      aviso.textContent = productoFiltro

        ? 'Este producto todavía no tiene opiniones.'

        : 'Todavía no hay publicaciones en APeople.';

    } else {

      aviso.textContent = productoFiltro

        ? 'Opiniones del producto seleccionado.'

        : '';

    }

    if (cargarMas) {
      cargarMas.hidden = publicaciones.length < 20;
    }

  } catch (error) {

    if (consulta !== apeopleConsultaActual) return;

    console.error(
      'Error consultando APeople:',
      error
    );

    aviso.textContent=apeoplePublicaciones.length
      ?'No pudimos actualizar. Conservamos las publicaciones que ya estaban en pantalla.'
      :'No se pudieron consultar las publicaciones.';
    const retry=document.createElement('button');
    retry.type='button';retry.className='secondary-btn';retry.textContent='Reintentar';
    retry.addEventListener('click',()=>void cargarComunidadAPeople(reiniciar));
    mensaje.appendChild(retry);

    if(cargarMas&&apeoplePublicaciones.length)cargarMas.hidden=retain?oldMoreHidden:false;

  } finally {

    if (consulta === apeopleConsultaActual) {
      apeopleCargando = false;
    }

  }
}

// ==================================================
// APEOPLE - MOSTRAR PUBLICACIONES
// ==================================================

async function cargarMuestraComentariosAPeople(publicaciones) {
  const muestras = new Map();
  const ids = publicaciones.filter(p => Number(p.total_comments) > 0).map(p => p.id);
  if (!ids.length) return muestras;
  try {
    const {data,error} = await supabaseClient.from('comunidad_comentarios')
      .select('id, review_id, nombre_publico, comment_text, created_at')
      .in('review_id', ids).is('parent_comment_id', null).order('created_at', {ascending:false}).limit(60);
    if (error) return muestras;
    for (const comentario of data || []) {
      const lista = muestras.get(comentario.review_id) || [];
      if (lista.length < 2) lista.push(comentario);
      muestras.set(comentario.review_id, lista);
    }
  } catch {}
  return muestras;
}

function nombrePublicoAPeople(nombre, esResena = false) {
  const valor = String(nombre || '').trim();
  return valor && !/^(comprador|cliente) verificado$/i.test(valor)
    ? valor
    : (esResena ? 'Comprador anónimo' : 'Comentario anónimo');
}

function crearFotoCatalogoAPeople(producto, compacta = false) {
  const marco = document.createElement('div');
  marco.className = 'apeople-feed-photo' + (compacta ? ' apeople-feed-photo-admin' : '');
  const nombre = producto.product_name || 'Producto';
  const foto = urlFotoPedidoAdmin(producto.product_image_url);
  function sinFoto() {
    const aviso = document.createElement('p');
    aviso.className = 'muted';
    aviso.textContent = 'Sin foto del catálogo';
    marco.replaceChildren(aviso);
  }
  if (!foto) {
    sinFoto();
    return marco;
  }
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.setAttribute('aria-label', 'Ampliar foto del catálogo: '+nombre);
  const imagen = document.createElement('img');
  imagen.alt = 'Foto del catálogo: '+nombre;
  imagen.loading = 'lazy';
  imagen.decoding = 'async';
  if(window.apProductGallery?.loadPreview) window.apProductGallery.loadPreview(imagen,foto,sinFoto);
  else { imagen.addEventListener('error',sinFoto,{once:true}); imagen.src=foto; }
  boton.addEventListener('click', () => abrirVisorFotosAPeople([{url:foto,preview:window.apProductGallery?.preview(foto)}], 0, {title:nombre, product:true}));
  boton.append(imagen);
  marco.append(boton);
  return marco;
}

function renderizarComunidadAPeople(publicaciones) {
  const feed = document.getElementById('apeopleFeed');
  if (!feed) return;

  const grupos = new Map([...feed.querySelectorAll('.apeople-feed-product')]
    .map(grupo => [grupo.dataset.apGroup, grupo.querySelector('.apeople-feed-reviews')]));
  const productos = new Map();
  for (const publicacion of publicaciones) {
    const llave = String(publicacion.product_id || ('reseña-' + publicacion.id));
    if (grupos.get(llave)) {
      grupos.get(llave).append(crearTarjetaAPeople(publicacion));
    } else {
      if (!productos.has(llave)) productos.set(llave, []);
      productos.get(llave).push(publicacion);
    }
  }
  const contenido = document.createDocumentFragment();
  for (const [llave, publicadas] of productos) {
    const producto = publicadas[0];
    const grupo = document.createElement('article');
    grupo.className = 'apeople-feed-product';
    grupo.dataset.apGroup = llave;
    const encabezado = document.createElement('header');
    encabezado.className = 'apeople-feed-product-header';
    const marca = document.createElement('span');
    marca.className = 'eyebrow';
    marca.textContent = 'AP ACCESORIOS · CATÁLOGO';
    const titulo = document.createElement('h3');
    titulo.textContent = producto.product_name || 'Producto';
    encabezado.append(marca, titulo);
    const opiniones = document.createElement('section');
    opiniones.className = 'apeople-feed-reviews';
    opiniones.setAttribute('aria-label','Opiniones de '+titulo.textContent);
    for (const publicacion of publicadas) opiniones.append(crearTarjetaAPeople(publicacion));
    grupo.append(encabezado,crearFotoCatalogoAPeople(producto),opiniones);
    contenido.append(grupo);
  }
  feed.append(contenido);
}

// ==================================================
// APEOPLE - TARJETA DE PUBLICACIÓN
// ==================================================

function crearTarjetaAPeople(publicacion) {

  const tarjeta = document.createElement('article');

  tarjeta.className = 'apeople-post apeople-feed-review';

  tarjeta.dataset.reviewId = publicacion.id;

  const estrellas = Math.max(
    0,
    Math.min(
      5,
      Math.trunc(Number(publicacion.rating) || 0)
    )
  );

  tarjeta.innerHTML = `

    <div class="apeople-post-header">

      <div class="apeople-avatar">

        ${escapeHTML(
          nombrePublicoAPeople(publicacion.nombre_publico,true)
            .charAt(0)
            .toUpperCase()
        )}

      </div>

      <div class="apeople-author">

        <strong>
          ${escapeHTML(
            nombrePublicoAPeople(publicacion.nombre_publico,true)
          )}
        </strong>

        <small class="apeople-verified">
          ✓ Compra recibida
        </small>

        <small class="muted">
          ${escapeHTML(
            formatoFecha(publicacion.published_at)
          )}
        </small>

      </div>

    </div>

    <div
      class="apeople-stars"
      aria-label="${estrellas} de 5 estrellas"
    >

      ${'★'.repeat(estrellas)}
      ${'☆'.repeat(5 - estrellas)}

    </div>

    <div class="apeople-review-text">

      ${escapeHTML(publicacion.review_text || '')}

    </div>

    <details class="apeople-experience-details">
      <summary>Detalles de la entrega</summary>

      <p>
        Entrega:
        <strong>
          ${escapeHTML(
            publicacion.delivery_speed || ''
          )}
        </strong>
      </p>

      <p>
        Estado del producto:
        <strong>
          ${escapeHTML(
            publicacion.product_condition || ''
          )}
        </strong>
      </p>

      <p>
        Cumplió las expectativas:
        <strong>
          ${publicacion.met_expectations ? 'Sí' : 'No'}
        </strong>
      </p>

    </details>

    <div class="apeople-post-actions">

      <button
        type="button"
        class="apeople-like-btn ${publicacion.liked_by_me ? 'liked' : ''}"
        aria-label="Me gusta"
        aria-pressed="${Boolean(publicacion.liked_by_me)}"
      >

        ${publicacion.liked_by_me ? '♥' : '♡'}
        ${Number(publicacion.total_likes) || 0}

      </button>

      <button
        type="button"
        class="apeople-comment-btn"
        aria-expanded="false"
      >

        Comentarios
        ${Number(publicacion.total_comments) || 0}

      </button>

    </div>

  `;

  // ==================================================
  // EVENTO ME GUSTA
  // ==================================================

  const cuerpo = tarjeta.querySelector('.apeople-review-text');
  const opinion = String(publicacion.review_text || '').trim();
  if (cuerpo) {
    cuerpo.textContent = opinion;
    cuerpo.hidden = !opinion;
  }

  const botonLike = tarjeta.querySelector(
    '.apeople-like-btn'
  );

  botonLike?.addEventListener('click', () => {

    cambiarMeGustaAPeople(
      publicacion,
      botonLike
    );

  });

  // ==================================================
  // EVENTO COMENTARIOS
  // ==================================================

  const botonComentarios = tarjeta.querySelector(
    '.apeople-comment-btn'
  );

  botonComentarios?.addEventListener('click', () => {

    abrirComentariosAPeople(
      publicacion,
      tarjeta,
      botonComentarios
    );

  });

  mostrarComentarioPrevioAPeople(tarjeta, publicacion.comentariosPrevios || []);
  return tarjeta;
}

function mostrarComentarioPrevioAPeople(tarjeta, previas) {
  if (previas.length && !tarjeta.querySelector('.apeople-interacciones-previas')) {
    const lista = document.createElement('div');
    lista.className = 'apeople-interacciones-previas';
    lista.setAttribute('aria-label','Comentarios recientes');
    for (const comentario of previas) {
      const linea = document.createElement('p');
      linea.dataset.commentId = comentario.id;
      const nombre = document.createElement('strong');
      nombre.textContent = nombrePublicoAPeople(comentario.nombre_publico);
      const texto = String(comentario.comment_text || '');
      linea.append(nombre,' ',texto.length > 130 ? texto.slice(0,127)+'…' : texto);
      lista.append(linea);
    }
    tarjeta.append(lista);
  }
}

// ==================================================
// APEOPLE - ACTUALIZAR PUBLICACIONES
// ==================================================

document.getElementById('apeopleRefreshBtn')
  ?.addEventListener('click', () => {

    cargarComunidadAPeople(true);

  });

// ==================================================
// APEOPLE - CARGAR MÁS PUBLICACIONES
// ==================================================

document.getElementById('apeopleLoadMoreBtn')
  ?.addEventListener('click', () => {

    cargarComunidadAPeople(false);

  });

// ==================================================
// APEOPLE - ME GUSTA
// ==================================================

async function cambiarMeGustaAPeople(publicacion, boton) {

  if (!boton || boton.disabled) return;

  const estadoAnterior =
    Boolean(publicacion.liked_by_me);

  const nuevoEstado = !estadoAnterior;

  boton.disabled = true;

  try {

    const { data, error } = await supabaseClient.rpc(
      'apeople_me_gusta',
      {
        p_review_id: publicacion.id,
        p_liked: nuevoEstado
      }
    );

    if (error) throw error;

    if (data !== nuevoEstado) {

      throw new Error(
        'No se pudo confirmar la reacción.'
      );

    }

    publicacion.liked_by_me = nuevoEstado;

    publicacion.total_likes = Math.max(
      0,
      (Number(publicacion.total_likes) || 0) +
      (nuevoEstado ? 1 : -1)
    );

    boton.textContent =
      `${nuevoEstado ? '♥' : '♡'} ${publicacion.total_likes}`;

    boton.classList.toggle(
      'liked',
      nuevoEstado
    );

    boton.setAttribute(
      'aria-pressed',
      String(nuevoEstado)
    );

  } catch (error) {

    console.error(
      'Error registrando Me gusta:',
      error
    );

    notify(
      'No se pudo registrar tu reacción. Intenta nuevamente.'
    );

  } finally {

    boton.disabled = false;

  }
}

// ==================================================
// APEOPLE - COMENTARIOS DE PUBLICACIONES
// ==================================================

function abrirComentariosAPeople(publicacion, tarjeta, boton) {
  let panel = tarjeta.querySelector('.apeople-comments-panel');
  const previa = tarjeta.querySelector('.apeople-interacciones-previas');
  if (panel) {
    panel.hidden = !panel.hidden;
    boton.setAttribute('aria-expanded', String(!panel.hidden));
    if (previa) previa.hidden = !panel.hidden;
    if (!panel.hidden) void cargarComentariosAPeople(publicacion,panel,boton);
    return;
  }

  panel = document.createElement('section');
  panel.className = 'apeople-comments-panel';
  panel.innerHTML = `
    <div class="apeople-comments-heading"><strong>Comentarios</strong></div>
    <p class="apeople-comments-message muted" aria-live="polite"></p>
    <div class="apeople-comments-list"></div>
    <form class="apeople-comment-form">
      <div class="apeople-reply-target" hidden>
        <span aria-live="polite"></span>
        <button type="button" class="secondary-btn" data-ap-cancel-reply>Cancelar respuesta</button>
      </div>
      <textarea class="apeople-comment-input" placeholder="Comparte tu opinión..."
        aria-label="Escribe tu comentario" maxlength="1000" rows="3" required></textarea>
      <p class="muted">Al publicar, se mostrará el nombre de tu cuenta en APeople.</p>
      <button type="submit" class="primary-btn">Publicar comentario</button>
    </form>`;

  tarjeta.appendChild(panel);
  if (previa) previa.hidden = true;
  boton.setAttribute('aria-expanded','true');

  panel.querySelector('[data-ap-cancel-reply]').addEventListener('click',()=>{
    seleccionarRespuestaAPeople(panel,null);
    panel.querySelector('.apeople-comment-input').focus();
  });
  panel.querySelector('.apeople-comment-form').addEventListener('submit', event=>{
    event.preventDefault();
    void enviarComentarioAPeople(publicacion,panel,boton);
  });
  void cargarComentariosAPeople(publicacion,panel,boton);
}

function seleccionarRespuestaAPeople(panel,comentario) {
  panel.dataset.replyTo = comentario?.id || '';
  const destino = panel.querySelector('.apeople-reply-target');
  const campo = panel.querySelector('.apeople-comment-input');
  destino.hidden = !comentario;
  destino.querySelector('span').textContent = comentario
    ? 'Respondiendo a '+nombrePublicoAPeople(comentario.nombre_publico)
    : '';
  campo.placeholder = comentario ? 'Escribe tu respuesta...' : 'Comparte tu opinión...';
}

function dibujarComentarioAPeople(comentario,panel,principal,eliminar) {
  const tarjeta = document.createElement('article');
  tarjeta.className = 'apeople-comment' + (principal ? '' : ' apeople-comment-reply');
  const cabecera = document.createElement('div');
  cabecera.className = 'apeople-comment-header';
  const autor = document.createElement('strong');
  autor.textContent = nombrePublicoAPeople(comentario.nombre_publico);
  const fecha = document.createElement('small');
  fecha.className = 'muted';
  fecha.textContent = formatoFecha(comentario.created_at);
  cabecera.append(autor,fecha);
  const cuerpo = document.createElement('p');
  cuerpo.textContent = comentario.comment_text || '';
  tarjeta.append(cabecera);
  if (comentario.autor_administrador) {
    const insignia = document.createElement('span');
    insignia.className = 'apeople-admin-reply-badge';
    insignia.textContent = 'Administración';
    tarjeta.append(insignia);
  }
  tarjeta.append(cuerpo);
  const acciones = document.createElement('div');
  acciones.className = 'apeople-own-actions';
  if (principal) {
    const responder = document.createElement('button');
    responder.type = 'button';
    responder.className = 'apeople-reply-btn';
    responder.textContent = 'Responder';
    responder.setAttribute('aria-label','Responder a '+autor.textContent);
    responder.addEventListener('click',()=>{
      if (panel.querySelector('.apeople-comment-input').disabled) return;
      seleccionarRespuestaAPeople(panel,comentario);
      panel.querySelector('.apeople-comment-input').focus();
    });
    acciones.append(responder);
  }
  if (comentario.es_mio === true) {
    const borrar = document.createElement('button');
    borrar.type = 'button';
    borrar.className = 'apeople-reply-btn';
    borrar.textContent = 'Eliminar';
    borrar.setAttribute('aria-label',principal ? 'Eliminar mi comentario' : 'Eliminar mi respuesta');
    borrar.addEventListener('click',()=>void eliminar(comentario,borrar));
    acciones.append(borrar);
  }
  if (acciones.childElementCount) tarjeta.append(acciones);
  return tarjeta;
}

async function eliminarComentarioAPeople(publicacion,panel,botonComentarios,comentario,control) {
  if (control.disabled) return;
  const contexto = comentario.parent_comment_id ? 'esta respuesta' : 'este comentario';
  if (!window.confirm('¿Eliminar '+contexto+'? No podrás deshacerlo. Las demás respuestas se conservan.')) return;
  control.disabled = true;
  try {
    const {data,error} = await supabaseClient.rpc('apeople_eliminar_comentario_propio',{p_comment_id:comentario.id});
    if (error) throw error;
    if (data !== true) {
      notify('El comentario ya no está disponible para eliminar.');
      if (panel.isConnected) await cargarComentariosAPeople(publicacion,panel,botonComentarios);
      return;
    }
    if (!panel.isConnected) return;
    if (panel.dataset.replyTo === comentario.id) seleccionarRespuestaAPeople(panel,null);
    publicacion.total_comments = Math.max(0,(Number(publicacion.total_comments)||0)-1);
    botonComentarios.textContent = 'Comentarios '+publicacion.total_comments;
    publicacion.comentariosPrevios = (publicacion.comentariosPrevios || []).filter(c=>c.id!==comentario.id);
    const previa = panel.parentElement?.querySelector('.apeople-interacciones-previas');
    for (const linea of previa?.querySelectorAll('p[data-comment-id]') || []) {
      if (linea.dataset.commentId === comentario.id) linea.remove();
    }
    if (previa && !previa.childElementCount) previa.remove();
    const recuperarFoco = document.activeElement === control;
    // Immediately remove the deleted body, even when the refresh fails.
    control.closest('.apeople-comment')?.remove();
    if (recuperarFoco) {
      const titulo=panel.querySelector('.apeople-comments-heading');
      titulo.tabIndex=-1; titulo.focus({preventScroll:true});
    }
    notify(comentario.parent_comment_id ? 'Respuesta eliminada.' : 'Comentario eliminado.');
    await cargarComentariosAPeople(publicacion,panel,botonComentarios);
  } catch {
    notify('No se pudo eliminar. Inténtalo nuevamente.');
  } finally {
    control.disabled = false;
  }
}

async function cargarComentariosAPeople(publicacion,panel,botonComentarios) {
  const reviewId=publicacion.id;
  const eliminar=(comentario,control)=>eliminarComentarioAPeople(publicacion,panel,botonComentarios,comentario,control);
  const lista = panel.querySelector('.apeople-comments-list');
  const mensaje = panel.querySelector('.apeople-comments-message');
  const consulta = String(Number(panel.dataset.commentsQuery || 0) + 1);
  panel.dataset.commentsQuery = consulta;
  mensaje.textContent = 'Consultando comentarios...';
  const campos = 'id, nombre_publico, comment_text, created_at, parent_comment_id, autor_administrador, es_mio';
  try {
    const {data:principales,error} = await supabaseClient.from('comunidad_comentarios')
      .select(campos).eq('review_id',reviewId).is('parent_comment_id',null)
      .order('created_at',{ascending:false}).limit(30);
    if (error) throw error;
    const hilos = new Map();
    if (principales?.length) {
      const respuestas = await supabaseClient.from('comunidad_comentarios')
        .select(campos).eq('review_id',reviewId).in('parent_comment_id',principales.map(c=>c.id))
        .order('created_at',{ascending:true}).limit(120);
      if (respuestas.error) throw respuestas.error;
      for (const respuesta of respuestas.data || []) {
        const hilo = hilos.get(respuesta.parent_comment_id) || [];
        hilo.push(respuesta);
        hilos.set(respuesta.parent_comment_id,hilo);
      }
    }
    if (!panel.isConnected || panel.dataset.commentsQuery !== consulta) return;
    const fragmento = document.createDocumentFragment();
    for (const comentario of principales || []) {
      const raiz = dibujarComentarioAPeople(comentario,panel,true,eliminar);
      const respuestas = hilos.get(comentario.id);
      if (respuestas?.length) {
        const hilo = document.createElement('div');
        hilo.className = 'apeople-replies';
        hilo.setAttribute('aria-label','Respuestas a '+nombrePublicoAPeople(comentario.nombre_publico));
        for (const respuesta of respuestas) hilo.append(dibujarComentarioAPeople(respuesta,panel,false,eliminar));
        raiz.append(hilo);
      }
      fragmento.append(raiz);
    }
    lista.replaceChildren(fragmento);
    mensaje.textContent = principales?.length ? '' : 'Sé el primero en comentar.';
  } catch (error) {
    if (!panel.isConnected || panel.dataset.commentsQuery !== consulta) return;
    console.error('Error cargando comentarios:',error);
    mensaje.textContent = 'No se pudieron consultar los comentarios.';
  }
}

async function enviarComentarioAPeople(publicacion,panel,botonComentarios) {
  const campo = panel.querySelector('.apeople-comment-input');
  const boton = panel.querySelector('button[type="submit"]');
  if (!campo || !boton || boton.disabled) return;

  const texto = campo.value.trim();
  if (!texto || texto.length > 1000) { notify('Escribe un comentario válido.'); return; }
  const padre = panel.dataset.replyTo || null;
  const cancelar = panel.querySelector('[data-ap-cancel-reply]');
  boton.disabled = campo.disabled = cancelar.disabled = true;
  boton.textContent = 'Publicando...';
  try {
    const params = {p_review_id:publicacion.id,p_comment_text:texto};
    if (padre) params.p_parent_comment_id = padre;
    const {data,error} = await supabaseClient.rpc(
      padre ? 'apeople_responder_con_nombre' : 'apeople_comentar_con_nombre',params
    );
    if (error) throw error;
    if (!data) throw new Error('No se confirmó el comentario.');
    campo.value = '';
    seleccionarRespuestaAPeople(panel,null);
    publicacion.total_comments = (Number(publicacion.total_comments) || 0) + 1;
    botonComentarios.textContent = 'Comentarios '+publicacion.total_comments;
    notify(padre ? 'Respuesta publicada.' : 'Comentario publicado.');
    await cargarComentariosAPeople(publicacion,panel,botonComentarios);
  } catch (error) {
    console.error('Error publicando comentario:',error);
    notify(error?.code === '22023'
      ? 'Revisa que tu cuenta tenga un nombre registrado.'
      : 'No se pudo publicar. Revisa la conexión o actualiza los comentarios.');
  } finally {
    boton.disabled = campo.disabled = cancelar.disabled = false;
    boton.textContent = 'Publicar comentario';
  }
}

// ==================================================
// APEOPLE - EXPERIENCIAS PENDIENTES
// ==================================================

async function cargarExperienciasAPeople() {

  const lista = document.getElementById(
    'apeopleExperiencesList'
  );

  const mensaje = document.getElementById(
    'apeopleExperiencesMessage'
  );

  const contador = document.getElementById(
    'apeoplePendingCount'
  );

  if (!lista || !mensaje) return;

  const sesionConsulta = apeopleSesionActual;

  mensaje.textContent =
    'Consultando tus experiencias...';

  lista.replaceChildren();

  try {

    const { data, error } = await supabaseClient.rpc(
      'cliente_productos_pendientes_resena'
    );

    if (sesionConsulta !== apeopleSesionActual) return;

    if (error) throw error;

    apeopleExperiencias = data || [];

    if (contador) {

      contador.textContent =
        apeopleExperiencias.length;

      contador.hidden =
        apeopleExperiencias.length === 0;

    }

    // FILTRAR EXPERIENCIAS POR PEDIDO

    const experienciasVisibles =
      apeopleExperiencias.filter(experiencia =>

        !apeoplePedidoFiltro ||

        String(experiencia.sale_id) ===
        String(apeoplePedidoFiltro)

      );

    lista.replaceChildren();

    if (apeoplePedidoFiltro) {

      const botonTodas =
        document.createElement('button');

      botonTodas.type = 'button';

      botonTodas.className = 'secondary-btn';

      botonTodas.textContent =
        'Ver todas mis experiencias';

      botonTodas.addEventListener('click', () => {

        apeoplePedidoFiltro = null;

        cargarExperienciasAPeople();

      });

      lista.appendChild(botonTodas);
    }

    // COMPROBAR EXPERIENCIAS DISPONIBLES

    if (!experienciasVisibles.length) {

      mensaje.textContent = apeoplePedidoFiltro

        ? 'Este pedido no tiene experiencias pendientes.'

        : 'No tienes experiencias pendientes por compartir.';

      return;
    }

    mensaje.textContent = apeoplePedidoFiltro

      ? 'Califica los productos de este pedido.'

      : 'Califica los productos que has recibido.';

    experienciasVisibles.forEach(experiencia => {

      lista.appendChild(
        crearTarjetaExperienciaAPeople(experiencia)
      );

    });

  } catch (error) {

    if (sesionConsulta !== apeopleSesionActual) return;

    console.error(
      'Error consultando experiencias:',
      error
    );

    apeopleExperiencias = [];

    if (contador) contador.hidden = true;

    mensaje.textContent =
      'No se pudieron consultar tus experiencias.';

  }
}

// ==================================================
// APEOPLE - TARJETA DE EXPERIENCIA
// ==================================================

function crearTarjetaExperienciaAPeople(experiencia) {

  const tarjeta = document.createElement('article');

  tarjeta.className =
    'apeople-experience-card';

  // FOTOGRAFÍA DEL PRODUCTO

  const imagen = document.createElement('img');

  imagen.className =
    'apeople-experience-image';

  imagen.alt =
    experiencia.product_name || 'Producto';

  imagen.loading = 'lazy';

  imagen.decoding = 'async';

  if (experiencia.image_url) {

    imagen.src = experiencia.image_url;

  } else {

    imagen.hidden = true;

  }

  imagen.addEventListener('error', () => {

    imagen.hidden = true;

  });

  // INFORMACIÓN DEL PRODUCTO

  const informacion = document.createElement('div');

  informacion.className =
    'apeople-experience-info';

  const nombre = document.createElement('strong');

  nombre.textContent =
    experiencia.product_name || 'Producto';

  // FECHA DE RECEPCIÓN

  const fecha = document.createElement('small');

  fecha.className = 'muted';

  fecha.textContent =
    'Recibido: ' +
    formatoFecha(experiencia.delivered_at);

  // ESTADO DE LA EXPERIENCIA

  const estado = document.createElement('span');

  estado.className =
    'apeople-experience-status';

  estado.textContent =

    experiencia.review_status === 'draft'

      ? 'Encuesta guardada'

      : 'Pendiente de calificar';

  // BOTÓN PARA CALIFICAR

  const boton = document.createElement('button');

  boton.type = 'button';

  boton.className =
    'primary-btn apeople-rate-btn';

  boton.textContent =

    experiencia.review_status === 'draft'

      ? 'Continuar experiencia'

      : 'Calificar producto';

  boton.addEventListener('click', () => {

    abrirEncuestaAPeople(experiencia);

  });

  informacion.append(
    nombre,
    fecha,
    estado,
    boton
  );

  tarjeta.append(
    imagen,
    informacion
  );

  return tarjeta;
}

// ==================================================
// APEOPLE - ENCUESTA DE SATISFACCIÓN
// ==================================================

async function abrirEncuestaAPeople(experiencia) {

  document.getElementById(
    'apeopleSurveyModal'
  )?.remove();

  const sesionConsulta = apeopleSesionActual;

  const modal = document.createElement('dialog');

  modal.id = 'apeopleSurveyModal';

  modal.className = 'apeople-survey-modal';

  modal.innerHTML = `

    <div class="apeople-survey-content">

      <div class="apeople-survey-header">

        <div>
          <p class="eyebrow">APEOPLE</p>
          <h2>Cuéntanos tu experiencia</h2>
        </div>

        <button
          type="button"
          class="secondary-btn"
          id="apeopleCloseSurvey"
          aria-label="Cerrar encuesta"
        >✕</button>

      </div>

      <p class="muted">
        Tu opinión nos ayuda a mejorar.
      </p>

      <h3>
        ${escapeHTML(
          experiencia.product_name || 'Producto'
        )}
      </h3>

      <form id="apeopleSurveyForm">

        <label>
          ¿Cómo calificas tu compra?
        </label>

        <div
          class="apeople-rating-selector"
          role="group"
          aria-label="Calificación del producto"
        >

          ${[1, 2, 3, 4, 5].map(numero => `

            <button
              type="button"
              class="apeople-rating-star"
              data-rating="${numero}"
              aria-label="${numero} de 5 estrellas"
              aria-pressed="false"
            >☆</button>

          `).join('')}

        </div>

        <p
          id="apeopleRatingLabel"
          class="muted"
        >
          Selecciona una calificación
        </p>

        <label for="apeopleDeliverySpeed">
          ¿Cómo fue la rapidez de entrega?
        </label>

        <select
          id="apeopleDeliverySpeed"
          required
        >
          <option value="">Selecciona una opción</option>
          <option value="Muy rápida">Muy rápida</option>
          <option value="Normal">Normal</option>
          <option value="Demorada">Demorada</option>
        </select>

        <label for="apeopleProductCondition">
          ¿En qué estado recibiste el producto?
        </label>

        <select
          id="apeopleProductCondition"
          required
        >
          <option value="">Selecciona una opción</option>
          <option value="Excelente">Excelente</option>
          <option value="Bueno">Bueno</option>
          <option value="Regular">Regular</option>
          <option value="Malo">Malo</option>
        </select>

        <label for="apeopleExpectations">
          ¿Cumplió tus expectativas?
        </label>

        <select
          id="apeopleExpectations"
          required
        >
          <option value="">Selecciona una opción</option>
          <option value="true">Sí</option>
          <option value="false">No</option>
        </select>

        <label for="apeopleReviewText">
          Cuéntanos un poco más (opcional)
        </label>

        <textarea
          id="apeopleReviewText"
          rows="4"
          maxlength="1000"
          placeholder="¿Qué te gustó del producto?"
        ></textarea>

        <label class="apeople-anonymous-option">

          <input
            type="checkbox"
            id="apeopleAnonymous"
            checked
          >

          Mantener mi nombre en privado

        </label>

        <p class="muted">
          Si publicas de forma anónima, tu nombre
          aparecerá como Comprador verificado.
        </p>

        <p
          id="apeopleSurveyMessage"
          class="message"
          aria-live="polite"
        ></p>

        <button
          type="submit"
          class="primary-btn"
          id="apeopleSaveSurvey"
        >
          Guardar experiencia
        </button>

      </form>

    </div>

  `;

  document.body.appendChild(modal);

  const formulario = modal.querySelector(
    '#apeopleSurveyForm'
  );

  const mensaje = modal.querySelector(
    '#apeopleSurveyMessage'
  );

  const botonGuardar = modal.querySelector(
    '#apeopleSaveSurvey'
  );

  const botonCerrar = modal.querySelector(
    '#apeopleCloseSurvey'
  );

  const estrellas = modal.querySelectorAll(
    '[data-rating]'
  );

  const etiquetas = [
    '',
    'Muy insatisfecho',
    'Insatisfecho',
    'Aceptable',
    'Muy bueno',
    'Excelente'
  ];

  let calificacion = 0;

  let guardando = false;

  // ==================================================
  // CALIFICACIÓN POR ESTRELLAS
  // ==================================================

  function actualizarEstrellas(valor) {

    calificacion = Number(valor) || 0;

    estrellas.forEach(estrella => {

      const seleccionada =
        Number(estrella.dataset.rating) <= calificacion;

      estrella.textContent =
        seleccionada ? '★' : '☆';

      estrella.classList.toggle(
        'selected',
        seleccionada
      );

      estrella.setAttribute(
        'aria-pressed',
        String(seleccionada)
      );

    });

    modal.querySelector(
      '#apeopleRatingLabel'
    ).textContent =

      etiquetas[calificacion] ||
      'Selecciona una calificación';

  }

  let pulsoCalificacion;
  estrellas.forEach(estrella => {

    estrella.addEventListener('click', () => {

      actualizarEstrellas(
        estrella.dataset.rating
      );
      pulsoCalificacion?.cancel();
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        pulsoCalificacion = estrella.animate?.(
          [{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: .45 }, { transform: 'scale(1)' }],
          { duration: 150, easing: 'ease-out' }
        );
      }

    });

  });

  // ==================================================
  // CERRAR ENCUESTA
  // ==================================================

  botonCerrar.addEventListener('click', () => {

    if (!guardando) modal.close();

  });

  modal.addEventListener('cancel', event => {

    if (guardando) event.preventDefault();

  });

  modal.addEventListener('close', () => {

    modal.remove();

  });

  modal.showModal();

  // ==================================================
  // RECUPERAR ENCUESTA GUARDADA
  // ==================================================

  if (experiencia.review_status === 'draft') {

    const controles = formulario.querySelectorAll(
      'button, input, select, textarea'
    );

    controles.forEach(control => {

      control.disabled = true;

    });

    mensaje.textContent =
      'Recuperando tu experiencia guardada...';

    try {

      const { data, error } = await supabaseClient.rpc(
        'cliente_mis_borradores_resenas'
      );

      if (
        sesionConsulta !== apeopleSesionActual ||
        !modal.isConnected
      ) return;

      if (error) throw error;

      const borrador = (data || []).find(

        item =>
          item.sale_item_id === experiencia.sale_item_id

      );

      if (!borrador) {

        throw new Error(
          'No se encontró el borrador.'
        );

      }

      actualizarEstrellas(borrador.rating);

      modal.querySelector(
        '#apeopleDeliverySpeed'
      ).value = borrador.delivery_speed;

      modal.querySelector(
        '#apeopleProductCondition'
      ).value = borrador.product_condition;

      modal.querySelector(
        '#apeopleExpectations'
      ).value = String(
        borrador.met_expectations
      );

      modal.querySelector(
        '#apeopleReviewText'
      ).value = borrador.review_text || '';

      modal.querySelector(
        '#apeopleAnonymous'
      ).checked = Boolean(
        borrador.is_anonymous
      );

      controles.forEach(control => {

        control.disabled = false;

      });

      mensaje.textContent = '';

    } catch (error) {

      if (
        sesionConsulta !== apeopleSesionActual ||
        !modal.isConnected
      ) return;

      console.error(
        'Error recuperando encuesta:',
        error
      );

      mensaje.textContent =
        'No se pudo recuperar tu experiencia. Cierra e intenta nuevamente.';

      return;
    }
  }

  // ==================================================
  // GUARDAR ENCUESTA EN SUPABASE
  // ==================================================

  formulario.addEventListener(
    'submit',
    async event => {

      event.preventDefault();

      if (guardando || botonGuardar.disabled) return;

      if (calificacion < 1 || calificacion > 5) {

        mensaje.textContent =
          'Selecciona una calificación de 1 a 5 estrellas.';

        return;
      }

      const modalidadAnonima = modal.querySelector('#apeopleAnonymous').checked;
      guardando = true;

      botonGuardar.disabled = true;

      botonCerrar.disabled = true;

      botonGuardar.textContent = 'Guardando...';

      mensaje.textContent = '';

      try {

        const { data, error } =
          await supabaseClient.rpc(

            'cliente_guardar_encuesta',

            {
              p_sale_item_id:
                experiencia.sale_item_id,

              p_rating:
                calificacion,

              p_delivery_speed:
                modal.querySelector(
                  '#apeopleDeliverySpeed'
                ).value,

              p_product_condition:
                modal.querySelector(
                  '#apeopleProductCondition'
                ).value,

              p_met_expectations:
                modal.querySelector(
                  '#apeopleExpectations'
                ).value === 'true',

              p_review_text:
                modal.querySelector(
                  '#apeopleReviewText'
                ).value.trim() || null,

              p_is_anonymous:
                modal.querySelector(
                  '#apeopleAnonymous'
                ).checked
            }

          );

        if (
          sesionConsulta !== apeopleSesionActual ||
          !modal.isConnected
        ) return;

        if (error) throw error;

        if (!data) {

          throw new Error(
            'No se confirmó la encuesta.'
          );

        }

        experiencia.review_id = data;

        experiencia.review_status = 'draft';

        notify(
          'Experiencia guardada correctamente.'
        );

        modal.close();

        await cargarExperienciasAPeople();

        if (
          sesionConsulta !== apeopleSesionActual
        ) return;

        if (experiencia.review_id) {

          abrirConfirmacionPublicarAPeople(
            experiencia.review_id,
            modalidadAnonima
          );

        }

      } catch (error) {

        if (
          sesionConsulta !== apeopleSesionActual
        ) return;

        console.error(
          'Error guardando encuesta:',
          error
        );

        mensaje.textContent =
          error.message ||
          'No se pudo guardar tu experiencia.';

      } finally {

        guardando = false;

        botonGuardar.disabled = false;

        botonCerrar.disabled = false;

        botonGuardar.textContent =
          'Guardar experiencia';

      }

    }
  );
}

// ==================================================
// APEOPLE - ALMACENAMIENTO DE FOTOGRAFÍAS
// ==================================================

const APEOPLE_BUCKET = 'apeople_fotos';

const APEOPLE_MAX_PHOTOS = 5;

const APEOPLE_MAX_PHOTO_SIZE = 5 * 1024 * 1024;

const APEOPLE_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp'
];

// ==================================================
// APEOPLE - VALIDAR FOTOGRAFÍA
// ==================================================

function validarFotoAPeople(archivo) {

  if (!archivo) {

    throw new Error(
      'Selecciona una fotografía.'
    );

  }

  if (
    !APEOPLE_IMAGE_TYPES.includes(archivo.type)
  ) {

    throw new Error(
      'Solo se permiten fotografías JPG, PNG y WEBP.'
    );

  }

  if (
    archivo.size === 0 ||
    archivo.size > APEOPLE_MAX_PHOTO_SIZE
  ) {

    throw new Error(
      'La fotografía debe tener un tamaño máximo de 5 MB.'
    );

  }
}

// ==================================================
// APEOPLE - SUBIR FOTOGRAFÍA
// ==================================================

async function subirFotoAPeople(
  reviewId,
  archivo,
  posicion
) {

  validarFotoAPeople(archivo);

  if (!reviewId) {

    throw new Error(
      'Primero debes guardar tu experiencia.'
    );

  }

  if (
    !Number.isInteger(posicion) ||
    posicion < 1 ||
    posicion > APEOPLE_MAX_PHOTOS
  ) {

    throw new Error(
      'Posición de fotografía inválida.'
    );

  }

  const ruta = `${reviewId}/${posicion}`;

  const { error: uploadError } =
    await supabaseClient.storage

      .from(APEOPLE_BUCKET)

      .upload(ruta, archivo, {

        cacheControl: '60',

        upsert: false,

        contentType: archivo.type

      });

  if (uploadError) throw uploadError;

  try {

    const { data, error } =
      await supabaseClient.rpc(

        'cliente_registrar_foto_resena',

        {
          p_review_id: reviewId,

          p_storage_path: ruta,

          p_position: posicion
        }

      );

    if (error) throw error;

    if (!data) {

      throw new Error(
        'No se pudo registrar la fotografía.'
      );

    }

    return {
      id: data,

      review_id: reviewId,

      storage_path: ruta,

      position: posicion
    };

  } catch (error) {

    // COMPROBAR SI LA FOTOGRAFÍA FUE REGISTRADA
    // ANTES DE ELIMINAR EL ARCHIVO

    const {
      data: fotos,
      error: consultaError
    } = await supabaseClient.rpc(

      'apeople_obtener_fotos',

      {
        p_review_id: reviewId
      }

    );

    if (!consultaError) {

      const registrada = (fotos || []).find(

        foto => foto.storage_path === ruta

      );

      if (registrada) return registrada;

      const { error: limpiezaError } =
        await supabaseClient.storage

          .from(APEOPLE_BUCKET)

          .remove([ruta]);

      if (limpiezaError) {

        console.error(
          'Error limpiando fotografía:',
          limpiezaError
        );

      }
    }

    throw error;
  }
}

// ==================================================
// APEOPLE - OBTENER ENLACE SEGURO DE FOTOGRAFÍA
// ==================================================

async function obtenerUrlFotoAPeople(ruta) {

  if (!ruta) return null;

  const { data, error } =
    await supabaseClient.storage

      .from(APEOPLE_BUCKET)

      .createSignedUrl(ruta, ruta.includes('/publicacion/') ? 60 : 300);

  if (error) {

    console.error(
      'Error consultando fotografía APeople:',
      error
    );

    return null;
  }

  return data?.signedUrl || null;
}

// ==================================================
// APEOPLE - CONSULTAR FOTOGRAFÍAS
// ==================================================

async function obtenerFotosAPeople(reviewId) {

  const { data, error } =
    await supabaseClient.rpc(

      'apeople_obtener_fotos',

      {
        p_review_id: reviewId
      }

    );

  if (error) throw error;

  const fotos = data || [];

  return Promise.all(

    fotos.map(async foto => ({

      ...foto,

      url: await obtenerUrlFotoAPeople(
        foto.storage_path
      )

    }))

  );
}

// ==================================================
// APEOPLE - ELIMINAR FOTOGRAFÍA
// ==================================================

async function eliminarFotoAPeople(foto) {

  if (!foto?.id || !foto?.storage_path) {

    throw new Error(
      'No se encontró la fotografía seleccionada.'
    );

  }

  const { data: ruta, error } =
    await supabaseClient.rpc(

      'apeople_eliminar_foto',

      {
        p_photo_id: foto.id
      }

    );

  if (error) throw error;

  if (!ruta) {

    throw new Error(
      'No se pudo eliminar el registro de la fotografía.'
    );

  }

  const { error: storageError } =
    await supabaseClient.storage

      .from(APEOPLE_BUCKET)

      .remove([ruta]);

  if (storageError) {

    console.error(
      'Error eliminando archivo APeople:',
      storageError
    );

    throw new Error(
      'Se eliminó el registro, pero no se pudo eliminar el archivo almacenado.'
    );

  }

  return true;
}

// ==================================================
// APEOPLE - GALERÍA DE FOTOGRAFÍAS DEL BORRADOR
// ==================================================

async function abrirGaleriaAPeople(reviewId) {

  if (!reviewId) {
    notify('Primero debes guardar tu experiencia.');
    return;
  }

  if (document.getElementById('apeopleGalleryModal')) {
    return;
  }

  const sesionConsulta = apeopleSesionActual;

  const modal = document.createElement('dialog');

  modal.id = 'apeopleGalleryModal';

  modal.className = 'apeople-gallery-modal';

  modal.innerHTML = `

    <div class="apeople-gallery-content">

      <header class="apeople-gallery-header">

        <div>
          <p class="eyebrow">APEOPLE</p>
          <h2>Comparte tu experiencia</h2>
        </div>

        <button
          type="button"
          id="apeopleCloseGallery"
          class="apeople-close-btn"
          aria-label="Cerrar"
        >
          ×
        </button>

      </header>

      <p class="muted">
        Agrega hasta 5 fotografías de tu compra.
        Este paso es opcional.
      </p>

      <p id="apeopleGalleryCount">
        Consultando fotografías...
      </p>

      <div
        id="apeopleGalleryGrid"
        class="apeople-gallery-grid"
      ></div>

      <input
        type="file"
        id="apeoplePhotoInput"
        accept="image/jpeg,image/png,image/webp"
        hidden
      >

      <button
        type="button"
        id="apeopleAddPhoto"
        class="primary-btn"
        disabled
      >
        + Agregar fotografía
      </button>

      <p class="muted">
        JPG, PNG o WEBP. Máximo 5 MB por fotografía.
      </p>

      <p
        id="apeopleGalleryMessage"
        class="message"
        aria-live="polite"
      ></p>

      <button
        type="button"
        id="apeoplePublishExperience"
        class="primary-btn"
        disabled
      >
        Publicar en APeople
      </button>

      <button
        type="button"
        id="apeopleFinishGallery"
        class="secondary-btn"
      >
        Guardar como borrador
      </button>

      <p class="muted">
        Al publicar, tu experiencia será visible
        para la comunidad de APeople.
      </p>

    </div>

  `;

  document.body.appendChild(modal);

  const grid = modal.querySelector(
    '#apeopleGalleryGrid'
  );

  const contador = modal.querySelector(
    '#apeopleGalleryCount'
  );

  const input = modal.querySelector(
    '#apeoplePhotoInput'
  );

  const agregar = modal.querySelector(
    '#apeopleAddPhoto'
  );

  const mensaje = modal.querySelector(
    '#apeopleGalleryMessage'
  );

  const cerrar = modal.querySelector(
    '#apeopleCloseGallery'
  );

  const finalizar = modal.querySelector(
    '#apeopleFinishGallery'
  );

  const publicar = modal.querySelector(
    '#apeoplePublishExperience'
  );

  let fotos = [];

  let ocupado = false;

  let galeriaCargada = false;

  function galeriaActiva() {
    return (
      sesionConsulta === apeopleSesionActual &&
      modal.isConnected &&
      modal.open
    );
  }

  // ==================================================
  // ACTUALIZAR CONTROLES DE GALERÍA
  // ==================================================

  function actualizarControles() {

    agregar.disabled =
      ocupado ||
      !galeriaCargada ||
      fotos.length >= APEOPLE_MAX_PHOTOS;

    publicar.disabled =
      ocupado ||
      !galeriaCargada;

    cerrar.disabled = ocupado;

    finalizar.disabled = ocupado;

    grid.querySelectorAll('button')
      .forEach(boton => {

        boton.disabled =
          ocupado || !galeriaCargada;

      });
  }

  // ==================================================
  // CARGAR FOTOGRAFÍAS
  // ==================================================

  async function cargarGaleria() {

    if (!galeriaActiva()) return;

    galeriaCargada = false;

    actualizarControles();

    const resultado =
      await obtenerFotosAPeople(reviewId);

    if (!galeriaActiva()) return;

    fotos = resultado;

    grid.replaceChildren();

    contador.textContent =
      `${fotos.length} de ${APEOPLE_MAX_PHOTOS} fotografías`;

    for (
      let posicion = 1;
      posicion <= APEOPLE_MAX_PHOTOS;
      posicion++
    ) {

      const foto = fotos.find(

        item => Number(item.position) === posicion

      );

      const espacio =
        document.createElement('div');

      espacio.className =
        'apeople-photo-slot';

      if (foto) {

        if (foto.url) {

          const imagen =
            document.createElement('img');

          imagen.src = foto.url;

          imagen.alt =
            `Fotografía ${posicion}`;

          imagen.className =
            'apeople-gallery-image';

          imagen.loading = 'lazy';

          imagen.decoding = 'async';

          espacio.appendChild(imagen);

        } else {

          const aviso =
            document.createElement('p');

          aviso.textContent =
            'Vista previa no disponible';

          espacio.appendChild(aviso);

        }

        // ELIMINAR FOTOGRAFÍA

        const eliminar =
          document.createElement('button');

        eliminar.type = 'button';

        eliminar.className =
          'apeople-photo-remove';

        eliminar.textContent = 'Eliminar';

        eliminar.addEventListener(
          'click',
          async () => {

            if (
              ocupado ||
              !galeriaCargada ||
              !galeriaActiva()
            ) return;

            ocupado = true;

            actualizarControles();

            mensaje.textContent =
              'Eliminando fotografía...';

            try {

              await eliminarFotoAPeople(foto);

              if (!galeriaActiva()) return;

              await cargarGaleria();

              if (!galeriaActiva()) return;

              mensaje.textContent =
                'Fotografía eliminada.';

            } catch (error) {

              if (!galeriaActiva()) return;

              try {

                await cargarGaleria();

              } catch (consultaError) {

                console.error(consultaError);

              }

              if (!galeriaActiva()) return;

              mensaje.textContent =
                error.message ||
                'No se pudo eliminar la fotografía.';

            } finally {

              ocupado = false;

              actualizarControles();

            }

          }
        );

        espacio.appendChild(eliminar);

      } else {

        espacio.classList.add('empty');

        const simbolo =
          document.createElement('span');

        simbolo.textContent = '+';

        const texto =
          document.createElement('small');

        texto.textContent =
          `Foto ${posicion}`;

        espacio.append(simbolo, texto);

      }

      grid.appendChild(espacio);

    }

    galeriaCargada = true;

    actualizarControles();
  }

  // ==================================================
  // SELECCIONAR NUEVA FOTOGRAFÍA
  // ==================================================

  agregar.addEventListener('click', () => {

    if (
      !ocupado &&
      galeriaCargada &&
      galeriaActiva()
    ) {

      input.click();

    }

  });

  // ==================================================
  // SUBIR FOTOGRAFÍA SELECCIONADA
  // ==================================================

  input.addEventListener('change', async () => {

    const archivo = input.files?.[0];

    input.value = '';

    if (
      !archivo ||
      ocupado ||
      !galeriaCargada ||
      !galeriaActiva()
    ) return;

    let posicionDisponible = null;

    for (
      let posicion = 1;
      posicion <= APEOPLE_MAX_PHOTOS;
      posicion++
    ) {

      const existe = fotos.some(

        foto => Number(foto.position) === posicion

      );

      if (!existe) {

        posicionDisponible = posicion;

        break;

      }

    }

    if (posicionDisponible === null) {

      mensaje.textContent =
        'Ya alcanzaste el máximo de fotografías.';

      return;
    }

    ocupado = true;

    actualizarControles();

    mensaje.textContent =
      'Subiendo fotografía...';

    try {

      await subirFotoAPeople(
        reviewId,
        archivo,
        posicionDisponible
      );

      if (!galeriaActiva()) return;

      await cargarGaleria();

      if (!galeriaActiva()) return;

      mensaje.textContent =
        'Fotografía agregada correctamente.';

    } catch (error) {

      if (!galeriaActiva()) return;

      mensaje.textContent =
        error.message ||
        'No se pudo subir la fotografía.';

    } finally {

      ocupado = false;

      actualizarControles();

    }

  });

  // ==================================================
  // CERRAR GALERÍA
  // ==================================================

  cerrar.addEventListener('click', () => {

    if (!ocupado) modal.close();

  });

  // ==================================================
  // CONFIRMAR PUBLICACIÓN
  // ==================================================

  publicar.addEventListener('click', async () => {

    if (
      ocupado ||
      !galeriaCargada ||
      !galeriaActiva()
    ) return;

    const confirmado = confirm(

      '¿Deseas publicar tu experiencia en APeople? ' +

      'Una vez publicada, será visible para la comunidad.'

    );

    if (!confirmado) return;

    ocupado = true;

    actualizarControles();

    publicar.textContent =
      'Publicando...';

    mensaje.textContent =
      'Estamos publicando tu experiencia...';

    try {

      await publicarExperienciaAPeople(reviewId);

      if (!galeriaActiva()) return;

    } catch (error) {

      if (!galeriaActiva()) return;

      mensaje.textContent =
        error.message ||
        'No se pudo publicar la experiencia.';

      ocupado = false;

      publicar.textContent =
        'Publicar en APeople';

      actualizarControles();

      return;
    }

    modal.close();

    notify(
      '¡Tu experiencia ha sido publicada!'
    );

    apeopleProductoFiltro = null;

    apeoplePedidoFiltro = null;

    mostrarVistaAPeople('community');

    try {

      await cargarExperienciasAPeople();

    } catch (error) {

      console.error(
        'Error actualizando experiencias:',
        error
      );

    }

  });

  // ==================================================
  // GUARDAR COMO BORRADOR
  // ==================================================

  finalizar.addEventListener('click', () => {

    if (ocupado) return;

    modal.close();

    notify(
      'Tu experiencia sigue guardada como borrador.'
    );

  });

  modal.addEventListener('cancel', event => {

    if (ocupado) event.preventDefault();

  });

  modal.addEventListener('close', () => {

    modal.remove();

  });

  modal.showModal();

  try {

    await cargarGaleria();

  } catch (error) {

    if (!galeriaActiva()) return;

    mensaje.textContent =
      error.message ||
      'No se pudieron consultar las fotografías.';

  } finally {

    actualizarControles();

  }
}

// ==================================================
// APEOPLE - PUBLICAR EXPERIENCIA EN SUPABASE
// ==================================================

function abrirConfirmacionPublicarAPeople(reviewId, anonima) {
  const modal = document.createElement('dialog');
  modal.className = 'apeople-survey-modal';
  modal.setAttribute('aria-label','Publicar opinión en APeople');
  modal.innerHTML = `
    <h3>Tu opinión está guardada</h3>
    <p>La foto del catálogo seguirá como principal. Puedes publicar solo tu opinión o agregar tus propias fotos.</p>
    <p>${anonima===true ? 'Tu nombre no se mostrará.' : anonima===false ? 'Se mostrará el nombre registrado en tu cuenta.' : 'Se conservará la opción de nombre o anonimato de tu opinión.'}</p>
    <div class="ap-review-photos-opt-in" data-ap-review-photos hidden>
      <label>Fotos opcionales de tu producto
        <input type="file" multiple accept="image/jpeg,image/png,image/webp" aria-describedby="apReviewPhotoHelp">
      </label>
      <p id="apReviewPhotoHelp" class="muted">Hasta 4 fotos. No adjuntes comprobantes, guías, documentos ni fotos que identifiquen a otras personas.</p>
      <label data-ap-review-photo-consent hidden><input type="checkbox"> Quiero que las fotos seleccionadas aparezcan junto a mi opinión y las pueda ver la comunidad de APeople.</label>
    </div>
    <p class="message" aria-live="polite"></p>
    <div class="apeople-comment-choices">
      <button type="button" class="secondary-btn" data-ap-review-later>Guardar como borrador</button>
      <button type="button" class="primary-btn" data-ap-review-publish>Publicar opinión</button>
    </div>`;
  const sesion = apeopleSesionActual;
  const publicar = modal.querySelector('[data-ap-review-publish]');
  const later = modal.querySelector('[data-ap-review-later]');
  const mensaje = modal.querySelector('.message');
  const fotos=modal.querySelector('[data-ap-review-photos]');
  const archivos=fotos.querySelector('input[type=file]');
  const consentLabel=fotos.querySelector('[data-ap-review-photo-consent]');
  const consent=consentLabel.querySelector('input');
  fotos.hidden=!window.apReviewPhotos;
  archivos.addEventListener('change',()=>{
    consent.checked=false;
    consentLabel.hidden=!archivos.files.length;
    mensaje.textContent=archivos.files.length>4?'Selecciona hasta cuatro fotografías.':'';
  });
  let pendiente = false;
  document.body.append(modal);
  modal.addEventListener('close',()=>modal.remove(),{once:true});
  modal.addEventListener('cancel',event=>{if(pendiente) event.preventDefault();});
  later.addEventListener('click',()=>modal.close());
  publicar.addEventListener('click',async()=>{
    if (pendiente || !modal.isConnected || sesion !== apeopleSesionActual) return;
    const seleccion=Array.from(archivos.files||[]);
    if (seleccion.length>4 || (seleccion.length && !consent.checked)) {
      mensaje.textContent=seleccion.length>4?'Selecciona hasta cuatro fotografías.':'Confirma que quieres compartir las fotos o quítalas para publicar solo la opinión.';
      return;
    }
    pendiente = publicar.disabled = later.disabled = archivos.disabled = consent.disabled = true;
    try {
      if (seleccion.length) {
        await window.apReviewPhotos.publish(supabaseClient,reviewId,seleccion,
          () => sesion === apeopleSesionActual && modal.isConnected);
      } else await publicarExperienciaAPeople(reviewId);
      if (sesion !== apeopleSesionActual || !modal.isConnected) return;
      modal.close();
      notify('Opinión publicada en APeople.');
      await cargarExperienciasAPeople();
    } catch {
      if (modal.isConnected) mensaje.textContent='No se pudo publicar. Tu borrador sigue guardado.';
    } finally {pendiente=publicar.disabled=later.disabled=archivos.disabled=consent.disabled=false;}
  });
  modal.showModal();
}

async function publicarExperienciaAPeople(reviewId) {

  if (!reviewId) {

    throw new Error(
      'No se encontró la experiencia.'
    );

  }

  const { data, error } =
    await supabaseClient.rpc(

      'cliente_publicar_resena',

      {
        p_review_id: reviewId
      }

    );

  if (error) throw error;

  if (data !== true) {

    throw new Error(
      'No se pudo publicar la experiencia.'
    );

  }

  return true;
}

// ==================================================
// APEOPLE - MIS PUBLICACIONES
// ==================================================

async function cargarMisPublicacionesAPeople() {

  const contenedor = document.getElementById(
    'apeoplePublicationsList'
  );

  const mensaje = document.getElementById(
    'apeoplePublicationsMessage'
  );

  if (!contenedor || !mensaje) return;

  const sesionConsulta = apeopleSesionActual;

  contenedor.replaceChildren();

  apeopleMisPublicaciones = [];

  mensaje.textContent =
    'Consultando tus publicaciones...';

  try {

    const { data, error } =
      await supabaseClient.rpc(
        'apeople_mis_publicaciones'
      );

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    if (error) throw error;

    apeopleMisPublicaciones = data || [];

    mensaje.textContent = '';

    renderizarMisPublicacionesAPeople();

  } catch (error) {

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    console.error(
      'Error consultando publicaciones:',
      error
    );

    mensaje.textContent =
      'No se pudieron consultar tus publicaciones. ' +
      (error.message || '');

  }
}

// ==================================================
// APEOPLE - FILTRAR MIS PUBLICACIONES
// ==================================================

function renderizarMisPublicacionesAPeople() {

  const contenedor = document.getElementById(
    'apeoplePublicationsList'
  );

  if (!contenedor) return;

  contenedor.replaceChildren();

  const publicaciones =
    apeopleMisPublicaciones.filter(

      publicacion =>

        !apeopleFiltroEstado ||

        publicacion.publication_status ===
        apeopleFiltroEstado

    );

  if (!publicaciones.length) {

    const mensaje =
      document.createElement('p');

    mensaje.className = 'muted';

    mensaje.textContent =
      'No tienes publicaciones en este apartado.';

    contenedor.appendChild(mensaje);

    return;
  }

  publicaciones.forEach(publicacion => {

    contenedor.appendChild(

      crearTarjetaMiPublicacionAPeople(
        publicacion
      )

    );

  });
}

// ==================================================
// APEOPLE - EVENTOS DE FILTROS
// ==================================================

document.querySelectorAll(
  '[data-apeople-status]'
).forEach(boton => {

  boton.addEventListener('click', () => {

    apeopleFiltroEstado =
      boton.dataset.apeopleStatus || '';

    document.querySelectorAll(
      '[data-apeople-status]'
    ).forEach(item => {

      const activo = item === boton;

      item.classList.toggle(
        'active',
        activo
      );

      item.setAttribute(
        'aria-pressed',
        String(activo)
      );

    });

    renderizarMisPublicacionesAPeople();

  });

});

// ==================================================
// APEOPLE - TARJETAS DE MIS PUBLICACIONES
// ==================================================

function crearTarjetaMiPublicacionAPeople(publicacion) {

  const tarjeta =
    document.createElement('article');

  tarjeta.className = 'apeople-own-post';

  const estados = {

    draft: 'Borrador',

    published: 'Publicada',

    hidden: 'Oculta',

    rejected: 'Rechazada'

  };

  const estado =
    estados[publicacion.publication_status] ||
    'Sin estado';

  const calificacion = Math.max(

    0,

    Math.min(
      5,
      Math.trunc(
        Number(publicacion.rating) || 0
      )
    )

  );

  const estrellas =

    '★'.repeat(calificacion) +

    '☆'.repeat(5 - calificacion);

  tarjeta.innerHTML = `

    <div class="apeople-own-header">

      <div class="apeople-own-product-image"></div>

      <div class="apeople-own-product-info">

        <h3>

          ${escapeHTML(
            publicacion.product_name ||
            'Producto'
          )}

        </h3>

        <span class="apeople-own-status">

          ${escapeHTML(estado)}

        </span>

        <p class="apeople-stars">

          ${estrellas}

        </p>

        <small class="muted">

          ${escapeHTML(
            formatoFecha(
              publicacion.published_at ||
              publicacion.created_at
            )
          )}

        </small>

      </div>

    </div>

    <div class="apeople-own-description">

      <p>

        ${escapeHTML(
          publicacion.review_text ||
          'Sin comentario adicional.'
        )}

      </p>

    </div>

    <div class="apeople-own-statistics">

      <span>

        ♡ ${Number(publicacion.total_likes) || 0}

        Me gusta

      </span>

      <span>

        ${Number(publicacion.total_comments) || 0}

        Comentarios

      </span>

      <span>

        ${Number(publicacion.total_photos) || 0}

        Fotografías

      </span>

    </div>

    <div class="apeople-own-actions"></div>

  `;

  // ==================================================
  // FOTOGRAFÍA DEL PRODUCTO
  // ==================================================

  const contenedorImagen = tarjeta.querySelector(
    '.apeople-own-product-image'
  );

  if (
    contenedorImagen &&
    publicacion.product_image_url
  ) {

    const imagen =
      document.createElement('img');

    imagen.src =
      publicacion.product_image_url;

    imagen.alt =
      publicacion.product_name || 'Producto';

    imagen.loading = 'lazy';

    imagen.decoding = 'async';

    imagen.className = 'apeople-own-image';

    imagen.addEventListener('error', () => {

      imagen.hidden = true;

    });

    contenedorImagen.appendChild(imagen);

  }

  const acciones = tarjeta.querySelector(
    '.apeople-own-actions'
  );

  // ==================================================
  // ACCIONES DE PUBLICACIONES EN BORRADOR
  // ==================================================

  if (publicacion.publication_status === 'draft') {

    const editar =
      document.createElement('button');

    editar.type = 'button';

    editar.className = 'secondary-btn';

    editar.textContent =
      'Editar experiencia';

    editar.addEventListener('click', () => {

      abrirEncuestaAPeople({

        sale_id:
          publicacion.sale_id,

        sale_item_id:
          publicacion.sale_item_id,

        product_id:
          publicacion.product_id,

        product_name:
          publicacion.product_name,

        image_url:
          publicacion.product_image_url,

        review_id:
          publicacion.id,

        review_status:
          'draft'

      });

    });

    const continuar =
      document.createElement('button');

    continuar.type = 'button';

    continuar.className = 'primary-btn';

    continuar.textContent =
      'Fotografías y publicación';

    continuar.addEventListener('click', () => {

      abrirConfirmacionPublicarAPeople(publicacion.id, publicacion.is_anonymous);

    });

    acciones.append(
      editar,
      continuar
    );

  // ==================================================
  // EXPERIENCIAS PUBLICADAS
  // ==================================================

  } else if (
    publicacion.publication_status === 'published'
  ) {

    const aviso =
      document.createElement('p');

    aviso.className = 'muted';

    aviso.textContent =
      'Tu experiencia está visible en la comunidad.';

    acciones.appendChild(aviso);

  // ==================================================
  // EXPERIENCIAS OCULTAS O RECHAZADAS
  // ==================================================

  } else {

    const aviso =
      document.createElement('p');

    aviso.className = 'muted';

    aviso.textContent =
      'Esta experiencia no está visible en la comunidad.';

    acciones.appendChild(aviso);

  }

  return tarjeta;
}

// ==================================================
// APEOPLE - FOTOGRAFÍAS DE PUBLICACIONES
// ==================================================

async function cargarFotosPublicacionAPeople(
  reviewId,
  contenedor
) {

  if (!reviewId || !contenedor) return;

  const sesionConsulta = apeopleSesionActual;

  contenedor.replaceChildren();

  try {

    const fotos =
      await obtenerFotosAPeople(reviewId);

    if (
      !contenedor.isConnected ||
      sesionConsulta !== apeopleSesionActual
    ) return;

    const fotosDisponibles = fotos.filter(
      foto => foto.url
    );

    if (!fotosDisponibles.length) {

      contenedor.hidden = true;

      return;
    }

    contenedor.hidden = false;

    contenedor.classList.toggle(

      'apeople-single-photo',

      fotosDisponibles.length === 1

    );

    fotosDisponibles.forEach((foto, indice) => {

      const boton =
        document.createElement('button');

      boton.type = 'button';

      boton.className = 'apeople-feed-photo';

      boton.setAttribute(

        'aria-label',

        `Abrir fotografía ${indice + 1}`

      );

      const imagen =
        document.createElement('img');

      imagen.src = foto.url;

      imagen.alt =
        `Fotografía de la experiencia ${indice + 1}`;

      imagen.loading = 'lazy';

      imagen.decoding = 'async';

      boton.appendChild(imagen);

      boton.addEventListener('click', () => {

        abrirVisorFotosAPeople(

          fotosDisponibles,

          indice

        );

      });

      contenedor.appendChild(boton);

    });

  } catch (error) {

    console.error(

      'Error cargando fotografías APeople:',

      error

    );

    contenedor.hidden = true;

  }
}

// ==================================================
// APEOPLE - VISOR DE FOTOGRAFÍAS
// ==================================================

// The preview owns these gestures; the catalog and document never receive zoom handlers.
function configurarGestosFotoProducto(area, imagen, cambiarFoto) {
  let escala = 1;
  let x = 0;
  let y = 0;
  let gesto = null;
  let usoDosDedos = false;
  const limitar = (valor, limite) => Math.max(-limite, Math.min(limite, valor));

  function transformar(nuevaEscala, nuevoX, nuevoY) {
    escala = Math.max(1, Math.min(3, nuevaEscala));
    const maxX = Math.max(0, (imagen.offsetWidth * escala - area.clientWidth) / 2);
    const maxY = Math.max(0, (imagen.offsetHeight * escala - area.clientHeight) / 2);
    x = escala === 1 ? 0 : limitar(nuevoX, maxX);
    y = escala === 1 ? 0 : limitar(nuevoY, maxY);
    imagen.style.transform = `translate(${x}px, ${y}px) scale(${escala})`;
  }

  function medirToques(a, b) {
    const marco = area.getBoundingClientRect();
    return {
      distancia: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      centroX: (a.clientX + b.clientX) / 2 - marco.left - marco.width / 2,
      centroY: (a.clientY + b.clientY) / 2 - marco.top - marco.height / 2
    };
  }

  function empezar(toques) {
    if (toques.length >= 2) {
      usoDosDedos = true;
      const {distancia, centroX, centroY} = medirToques(toques[0], toques[1]);
      gesto = {tipo:'pinza', distancia:Math.max(1, distancia), escala,
        anclaX:(centroX - x) / escala, anclaY:(centroY - y) / escala};
    } else if (toques.length === 1) {
      gesto = {tipo:'dedo', toqueX:toques[0].clientX, toqueY:toques[0].clientY,
        x, y, deslizar:!usoDosDedos && escala === 1};
    } else {
      gesto = null;
    }
  }

  function evitarZoomPagina(event) {
    if (event.cancelable) event.preventDefault();
  }

  area.addEventListener('touchstart', event => {
    if (!imagen.complete || !imagen.naturalWidth) return;
    const toques = event.targetTouches;
    if (toques.length > 1) evitarZoomPagina(event);
    if (toques.length === 1) usoDosDedos = false;
    empezar(toques);
  }, {passive:false});

  area.addEventListener('touchmove', event => {
    const toques = event.targetTouches;
    if (!toques.length || !imagen.complete || !imagen.naturalWidth) return;
    evitarZoomPagina(event);
    if (toques.length >= 2) {
      if (gesto?.tipo !== 'pinza') empezar(toques);
      const {distancia, centroX, centroY} = medirToques(toques[0], toques[1]);
      const nueva = Math.max(1, Math.min(3, gesto.escala * distancia / gesto.distancia));
      transformar(nueva, centroX - gesto.anclaX * nueva, centroY - gesto.anclaY * nueva);
    } else {
      if (gesto?.tipo !== 'dedo') empezar(toques);
      if (escala > 1) {
        transformar(escala, gesto.x + toques[0].clientX - gesto.toqueX,
          gesto.y + toques[0].clientY - gesto.toqueY);
      }
    }
  }, {passive:false});

  area.addEventListener('touchend', event => {
    const toques = event.targetTouches;
    const final = event.changedTouches[0];
    if (!toques.length && gesto?.deslizar && final) {
      const dx = final.clientX - gesto.toqueX;
      const dy = final.clientY - gesto.toqueY;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        evitarZoomPagina(event);
        cambiarFoto(dx < 0 ? 1 : -1);
      }
    }
    empezar(toques);
    if (!toques.length) usoDosDedos = false;
  }, {passive:false});

  area.addEventListener('touchcancel', () => {
    gesto = null;
    usoDosDedos = false;
  });
  // Safari can also emit its native pinch events on this element.
  for (const tipo of ['gesturestart', 'gesturechange', 'gestureend']) {
    area.addEventListener(tipo, evitarZoomPagina, {passive:false});
  }

  return () => {
    gesto = null;
    usoDosDedos = false;
    transformar(1, 0, 0);
  };
}

function abrirVisorFotosAPeople(
  fotos,
  indiceInicial = 0,
  opciones = undefined
) {

  if (
    !Array.isArray(fotos) ||
    !fotos.length
  ) return;

  if (
    document.getElementById('apeoplePhotoViewer')
  ) return;

  const sesionConsulta = apeopleSesionActual;

  let indice = Math.max(

    0,

    Math.min(
      fotos.length - 1,
      indiceInicial
    )

  );

  let zoom = 1;
  const esProducto = opciones?.product === true;

  const modal = document.createElement('dialog');

  modal.id = 'apeoplePhotoViewer';

  modal.className = 'apeople-photo-viewer';
  if (esProducto) modal.classList.add('apeople-photo-viewer-product');

  modal.innerHTML = `

    <div class="apeople-viewer-header">

      <strong>APeople</strong>

      <span id="apeopleViewerCount"></span>

      <button
        type="button"
        id="apeopleViewerClose"
        aria-label="Cerrar visor"
      >
        ×
      </button>

    </div>

    <div class="apeople-viewer-image-area">

      <img
        id="apeopleViewerImage"
        alt="Fotografía de la experiencia"
      >

    </div>

    <div class="apeople-viewer-controls"${esProducto && fotos.length === 1 ? " hidden" : ""}>

      <button
        type="button"
        id="apeopleViewerPrevious"
        aria-label="Fotografía anterior"
      >
        ‹
      </button>

      ${esProducto ? '' : `
      <button
        type="button"
        id="apeopleViewerZoomOut"
        aria-label="Reducir imagen"
      >
        −
      </button>

      <span id="apeopleViewerZoomLevel">
        100%
      </span>

      <button
        type="button"
        id="apeopleViewerZoomIn"
        aria-label="Ampliar imagen"
      >
        +
      </button>
      `}

      <button
        type="button"
        id="apeopleViewerNext"
        aria-label="Fotografía siguiente"
      >
        ›
      </button>

    </div>

    <p
      id="apeopleViewerMessage"
      class="message"
      aria-live="polite"
    ></p>

  `;

  if (esProducto) {
    // iOS can retarget or suppress events from the native dialog backdrop.
    // The whole viewport is now an interactive element around a separate panel.
    const panel = document.createElement('div');
    panel.className = 'ap-viewer-panel';
    panel.append(...modal.childNodes);
    modal.append(panel);
    modal.classList.add('ap-viewer-full-overlay');
  }
  document.body.appendChild(modal);

  const imagen = modal.querySelector(
    '#apeopleViewerImage'
  );

  if(esProducto){
    modal.querySelector('.apeople-viewer-header strong').textContent=opciones.title||'Fotos del producto';
    imagen.alt='Fotografía de '+(opciones.title||'tu producto');
    imagen.draggable = false;
    if(fotos.length===1){
      modal.querySelector('#apeopleViewerPrevious').hidden=true;
      modal.querySelector('#apeopleViewerNext').hidden=true;
    }
  }

  const contador = modal.querySelector(
    '#apeopleViewerCount'
  );

  const nivelZoom = modal.querySelector(
    '#apeopleViewerZoomLevel'
  );

  const anterior = modal.querySelector(
    '#apeopleViewerPrevious'
  );

  const siguiente = modal.querySelector(
    '#apeopleViewerNext'
  );

  const ampliar = modal.querySelector(
    '#apeopleViewerZoomIn'
  );

  const reducir = modal.querySelector(
    '#apeopleViewerZoomOut'
  );

  const cerrar = modal.querySelector(
    '#apeopleViewerClose'
  );

  const mensaje = modal.querySelector(
    '#apeopleViewerMessage'
  );

  let solicitudImagen = 0;
  let dimensionesFoto = null;
  const reiniciarZoomProducto = esProducto
    ? configurarGestosFotoProducto(modal.querySelector('.apeople-viewer-image-area'), imagen, paso => {
        (paso > 0 ? siguiente : anterior).click();
      })
    : null;

  // ==================================================
  // CONTROL DE ZOOM
  // ==================================================

  function actualizarZoom() {

    imagen.style.transform =
      `scale(${zoom})`;

    nivelZoom.textContent =
      `${Math.round(zoom * 100)}%`;

    ampliar.disabled = zoom >= 3;

    reducir.disabled = zoom <= 1;

  }

  // ==================================================
  // MOSTRAR FOTOGRAFÍA SELECCIONADA
  // ==================================================

  async function mostrarFoto() {

    const solicitud = ++solicitudImagen;

    zoom = 1;

    if (reiniciarZoomProducto) reiniciarZoomProducto();
    else actualizarZoom();

    dimensionesFoto = null;
    imagen.removeAttribute('src');

    contador.textContent =
      `${indice + 1} / ${fotos.length}`;

    anterior.disabled =
      indice === 0;

    siguiente.disabled =
      indice === fotos.length - 1;

    mensaje.textContent =
      'Cargando fotografía...';

    try {

      const foto = fotos[indice];
      const url = urlFotoPedidoAdmin(foto.url) ||
        (foto.storage_path ? await obtenerUrlFotoAPeople(foto.storage_path) : null);

      if (

        solicitud !== solicitudImagen ||

        sesionConsulta !== apeopleSesionActual ||

        !modal.isConnected ||

        !modal.open

      ) return;

      if (!url) {

        throw new Error(
          'No se pudo abrir la fotografía.'
        );

      }

      const thumb = esProducto
        ? (urlFotoPedidoAdmin(foto.preview) || window.apProductGallery?.preview(url))
        : null;
      if (thumb && thumb !== url) {
        imagen.src = thumb;
        mensaje.textContent = '';
        const original = new Image();
        original.fetchPriority = 'high';
        original.onload = async () => {
          if (original.decode) { try { await original.decode(); } catch {} }
          if (solicitud !== solicitudImagen || !modal.open || !modal.isConnected ||
              sesionConsulta !== apeopleSesionActual) return;
          imagen.src = url;
          mensaje.textContent = '';
        };
        original.onerror = () => {
          if (solicitud !== solicitudImagen || !modal.open || !modal.isConnected) return;
          mensaje.textContent = imagen.naturalWidth ? 'Vista previa disponible. No cargó el original.' : 'No se pudo cargar la imagen.';
        };
        original.src = url;
      } else {
        imagen.src = url;
        mensaje.textContent = '';
      }

    } catch (error) {

      if (

        solicitud !== solicitudImagen ||

        sesionConsulta !== apeopleSesionActual ||

        !modal.isConnected ||

        !modal.open

      ) return;

      mensaje.textContent =
        'Fotografía no disponible.';

    }
  }

  imagen.addEventListener('load', () => {
    if (imagen.naturalWidth && imagen.naturalHeight) {
      dimensionesFoto = {width:imagen.naturalWidth,height:imagen.naturalHeight};
    }
  });

  imagen.addEventListener('error', () => {

    mensaje.textContent =
      'No se pudo cargar la imagen.';

  });

  // ==================================================
  // FOTOGRAFÍA ANTERIOR
  // ==================================================

  anterior.addEventListener('click', () => {

    if (indice > 0) {

      indice--;

      mostrarFoto();

    }

  });

  // ==================================================
  // FOTOGRAFÍA SIGUIENTE
  // ==================================================

  siguiente.addEventListener('click', () => {

    if (indice < fotos.length - 1) {

      indice++;

      mostrarFoto();

    }

  });

  // ==================================================
  // AMPLIAR FOTOGRAFÍA
  // ==================================================

  ampliar?.addEventListener('click', () => {

    zoom = Math.min(
      3,
      zoom + 0.5
    );

    actualizarZoom();

  });

  // ==================================================
  // REDUCIR FOTOGRAFÍA
  // ==================================================

  reducir?.addEventListener('click', () => {

    zoom = Math.max(
      1,
      zoom - 0.5
    );

    actualizarZoom();

  });

  // ==================================================
  // CERRAR VISOR
  // ==================================================

  cerrar.addEventListener('click', () => {

    modal.close();

  });

  if (esProducto) {
    const area = modal.querySelector('.apeople-viewer-image-area');
    const dentro = (rect, x, y) => x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
    function fueraDeLaFoto(target, x, y) {
      if (target?.closest?.('button,a,input,select,textarea,[role="button"]')) return false;
      if (!dentro(area.getBoundingClientRect(), x, y)) return true;
      const anchoNatural = imagen.naturalWidth || dimensionesFoto?.width;
      const altoNatural = imagen.naturalHeight || dimensionesFoto?.height;
      if (!anchoNatural || !altoNatural) return false;
      const rect = imagen.getBoundingClientRect();
      const escala = Math.min(rect.width / anchoNatural, rect.height / altoNatural);
      const ancho = anchoNatural * escala, alto = altoNatural * escala;
      const left = rect.left + (rect.width - ancho) / 2;
      const top = rect.top + (rect.height - alto) / 2;
      return !dentro({left,top,right:left+ancho,bottom:top+alto}, x, y);
    }
    let pointer = null;
    let touch = null;
    let cerrarAlClick = false;
    modal.addEventListener('pointerdown', e => {
      cerrarAlClick = false;
      pointer = e.pointerType !== 'touch' && e.isPrimary !== false && e.button === 0 &&
        fueraDeLaFoto(e.target,e.clientX,e.clientY)
          ? {id:e.pointerId,x:e.clientX,y:e.clientY} : null;
    });
    modal.addEventListener('pointermove', e => {
      if (pointer?.id===e.pointerId && Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>10) pointer=null;
    });
    modal.addEventListener('pointerup', e => {
      cerrarAlClick = pointer?.id===e.pointerId &&
        Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)<=10 && fueraDeLaFoto(e.target,e.clientX,e.clientY);
      pointer = null;
    });
    modal.addEventListener('pointercancel', () => { pointer = null; cerrarAlClick = false; });
    modal.addEventListener('click', e => {
      if (cerrarAlClick && fueraDeLaFoto(e.target,e.clientX,e.clientY)) modal.close();
      cerrarAlClick = false;
    });
    // A quiet touch outside the painted photo closes even when iOS suppresses the click.
    // Pinches, swipes and drags never dismiss the viewer.
    modal.addEventListener('touchstart', e => {
      const t=e.touches[0];
      touch=e.touches.length===1 && t && fueraDeLaFoto(e.target,t.clientX,t.clientY)
        ? {id:t.identifier,x:t.clientX,y:t.clientY} : null;
    },{passive:true});
    modal.addEventListener('touchmove', e => {
      const t=e.touches[0];
      if(!touch||e.touches.length!==1||!t||t.identifier!==touch.id||Math.hypot(t.clientX-touch.x,t.clientY-touch.y)>10) touch=null;
    },{passive:true});
    modal.addEventListener('touchend', e => {
      const t=e.changedTouches[0];
      const close=touch&&e.touches.length===0&&t&&t.identifier===touch.id&&
        Math.hypot(t.clientX-touch.x,t.clientY-touch.y)<=10&&fueraDeLaFoto(e.target,t.clientX,t.clientY);
      touch=null;
      if(!close) return;
      if(e.cancelable)e.preventDefault();
      modal.close();
    },{passive:false});
    modal.addEventListener('touchcancel',()=>{touch=null;});

  }

  // ==================================================
  // NAVEGACIÓN MEDIANTE TECLADO
  // ==================================================

  modal.addEventListener('keydown', event => {

    if (event.key === 'ArrowLeft') {

      event.preventDefault();

      anterior.click();

    }

    if (event.key === 'ArrowRight') {

      event.preventDefault();

      siguiente.click();

    }

  });

  // ==================================================
  // LIMPIAR VISOR AL CERRAR
  // ==================================================

  modal.addEventListener('close', () => {

    solicitudImagen++;

    imagen.removeAttribute('src');

    modal.remove();

  });

  modal.showModal();

  mostrarFoto();
}

// ==================================================
// APEOPLE - ADMINISTRACIÓN DE PUBLICACIONES
// ==================================================

let adminAPeopleResenas = [];

let adminAPeopleComentarios = [];

// ==================================================
// APEOPLE - CONSULTAR RESEÑAS ADMINISTRADOR
// ==================================================

let apeopleCargaFotosAdmin = 0;

async function consultarFotosCatalogoAdminAPeople(resenas) {
  const ids = [...new Set(resenas.map(resena => resena.product_id).filter(Boolean))];
  const imagenes = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    try {
      const {data,error} = await supabaseClient.rpc('admin_pedido_fotos', {p_product_ids:ids.slice(i,i+100)});
      if (error) break;
      for (const foto of data || []) imagenes.set(foto.product_id,foto.image_url);
    } catch { break; }
  }
  return imagenes;
}

async function cargarResenasAPeopleAdmin() {

  const contenedor = document.getElementById(
    'adminAPeopleReviewsList'
  );

  const mensaje = document.getElementById(
    'adminAPeopleReviewsMessage'
  );

  if (!contenedor || !mensaje) return;

  const sesionConsulta = apeopleSesionActual;
  const carga = ++apeopleCargaFotosAdmin;

  contenedor.replaceChildren();

  adminAPeopleResenas = [];

  mensaje.textContent =
    'Consultando publicaciones de APeople...';

  try {

    const { data, error } =
      await supabaseClient.rpc(

        'admin_obtener_resenas'

      );

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    if (error) throw error;

    const resenas = data || [];
    const imagenes = await consultarFotosCatalogoAdminAPeople(resenas);
    if (sesionConsulta !== apeopleSesionActual || carga !== apeopleCargaFotosAdmin) return;
    adminAPeopleResenas = resenas.map(resena => ({
      ...resena,
      product_image_url: imagenes.get(resena.product_id)
    }));

    actualizarMetricasAPeopleAdmin();

    mensaje.textContent = '';

    renderizarResenasAPeopleAdmin();

  } catch (error) {

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    console.error(
      'Error consultando reseñas:',
      error
    );

    mensaje.textContent =
      'No se pudieron consultar las publicaciones. ' +
      (error.message || '');

  }
}

// ==================================================
// APEOPLE - MÉTRICAS ADMINISTRATIVAS
// ==================================================

function actualizarMetricasAPeopleAdmin() {

  const publicadas = adminAPeopleResenas.filter(

    item => item.publication_status === 'published'

  ).length;

  const ocultas = adminAPeopleResenas.filter(

    item => item.publication_status === 'hidden'

  ).length;

  const rechazadas = adminAPeopleResenas.filter(

    item => item.publication_status === 'rejected'

  ).length;

  const comentarios = adminAPeopleResenas.reduce(

    (total, item) =>

      total + (Number(item.total_comments) || 0),

    0

  );

  const metricas = {

    adminAPeoplePublishedCount:
      publicadas,

    adminAPeopleHiddenCount:
      ocultas,

    adminAPeopleRejectedCount:
      rechazadas,

    adminAPeopleCommentsCount:
      comentarios

  };

  Object.entries(metricas).forEach(
    ([id, valor]) => {

      const elemento =
        document.getElementById(id);

      if (elemento) {

        elemento.textContent = String(valor);

      }

    }
  );
}

// ==================================================
// APEOPLE - MOSTRAR RESEÑAS ADMINISTRADOR
// ==================================================

function renderizarResenasAPeopleAdmin() {

  const contenedor = document.getElementById(
    'adminAPeopleReviewsList'
  );

  const filtro = document.getElementById(
    'adminAPeopleReviewsFilter'
  );

  if (!contenedor) return;

  contenedor.replaceChildren();

  const estado = filtro?.value || '';

  const resenas = adminAPeopleResenas.filter(

    item =>

      !estado ||

      item.publication_status === estado

  );

  if (!resenas.length) {

    const aviso =
      document.createElement('p');

    aviso.className = 'muted';

    aviso.textContent =
      'No hay publicaciones en este apartado.';

    contenedor.appendChild(aviso);

    return;
  }

  resenas.forEach(resena => {

    contenedor.appendChild(

      crearTarjetaResenaAPeopleAdmin(resena)

    );

  });
}

// ==================================================
// APEOPLE - TARJETA ADMINISTRATIVA
// ==================================================

function crearTarjetaResenaAPeopleAdmin(resena) {

  const tarjeta =
    document.createElement('article');

  tarjeta.className =
    'apeople-admin-post';

  const estados = {

    published: 'Publicada',

    hidden: 'Oculta',

    rejected: 'Rechazada'

  };

  const estrellas = Math.max(

    0,

    Math.min(
      5,
      Math.trunc(
        Number(resena.rating) || 0
      )
    )

  );

  tarjeta.innerHTML = `

    <div class="apeople-admin-post-header">

      <div>

        <h3>

          ${escapeHTML(
            resena.product_name || 'Producto'
          )}

        </h3>

        <span class="apeople-own-status">

          ${escapeHTML(
            estados[resena.publication_status] ||
            'Sin estado'
          )}

        </span>

      </div>

      <div class="apeople-stars">

        ${'★'.repeat(estrellas)}
        ${'☆'.repeat(5 - estrellas)}

      </div>

    </div>

    <div class="apeople-admin-customer">

      <small class="muted">

        INFORMACIÓN DEL CLIENTE

      </small>

      <strong>

        ${escapeHTML(
          resena.customer_name || 'Cliente'
        )}

      </strong>

      <p>

        Publicación anónima:

        ${resena.is_anonymous ? 'Sí' : 'No'}

      </p>

      <small class="muted">

        ${escapeHTML(
          formatoFecha(
            resena.published_at ||
            resena.created_at
          )
        )}

      </small>

    </div>

    <div class="apeople-experience-details">

      <p>

        Entrega:

        <strong>

          ${escapeHTML(
            resena.delivery_speed || ''
          )}

        </strong>

      </p>

      <p>

        Estado del producto:

        <strong>

          ${escapeHTML(
            resena.product_condition || ''
          )}

        </strong>

      </p>

      <p>

        Cumplió las expectativas:

        <strong>

          ${resena.met_expectations ? 'Sí' : 'No'}

        </strong>

      </p>

    </div>

    <div class="apeople-review-text">

      ${escapeHTML(
        resena.review_text ||
        'Sin comentario adicional.'
      )}

    </div>

    <div class="apeople-post-photos" hidden></div>

    <div class="apeople-own-statistics">

      <span>

        ${Number(resena.total_likes) || 0}

        Me gusta

      </span>

      <span>

        ${Number(resena.total_comments) || 0}

        Comentarios

      </span>

      <span>

        ${Number(resena.total_photos) || 0}

        Fotografías

      </span>

    </div>

    <div class="apeople-admin-actions"></div>

  `;

  // ==================================================
  // FOTOGRAFÍAS DE LA PUBLICACIÓN
  // ==================================================

  const cuerpoAdmin = tarjeta.querySelector('.apeople-review-text');
  if (cuerpoAdmin) cuerpoAdmin.textContent = String(resena.review_text || '').trim() || 'Sin comentario adicional.';

  const encabezadoFoto = tarjeta.querySelector('.apeople-admin-post-header');
  encabezadoFoto?.after(crearFotoCatalogoAPeople(resena,true));

  const contenedorFotos = tarjeta.querySelector('.apeople-post-photos');
  if (contenedorFotos && Number(resena.total_photos) > 0) {
    const archivadas = document.createElement('details');
    archivadas.className = 'apeople-legacy-gallery';
    const titulo = document.createElement('summary');
    titulo.textContent = 'Fotos anteriores · solo moderación';
    contenedorFotos.before(archivadas);
    archivadas.append(titulo, contenedorFotos);
    archivadas.addEventListener('toggle', () => {
      if (!archivadas.open || archivadas.dataset.loaded) return;
      archivadas.dataset.loaded = 'true';
      void cargarFotosPublicacionAPeople(resena.id, contenedorFotos);
    });
  }

  // ==================================================
  // BOTONES DE MODERACIÓN
  // ==================================================

  const acciones = tarjeta.querySelector(
    '.apeople-admin-actions'
  );

  const opciones = [

    {
      estado: 'published',

      texto: 'Restaurar publicación',

      clase: 'primary-btn'
    },

    {
      estado: 'hidden',

      texto: 'Ocultar publicación',

      clase: 'secondary-btn'
    },

    {
      estado: 'rejected',

      texto: 'Rechazar publicación',

      clase: 'secondary-btn'
    }

  ];

  opciones.forEach(opcion => {

    if (
      opcion.estado === resena.publication_status
    ) return;

    const boton =
      document.createElement('button');

    boton.type = 'button';

    boton.className = opcion.clase;

    boton.textContent = opcion.texto;

    boton.addEventListener('click', () => {

      moderarResenaAPeopleAdmin(

        resena.id,

        opcion.estado,

        tarjeta

      );

    });

    acciones.appendChild(boton);

  });

  return tarjeta;
}

// ==================================================
// APEOPLE - MODERAR PUBLICACIONES
// ==================================================

async function moderarResenaAPeopleAdmin(
  reviewId,
  estado,
  tarjeta
) {

  const acciones = {

    published: 'restaurar',

    hidden: 'ocultar',

    rejected: 'rechazar'

  };

  if (!reviewId || !acciones[estado]) return;

  const sesionConsulta = apeopleSesionActual;

  const botones = tarjeta.querySelectorAll(
    '.apeople-admin-actions button'
  );

  if (
    Array.from(botones).some(
      boton => boton.disabled
    )
  ) return;

  const confirmado = confirm(

    `¿Deseas ${acciones[estado]} esta publicación?`

  );

  if (!confirmado) return;

  botones.forEach(boton => {

    boton.disabled = true;

  });

  try {

    const { data, error } =
      await supabaseClient.rpc(

        'admin_moderar_resena',

        {

          p_review_id: reviewId,

          p_status: estado

        }

      );

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    if (error) throw error;

    if (data !== true) {

      throw new Error(

        'No se pudo actualizar la publicación.'

      );

    }

  } catch (error) {

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    console.error(
      'Error moderando publicación:',
      error
    );

    notify(

      error.message ||

      'No se pudo moderar la publicación.'

    );

    botones.forEach(boton => {

      boton.disabled = false;

    });

    return;
  }

  const mensajes = {

    published:
      'Publicación restaurada.',

    hidden:
      'Publicación ocultada.',

    rejected:
      'Publicación rechazada.'

  };

  notify(mensajes[estado]);

  await cargarResenasAPeopleAdmin();
}

// ==================================================
// APEOPLE - CONSULTAR COMENTARIOS ADMINISTRADOR
// ==================================================

async function cargarComentariosAPeopleAdmin() {

  const contenedor = document.getElementById(
    'adminAPeopleCommentsList'
  );

  const mensaje = document.getElementById(
    'adminAPeopleCommentsMessage'
  );

  if (!contenedor || !mensaje) return;

  const sesionConsulta = apeopleSesionActual;

  contenedor.replaceChildren();

  adminAPeopleComentarios = [];

  mensaje.textContent =
    'Consultando comentarios de APeople...';

  try {

    const { data, error } =
      await supabaseClient.rpc(

        'admin_obtener_comentarios',

        {
          p_review_id: null
        }

      );

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    if (error) throw error;

    adminAPeopleComentarios = data || [];

    mensaje.textContent = '';

    renderizarComentariosAPeopleAdmin();

  } catch (error) {

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    console.error(
      'Error consultando comentarios:',
      error
    );

    mensaje.textContent =
      'No se pudieron consultar los comentarios. ' +
      (error.message || '');

  }
}

// ==================================================
// APEOPLE - FILTRAR COMENTARIOS ADMINISTRADOR
// ==================================================

function renderizarComentariosAPeopleAdmin() {

  const contenedor = document.getElementById(
    'adminAPeopleCommentsList'
  );

  const filtro = document.getElementById(
    'adminAPeopleCommentsFilter'
  );

  if (!contenedor) return;

  contenedor.replaceChildren();

  const estado = filtro?.value || '';

  const comentarios =
    adminAPeopleComentarios.filter(

      comentario =>

        !estado ||

        comentario.moderation_status === estado

    );

  if (!comentarios.length) {

    const aviso =
      document.createElement('p');

    aviso.className = 'muted';

    aviso.textContent =
      'No hay comentarios en este apartado.';

    contenedor.appendChild(aviso);

    return;
  }

  comentarios.forEach(comentario => {

    contenedor.appendChild(

      crearTarjetaComentarioAPeopleAdmin(
        comentario
      )

    );

  });
}

// ==================================================
// APEOPLE - TARJETAS ADMINISTRATIVAS DE COMENTARIOS
// ==================================================

function crearTarjetaComentarioAPeopleAdmin(comentario) {

  const tarjeta =
    document.createElement('article');

  tarjeta.className =
    'apeople-admin-comment';

  const estados = {

    published: 'Publicado',

    hidden: 'Oculto',

    rejected: 'Rechazado'

  };

  tarjeta.innerHTML = `

    <div class="apeople-admin-comment-header">

      <div>

        <strong>

          ${escapeHTML(
            comentario.customer_name ||
            'Cliente'
          )}

        </strong>

        <p class="muted">

          ${escapeHTML(
            formatoFecha(
              comentario.created_at
            )
          )}

        </p>

      </div>

      <span class="apeople-own-status">

        ${escapeHTML(
          estados[comentario.moderation_status] ||
          'Sin estado'
        )}

      </span>

    </div>

    <div class="apeople-admin-comment-text">

      <p>

        ${escapeHTML(
          comentario.comment_text || ''
        )}

      </p>

    </div>

    <div class="apeople-admin-actions"></div>

  `;

  const acciones = tarjeta.querySelector(
    '.apeople-admin-actions'
  );

  const opciones = [

    {
      estado: 'published',

      texto: 'Restaurar comentario',

      clase: 'primary-btn'
    },

    {
      estado: 'hidden',

      texto: 'Ocultar comentario',

      clase: 'secondary-btn'
    },

    {
      estado: 'rejected',

      texto: 'Rechazar comentario',

      clase: 'secondary-btn'
    }

  ];

  opciones.forEach(opcion => {

    if (

      opcion.estado ===
      comentario.moderation_status

    ) return;

    const boton =
      document.createElement('button');

    boton.type = 'button';

    boton.className = opcion.clase;

    boton.textContent = opcion.texto;

    boton.addEventListener('click', () => {

      moderarComentarioAPeopleAdmin(

        comentario.id,

        opcion.estado,

        tarjeta

      );

    });

    acciones.appendChild(boton);

  });

  return tarjeta;
}

// ==================================================
// APEOPLE - MODERAR COMENTARIOS
// ==================================================

async function moderarComentarioAPeopleAdmin(
  commentId,
  estado,
  tarjeta
) {

  const acciones = {

    published: 'restaurar',

    hidden: 'ocultar',

    rejected: 'rechazar'

  };

  if (!commentId || !acciones[estado]) return;

  const sesionConsulta = apeopleSesionActual;

  const botones = tarjeta.querySelectorAll(
    '.apeople-admin-actions button'
  );

  if (

    Array.from(botones).some(
      boton => boton.disabled
    )

  ) return;

  const confirmado = confirm(

    `¿Deseas ${acciones[estado]} este comentario?`

  );

  if (!confirmado) return;

  botones.forEach(boton => {

    boton.disabled = true;

  });

  try {

    const { data, error } =
      await supabaseClient.rpc(

        'admin_moderar_comentario',

        {

          p_comment_id: commentId,

          p_status: estado

        }

      );

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    if (error) throw error;

    if (data !== true) {

      throw new Error(

        'No se pudo actualizar el comentario.'

      );

    }

  } catch (error) {

    if (
      sesionConsulta !== apeopleSesionActual
    ) return;

    console.error(
      'Error moderando comentario:',
      error
    );

    notify(

      error.message ||

      'No se pudo moderar el comentario.'

    );

    botones.forEach(boton => {

      boton.disabled = false;

    });

    return;
  }

  const mensajes = {

    published:
      'Comentario restaurado.',

    hidden:
      'Comentario ocultado.',

    rejected:
      'Comentario rechazado.'

  };

  notify(mensajes[estado]);

  await cargarComentariosAPeopleAdmin();
}

// ==================================================
// APEOPLE - CONTROLES ADMINISTRATIVOS
// ==================================================

document.getElementById(
  'adminAPeopleReviewsFilter'
)?.addEventListener('change', () => {

  renderizarResenasAPeopleAdmin();

});

document.getElementById(
  'adminAPeopleCommentsFilter'
)?.addEventListener('change', () => {

  renderizarComentariosAPeopleAdmin();

});

document.getElementById(
  'adminAPeopleRefreshBtn'
)?.addEventListener('click', () => {

  cargarResenasAPeopleAdmin();

});

// ==================================================
// ACTIVAR MÓDULO APEOPLE
// ==================================================

const accesoClienteAPeople =
  document.getElementById('customerAPeopleTab');

const accesoAdminAPeople =
  document.getElementById('adminAPeopleBtn');

if (accesoClienteAPeople) {

  accesoClienteAPeople.hidden = false;

}

if (accesoAdminAPeople) {

  accesoAdminAPeople.hidden = false;

}

// ==================================================
// INICIAR APLICACIÓN AP ACCESORIOS
// ==================================================

iniciarAplicacion().catch(error => {

  console.error(
    'Error iniciando AP ACCESORIOS:',
    error
  );

  showLogin(
    'No se pudo iniciar la aplicación. Intenta nuevamente.'
  );

}).finally(() => window.apBoot?.ready());

// ==================================================
// SERVICE WORKER
// ==================================================

if ('serviceWorker' in navigator) {

  window.addEventListener('load', () => {

    navigator.serviceWorker

      .register('./sw.js')

      .then(registro => {

        console.log(
          'Service Worker registrado correctamente.'
        );

      })

      .catch(error => {

        console.error(
          'Error del Service Worker:',
          error
        );

      });

  });

}

// ==================================================
// FIN DEL ARCHIVO APP.JS
// AP ACCESORIOS
// ==================================================

    
    
    
    
    




async function cerrarSesionConAvisos() {
  try {
    const detached = await window.apPushBeforeSignOut?.();
    if (detached === false) return { error: new Error('No se pudo desvincular este dispositivo de forma segura. Revisa tu conexión e intenta salir nuevamente.') };
    return await supabaseClient.auth.signOut();
  } catch (error) {
    return { error };
  } finally {
    window.apPushAfterSignOut?.();
  }
}

// Desktop horizontal strips: keep mouse access after removing native scrollbars.
(() => {
  const selector='.ap-premium-categories,.ap-premium-rail,.category-tabs,.apeople-navigation,.apeople-filters,#apProductDetail .ap-detail-thumbs';
  const railAt=event=>event.target instanceof Element?event.target.closest(selector):null;
  const scrollable=rail=>rail&&rail.scrollWidth>rail.clientWidth+1;
  let drag=null,suppress=null;
  const finish=()=>{
    if(!drag)return;
    if(drag.moved){drag.rail.style.scrollSnapType=drag.snap;suppress=drag.rail;}
    drag=null;
    document.removeEventListener('pointermove',move,true);
  };
  document.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'||event.button!==0||!event.isPrimary)return;
    suppress=null;
    const rail=railAt(event);
    if(!scrollable(rail)||event.target.closest('input,select,textarea,[contenteditable]'))return;
    drag={rail,id:event.pointerId,x:event.clientX,y:event.clientY,start:rail.scrollLeft,
      snap:rail.style.scrollSnapType,moved:false};
    document.addEventListener('pointermove',move,{passive:false,capture:true});
  },{passive:true,capture:true});
  function move(event){
    if(!drag||drag.id!==event.pointerId)return;
    if(!(event.buttons&1)){finish();return;}
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(!drag.moved){
      if(Math.abs(dy)>7&&Math.abs(dy)>Math.abs(dx)){finish();return;}
      if(Math.abs(dx)<7||Math.abs(dx)<=Math.abs(dy))return;
      drag.moved=true;drag.rail.style.scrollSnapType='none';
    }
    event.preventDefault();
    drag.rail.scrollLeft=drag.start-dx;
  }
  document.addEventListener('dragstart',event=>{if(drag&&drag.rail.contains(event.target))event.preventDefault();},{capture:true});
  document.addEventListener('pointerup',event=>{if(drag?.id===event.pointerId)finish();},{passive:true,capture:true});
  document.addEventListener('pointercancel',event=>{if(drag?.id===event.pointerId)finish();},{passive:true,capture:true});
  window.addEventListener('blur',finish);
  document.addEventListener('click',event=>{
    if(!suppress||event.detail===0)return;
    const rail=suppress;suppress=null;
    if(rail.contains(event.target)){event.preventDefault();event.stopImmediatePropagation();}
  },{capture:true});
})();
