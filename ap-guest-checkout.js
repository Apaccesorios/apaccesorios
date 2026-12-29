(() => {
  'use strict';
  const login=document.querySelector('#loginSection');
  if(!login)return;
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const cop=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0,maximumFractionDigits:2});
  const date=new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'});
  const localCities=new Set(['cartago','cartago valle','cartago valle del cauca','cartago colombia','cartago valle del cauca colombia','cartago valle colombia']);
  const localCityText='Cartago, Valle del Cauca';
  const cityKey=value=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z]+/g,' ').trim();
  const dialog=document.createElement('dialog');
  dialog.id='apGuestCheckout';
  dialog.setAttribute('aria-labelledby','apGuestCheckoutTitle');
  dialog.innerHTML=`<header>
    <div><p class="eyebrow">AP ACCESORIOS</p><h2 id="apGuestCheckoutTitle">Comprar sin cuenta</h2></div>
    <button class="secondary-btn" type="button" data-gc-close aria-label="Cerrar compra sin cuenta" autofocus>×</button>
  </header><div class="ap-gc-body">
    <p data-gc-status role="status"></p>
    <section class="ap-gc-summary" data-gc-summary hidden aria-label="Resumen del pedido">
      <h3>Productos</h3><ul data-gc-items></ul><p data-gc-total></p>
      <p class="muted" data-gc-estimate>El total se confirma con el inventario antes de pagar.</p>
    </section>
    <form data-gc-delivery hidden>
      <h3>Datos de entrega</h3>
      <p class="muted">No se pide cédula, contraseña ni cuenta para pagar de contado.</p>
      <div class="ap-gc-fields">
        <label>Nombre de quien recibe<input name="name" autocomplete="shipping name" minlength="2" maxlength="100" required></label>
        <label>Teléfono de contacto<input name="phone" type="tel" inputmode="tel" autocomplete="shipping tel" maxlength="30" required></label>
        <div class="ap-gc-city">
          <label>Ciudad<input name="city" autocomplete="shipping address-level2" minlength="2" maxlength="100" placeholder="Ej.: Cartago, Valle del Cauca" required></label>
          <button type="button" class="secondary-btn" data-gc-local>Usar Cartago, Valle del Cauca</button>
          <small class="muted">El pago contra entrega está disponible para entregas en Cartago, Valle del Cauca.</small>
        </div>
        <label>Barrio<input name="barrio" autocomplete="shipping address-level3" minlength="2" maxlength="100" required></label>
        <label>Dirección<input name="address" autocomplete="shipping street-address" minlength="3" maxlength="300" required></label>
        <label>Punto de referencia (opcional)<input name="reference" maxlength="300"></label>
      </div>
      <label>Instrucciones para la entrega (opcional)<textarea name="instructions" rows="2" maxlength="300"></textarea></label>
      <label class="ap-gc-check"><input name="consent" type="checkbox" required>Autorizo el uso de estos datos para gestionar este pedido y su entrega.</label>
      <div class="ap-gc-actions">
        <button class="primary-btn" type="submit">Continuar al pago</button>
        <button class="secondary-btn" type="button" data-gc-back>Volver al carrito</button>
      </div>
    </form>
    <form data-gc-payment hidden>
      <h3>Forma de pago</h3>
      <label data-gc-referral class="ap-gc-check" hidden><input name="use_referral" type="checkbox">
        Usar el enlace de invitación para esta compra. Esto no cambia lo que pagas.
      </label>
      <p data-gc-payment-city></p>
      <p data-gc-product-amount></p>
      <p data-gc-shipping></p>
      <p data-gc-holiday hidden></p>
      <p class="muted" data-gc-payee></p>
      <button class="secondary-btn" type="button" data-gc-correct-city hidden>¿La entrega es en Cartago? Corrige la ciudad</button>
      <label class="ap-gc-mode" data-gc-cod><input type="radio" name="mode" value="contra_entrega" aria-label="Pago contra entrega" required><span>Pago contra entrega<small class="muted" data-gc-cod-hint hidden>Disponible solo en Cartago, Valle del Cauca.</small></span></label>
      <label class="ap-gc-mode" data-gc-wire><input type="radio" name="mode" value="transferencia" required>Transferencia o consignación</label>
      <p class="muted" data-gc-wire-note hidden>No transfieras todavía. Te mostraremos el monto y los datos de pago después de reservar tu pedido.</p>
      <div data-gc-challenge></div>
      <div class="ap-gc-actions">
        <button class="primary-btn" type="submit" data-gc-submit>Confirmar pedido</button>
        <button class="secondary-btn" type="button" data-gc-edit>Editar entrega</button>
        <button class="secondary-btn" type="button" data-gc-orders data-gc-payment-orders hidden>Ver mis pedidos</button>
      </div>
    </form>
    <section data-gc-transfer hidden>
      <h3>Transferencia del pedido</h3>
      <p data-gc-bank-note></p>
      <p data-gc-reserved-amount hidden></p>
      <p class="muted" data-gc-reserved-freight hidden></p>
      <button type="button" class="primary-btn" data-gc-choose-proof>Ya pagué · Adjuntar foto</button>
      <p class="muted" data-gc-switch-note hidden>Esta reserva quedó por transferencia. Si aún no has pagado y prefieres contraentrega en Cartago, cancela esta reserva y haz el pedido con esa forma de pago. Si ya pagaste, no la canceles.</p>
      <div data-gc-transfer-status></div>
      <div data-gc-transfer-help></div>
      <div data-gc-transfer-progress></div>
      <dl data-gc-account></dl>
      <p class="muted" data-gc-expiry></p>
      <label>Foto del comprobante<input type="file" data-gc-proof accept="image/*"></label>
      <p class="muted">JPG, PNG o WebP, hasta 5 MB. Si tu iPhone no abre la foto, adjunta una captura del comprobante.</p>
      <p class="muted">Si vas a cerrar esta pestaña, guarda primero el enlace privado de seguimiento que aparece abajo.</p>
      <div class="ap-gc-actions">
        <button class="primary-btn" type="button" data-gc-send-proof>Enviar comprobante</button>
        <button class="secondary-btn" type="button" data-gc-cancel>Cancelar reserva</button>
        <button class="secondary-btn" type="button" data-gc-orders>Ver mis pedidos</button>
      </div>
    </section>
    <section data-gc-done hidden>
      <div class="ap-order-motion-title"><span class="ap-order-motion-mark" data-gc-order-check aria-hidden="true" hidden>✓</span><h3>Pedido registrado</h3></div><p data-gc-receipt></p>
      <div data-gc-detail-status></div>
      <div data-gc-detail-help></div>
      <div data-gc-posventa></div>
      <div data-gc-progress></div>
      <p class="ap-gc-dispatch-note" data-gc-dispatch-note hidden>Tu pedido va en camino. Estate pendiente para recibirlo y confirma la entrega solo cuando lo tengas.</p>
      <p class="muted">Para gestionar tu compra o confirmar la recepción, abre Mis pedidos en esta pestaña.</p>
      <div class="ap-gc-actions">
        <button class="primary-btn" type="button" data-gc-receive hidden>Confirmar recepción</button>
        <button class="primary-btn" type="button" data-gc-review hidden>Opinar en APeople</button>
        <button class="secondary-btn" type="button" data-gc-orders>Ver mis pedidos</button>
      </div>
    </section>
    <section data-gc-recovery hidden aria-label="Retomar pedido">
      <h3>Retomar pedido</h3>
      <p class="muted">Antes de confirmar otra vez, revisa si el pedido anterior ya quedó registrado. No vuelvas a transferir.</p>
      <button class="secondary-btn" type="button" data-gc-retry-recovery data-gc-order-action>Volver a comprobar</button>
    </section>
    <section data-gc-history hidden aria-label="Mis pedidos sin cuenta">
      <div class="ap-gc-history-head"><h3>Mis pedidos sin cuenta</h3><button class="secondary-btn" type="button" data-gc-orders>Actualizar</button></div>
      <p class="muted">Gestiona aquí los pedidos que hiciste en esta pestaña. Para consultar desde otro celular, abre el pedido y guarda su enlace privado. Consulta el historial de avisos en la campana. Los avisos nuevos no llegan al cerrar la pestaña.</p>
      <p data-gc-history-alert class="ap-gc-dispatch-note" role="status" hidden></p>
      <div data-gc-order-list></div>
    </section>
    <div class="ap-gc-actions">
      <button class="secondary-btn" type="button" data-gc-credit>Crear cuenta para comprar a crédito</button>
    </div>
  </div>`;
  document.body.append(dialog);
  const q=k=>dialog.querySelector('[data-gc-'+k+']');
  const sections=['summary','delivery','payment','transfer','done','recovery','history'];
  const config=()=>window.apGuestCheckoutConfig;
  const enabled=()=>config()?.enabled===true&&typeof config().getGuestReceipt==='function'&&
    typeof SUPABASE_URL==='string'&&typeof SUPABASE_KEY==='string';
  const home=document.querySelector('#apPublicCatalog');
  const guestOnly=()=>!login.hidden && (!home || !home.hidden);
  const live=token=>token===epoch&&dialog.open&&guestOnly();
  const transferEnabled=()=>config()?.allowTransfer===true;
  function guestInvite(){
    const token=new URL(location.href).searchParams.get('referido');
    return token&&uuid.test(token)?token.toLowerCase():null;
  }
  let epoch=0,busy=false,opening=null,client=null,items=[],draft=null,method='',order=null,requestId=null,proof=null,stage='',expiryTimer=null;
  const say=t=>q('status').textContent=t;
  const historyCards=new Map();
  const guestOrderMicro=window.apOrderMicro?.tracker();
  let historyRevision=0, historyLoadError=false;
  const historyError='No pudimos actualizar tus pedidos. Toca Actualizar para reintentar.';
  function clearHistory(){
    historyCards.clear();guestOrderMicro?.clear();historyLoadError=false;
    q('order-list').replaceChildren();
  }
  const el=(tag,t)=>{const n=document.createElement(tag);if(t!=null)n.textContent=t;return n;};
  const money=n=>cop.format(Number(n));
  const clean=s=>String(s??'').trim().replace(/\s+/g,' ');
  const showPart=(...visible)=>{
    for(const name of sections)q(name).hidden=!visible.includes(name);
    stage=visible.at(-1)||'';
    q('credit').hidden=!['delivery','payment',''].includes(stage);
    dialog.scrollTop=0;
  };
  // Order IDs only; the actual tracking link is not saved on this device.
  const issuedTrackingLinks=new Set();
  const trackingBlocks=['transfer','done'].map(section=>{
    const box=document.createElement('details');box.className='ap-gc-tracking';box.hidden=true;
    const heading=el('summary');
    heading.append(el('strong','Guardar enlace privado'),el('span','Guárdalo antes de cerrar esta pestaña. Te sirve para consultar desde otro celular.'));
    const note=el('p','El enlace dura 30 días. Sirve para consultar el estado y la guía, si está disponible; no permite enviar comprobantes ni confirmar la entrega. Compártelo solo con quien deba ver el pedido. Si generas otro, el anterior deja de servir.');
    note.className='muted';
    const buttons=el('div');buttons.className='ap-gc-actions';
    const link=el('input');link.type='url';link.readOnly=true;link.hidden=true;link.setAttribute('aria-label','Enlace privado de seguimiento');
    const message=el('p');message.setAttribute('role','status');
    const action=(label,handler,kind='secondary-btn')=>{
      const b=el('button',label);b.type='button';b.className=kind;b.dataset.gcOrderAction='';
      b.addEventListener('click',handler);buttons.append(b);return b;
    };
    const clear=()=>{link.value='';link.hidden=true;copy.hidden=true;message.textContent='';};
    action('Generar enlace privado',()=>void manageTracking(false,link,copy,message),'primary-btn');
    action('Desactivar el enlace',()=>void manageTracking(true,link,copy,message));
    const copy=action('Copiar enlace',async()=>{
      if(!link.value)return;
      try{await navigator.clipboard.writeText(link.value);message.textContent='Enlace copiado.';}
      catch{link.focus();link.select();message.textContent='Copia el enlace que está seleccionado.';}
    });
    copy.hidden=true;
    box.append(heading,note,buttons,link,message);
    if(section==='done')q('receipt').after(box);else q(section).append(box);
    return {box,clear,section};
  });
  async function manageTracking(revoke,field,copy,message){
    if(busy||!order||!['transfer','done'].includes(stage))return;
    const current=epoch,sale=order.sale_id;
    if(revoke&&!window.confirm('¿Desactivar el enlace de seguimiento de este pedido?'))return;
    if(!revoke&&(field.value||issuedTrackingLinks.has(sale))&&!window.confirm('¿Generar otro enlace y desactivar el anterior?'))return;
    setBusy(true);
    message.textContent=revoke?'Desactivando…':'Generando tu enlace…';
    try{
      const api=getApi();
      const session=await getGuestSession(api,current,false);
      if(!live(current))return;
      if(!session)throw Error('session');
      const {data,error}=await api.rpc('ap_guest_tracking_link',{p_sale_id:sale,p_revoke:revoke});
      if(!live(current)||order?.sale_id!==sale)return;
      if(error)throw error;
      if(revoke){
        issuedTrackingLinks.delete(sale);
        field.value='';field.hidden=true;copy.hidden=true;
        message.textContent='Enlace desactivado.';
      }else{
        if(!/^[a-f0-9]{64}$/.test(data?.secret||''))throw Error('link');
        issuedTrackingLinks.add(sale);
        const link=new URL('seguimiento.html',location.href);
        link.hash='pedido='+data.secret;
        field.value=link.href;field.hidden=false;copy.hidden=false;
        message.textContent='Enlace listo. Cópialo y guárdalo antes de cerrar esta pestaña.';
      }
    }catch(e){if(live(current))message.textContent=e?.code==='P0003'?'Espera unos segundos antes de generar otro enlace.':'No pudimos actualizar el enlace. Intenta de nuevo desde Mis pedidos.';}
    finally{if(live(current))setBusy(false);}
  }
  function setBusy(value){
    if(value)++historyRevision;
    busy=value;
    for(const selector of ['close','back','edit','correct-city','submit','send-proof','proof','credit','cancel','receive','review','choose-proof'])q(selector).disabled=value;
    for(const b of dialog.querySelectorAll('[data-gc-orders], [data-gc-order-action]'))b.disabled=value;
    q('delivery').querySelector('button[type=submit]').disabled=value;
  }
  const guestStorageKey='ap-guest-checkout-auth-v1';
  const pendingKey='ap-guest-pending-request-v1';
  const cartSignature=rows=>JSON.stringify(rows.map(r=>[r.product_id,r.quantity,r.unit]).sort((a,b)=>a[0].localeCompare(b[0])));
  function pendingAttempt(){
    const raw=sessionStorage.getItem(pendingKey);
    if(raw===null)return null;
    const value=JSON.parse(raw);
    if(!uuid.test(value?.id||'')||typeof value.cart!=='string'||value.cart.length>10000)throw Error('pending');
    return value;
  }
  function rememberAttempt(id){
    const current=pendingAttempt();
    if(current&&current.id!==id)throw Error('pending');
    if(!current)sessionStorage.setItem(pendingKey,JSON.stringify({id,cart:cartSignature(items)}));
  }
  function resolveAttempt(confirmed,attempt,recovered){
    // On recovery, preserve any cart that has changed since the first send.
    // Clear the exact original cart, never newly added products.
    let retained=false;
    try{
      const cart=validatedCart(window.apPublicCatalog?.getCart());
      if(cart&&cartSignature(cart)===attempt.cart)window.apPublicCatalog?.clearCart();
      else retained=!!cart;
    }catch{/* The order is already recorded. */}
    try{if(pendingAttempt()?.id===attempt.id)sessionStorage.removeItem(pendingKey);}catch{}
    draft=null;q('delivery').reset();
    watchOrders=true;scheduleShipmentPoll();
    say(recovered?(retained?'Encontramos tu pedido anterior. Conservamos los cambios que hiciste en el carrito.':'Encontramos el mismo pedido. No necesitas confirmarlo otra vez.'):'');
    displayOrder(confirmed);
    guestOrderMicro?.observe(confirmed.sale_id,confirmed.order_status);
    if(stage==='done'&&confirmed.payment_mode==='contra_entrega'&&orderSteps.includes(orderPhase(confirmed))){
      q('order-check').hidden=false;
    }
  }
  async function lookupAttempt(api,attempt){
    const {data,error}=await api.rpc('ap_guest_order_for_attempt',{p_request_id:attempt.id});
    if(error)throw error;
    if(data===null)return null;
    const order=normalizeOrder(data);
    if(!order)throw Error('response');
    return order;
  }
  function prepareDelivery(){
    if(!items?.length||!Number.isFinite(estimated())||estimated()<=0||estimated()>1000000000){
      items=[];showPart();say('Revisa tu carrito. No se pudo preparar el pedido.');return;
    }
    q('items').replaceChildren(...items.map(r=>{
      const li=el('li');li.append(el('span',r.quantity+' × '+r.name),el('strong',money(r.quantity*r.unit/100)));return li;
    }));
    q('total').textContent='Productos · subtotal estimado: '+money(estimated());
    q('estimate').textContent='El total de productos se confirma antes de pagar.';
    showPart('summary','delivery');
    q('delivery').querySelector('input[name=name]').focus();
  }
  async function recoverBeforeCheckout(){
    const token=epoch;
    showPart('recovery');say('Comprobando el intento anterior…');setBusy(true);
    try{
      const attempt=pendingAttempt();
      if(!attempt){requestId=crypto.randomUUID();say('');prepareDelivery();return;}
      requestId=attempt.id;
      const api=getApi();
      const session=await getGuestSession(api,token,false);
      if(!live(token))return;
      if(!session){say('No encontramos la sesión original. No vuelvas a pagar; conserva la pestaña y consulta con AP Accesorios.');return;}
      const result=await lookupAttempt(api,attempt);
      if(!live(token))return;
      if(result){resolveAttempt(result,attempt,true);return;}
      setBusy(false);
      say('Aún no encontramos un pedido registrado. Puedes verificar tus datos y continuar con el mismo intento.');
      prepareDelivery();
    }catch{
      if(live(token))say('Aún no pudimos comprobar el intento anterior. Revisa la conexión y vuelve a comprobar.');
    }finally{if(live(token))setBusy(false);}
  }
  const guestSessionStorage={
    getItem:(key)=>sessionStorage.getItem(key),
    removeItem:(key)=>sessionStorage.removeItem(key),
    setItem(key,value){
      try{
        const data=JSON.parse(value);
        if(data?.user?.user_metadata&&typeof data.user.user_metadata==='object'){
          delete data.user.user_metadata.ap_guest_turnstile_receipt;
          value=JSON.stringify(data);
        }
      }catch{/* Non-JSON SDK keys are unrelated to guest account data. */}
      sessionStorage.setItem(key,value);
    }
  };
  function getApi(){
    if(!enabled())throw Error('disabled');
    if(!client)client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
      auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,storage:guestSessionStorage,storageKey:guestStorageKey}
    });
    return client;
  }
  function hasGuestRole(session){
    if(session?.user?.is_anonymous!==true)return false;
    try{
      const chunk=session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      const claims=JSON.parse(atob(chunk.padEnd(Math.ceil(chunk.length/4)*4,'=')));
      return claims.role==='ap_guest'&&claims.is_anonymous===true;
    }catch{return false;}
  }
  async function getGuestSession(api,token,create){
    const saved=await api.auth.getSession();
    if(!live(token))return null;
    if(saved.error)throw Error('session');
    if(saved.data?.session){
      if(!hasGuestRole(saved.data.session))throw Error('session');
      return saved.data.session;
    }
    if(!create)return null;
    const receipt=await config().getGuestReceipt(q('challenge'),api);
    if(!live(token))return null;
    if(typeof receipt!=='string'||!receipt)throw Error('captcha');
    const created=await api.auth.signInAnonymously({options:{data:{ap_guest_turnstile_receipt:receipt}}});
    if(!live(token))return null;
    if(created.error||!hasGuestRole(created.data?.session))throw Error('session');
    return created.data.session;
  }
  function validatedCart(rows){
    if(!Array.isArray(rows)||!rows.length||rows.length>100)return null;
    const seen=new Set(), cleanRows=[];
    for(const r of rows){
      const id=r?.product_id,quantity=Number(r?.quantity),cents=Math.round(Number(r?.sale_price)*100);
      if(typeof id!=='string'||!uuid.test(id)||seen.has(id)||!Number.isSafeInteger(quantity)||
         quantity<=0||quantity>10000||!Number.isSafeInteger(cents)||cents<=0)return null;
      seen.add(id);cleanRows.push({product_id:id,quantity,unit:cents,name:String(r.name||'Producto').slice(0,200)});
    }
    return cleanRows;
  }
  const estimated=()=>items.reduce((sum,r)=>sum+r.unit*r.quantity,0)/100;
  function start(rows,opener){
    if(!guestOnly()||dialog.open)return false;
    opening=opener||document.activeElement;
    dialog.showModal();
    say('');
    if(!enabled()){showPart();say('La compra sin cuenta todavía no está disponible. No realices pagos por este canal.');return false;}
    items=validatedCart(rows);
    try{
      if(pendingAttempt()){void recoverBeforeCheckout();return true;}
    }catch{void recoverBeforeCheckout();return true;}
    requestId=crypto.randomUUID();
    prepareDelivery();
    return true;
  }
  function advance(e){
    e.preventDefault();
    if(busy||stage!=='delivery'||!q('delivery').reportValidity())return;
    const data=new FormData(q('delivery'));
    const name=clean(data.get('name')).normalize('NFC'),phone=clean(data.get('phone')),typedCity=clean(data.get('city'));
    const local=localCities.has(cityKey(typedCity));
    const city=local?localCityText:typedCity;
    const address=clean(data.get('address')),barrio=clean(data.get('barrio'));
    if(Array.from(name).length<2||Array.from(name).length>100||!/[\p{L}]/u.test(name)||!/^[\p{L} '’.-]+$/u.test(name)){
      say('Escribe el nombre de quien recibe, sin números ni símbolos especiales.');
      q('delivery').querySelector('input[name=name]')?.focus();
      return;
    }
    if(!city||!address||!barrio||!/[\p{L}]/u.test(city)||/[<>\x00-\x1F\x7F]/.test(city+address+barrio)){
      say('Revisa la ciudad, el barrio y la dirección de entrega.');return;
    }
    const reference=clean(data.get('reference')),instructions=clean(data.get('instructions'));
    if(/[<>\x00-\x1F\x7F]/.test(reference+instructions)){
      say('Quita los símbolos especiales de la referencia o las instrucciones.');return;
    }
    const digits=phone.replace(/\D/g,'');
    if(!/^\+?[0-9 ().-]+$/.test(phone)||digits.length<7||digits.length>15){
      say('Escribe un teléfono de entrega válido. Puedes incluir +57.');return;
    }
    const normalizedPhone=(phone.startsWith('+')?'+':'')+digits;
    draft={name,delivery:{city,address,barrio,phone:normalizedPhone,reference:reference||null,instructions:instructions||null}};
    const cod=q('cod').querySelector('input');
    q('payment').reset();
    q('cod').hidden=false;
    cod.disabled=!local;
    q('cod').classList.toggle('ap-gc-mode-disabled',!local);
    q('cod-hint').hidden=local;
    q('payment-city').textContent='Ciudad de entrega: '+city;
    q('wire-note').hidden=true;
    q('correct-city').hidden=local;
    q('submit').textContent='Confirmar pedido';
    q('payment-orders').hidden=true;
    q('referral').hidden=!guestInvite();
    q('wire').hidden=!transferEnabled();q('wire').querySelector('input').disabled=!transferEnabled();
    if(!local&&!transferEnabled()){
      say('La compra sin cuenta fuera de Cartago no está habilitada todavía. No realices pagos.');return;
    }
    q('product-amount').textContent='Productos · estimado: '+money(estimated());
    q('shipping').textContent=local?'Domicilio en Cartago: gratis.':
      'Envío: la transportadora fija el valor del flete. No está incluido; se lo pagas a la transportadora cuando recibas.';
    const holiday=q('holiday');
    holiday.textContent=local?(window.apHolidayDeliveryMessage?.() || ''):'';
    holiday.hidden=!holiday.textContent;
    q('payee').textContent=local?'A AP Accesorios le pagas solo los productos, con la forma de pago que elijas.':
      'A AP Accesorios le pagas solo los productos por transferencia. No transfieras hasta que se confirme la reserva y veas el monto exacto.';
    say(''); showPart('summary','payment');
    q('payment').querySelector('input:not([disabled])')?.focus();
  }
  function issueMessage(error){
    const code=String(error?.code||''),value=String(error?.message||'').toLowerCase();
    if(value==='captcha')return 'Completa la verificación para continuar. No debes pagar todavía.';
    if(value==='session')return 'No se pudo verificar la sesión de compra. No realices pagos; vuelve a intentar.';
    if(value.includes('pendiente de transferir')||value.includes('varios pedidos en revisión'))return 'Ya tienes una transferencia pendiente. Abre Mis pedidos para continuar o cancelar la reserva. No hagas un pago nuevo.';
    if(value.includes('la solicitud cambió'))return 'Los datos de este intento cambiaron. Revisa Mis pedidos para evitar duplicarlo.';
    if(value.includes('nombre')||value.includes('persona que recibe'))return 'Revisa el nombre de quien recibe con «Editar entrega». Escribe solo letras y los signos del nombre.';
    if(value.includes('teléfono')||value.includes('telefono'))return 'Revisa el teléfono de entrega con «Editar entrega». No transfieras todavía.';
    if(value.includes('dirección')||value.includes('barrio'))return 'Revisa la dirección y el barrio con «Editar entrega». No transfieras todavía.';
    if(value.includes('referencias')||value.includes('instrucciones'))return 'Revisa la referencia y las instrucciones de entrega. No transfieras todavía.';
    if(value.includes('medio de pago no está disponible'))return 'El medio de transferencia no está disponible. No transfieras.';
    if(value.includes('domicilio contra entrega en curso'))return 'Ya tienes un pedido contra entrega en curso. Revisa Mis pedidos antes de empezar otro.';
    if(value.includes('varios pedidos recientes'))return 'Ya hay varios pedidos recientes en esta pestaña. Revisa Mis pedidos antes de volver a intentar.';
    if(value.includes('datos del pedido cambiaron'))return 'Los datos de este intento cambiaron. Revisa Mis pedidos para evitar duplicarlo.';
    if(value.includes('medio activo'))return 'La transferencia no está disponible en este momento. No hagas un pago.';
    if(code==='23505'||value.includes('total')||value.includes('precio'))return 'El precio cambió. Revisa los productos y su total en el catálogo. No transfieras.';
    if(value.includes('existencia')||value.includes('disponible')||value.includes('inventario'))return 'Uno de los productos ya no está disponible. Revisa el catálogo antes de volver a intentar.';
    if(value.includes('cartago')||value.includes('destino')||value.includes('ciudad'))return 'Revisa la ciudad y la forma de pago. Para envíos nacionales solo se permite transferencia.';
    if(code==='429'||code==='P0003'||value.includes('límite'))return 'Espera unos minutos y vuelve a intentar. No transfieras todavía.';
    return 'No pudimos confirmar el pedido. Reintenta desde aquí o revisa tus pedidos antes de empezar otro. No transfieras.';
  }
  function normalizeOrder(data){
    const saleId=data?.sale_id;
    if(typeof saleId!=='string'||!uuid.test(saleId)||!Number.isFinite(Number(data.total))||Number(data.total)<=0)return null;
    return {...data,sale_id:saleId,total:Number(data.total)};
  }
  function normalizeOrders(data){
    const rows=Array.isArray(data)?data:data?.orders;
    if(!Array.isArray(rows))throw Error('orders');
    const orders=rows.map(normalizeOrder);
    if(orders.some(r=>!r)||new Set(orders.map(r=>r.sale_id)).size!==orders.length)throw Error('orders');
    return orders;
  }
  const stateLabels={pending:'Recibido',awaiting_payment:'Pendiente de transferencia',proof_pending:'Comprobante en revisión',
    proof_rejected:'Comprobante no aprobado',approved:'Pago aprobado',late_review:'Comprobante en revisión',
    late_resolved:'Revisión del comprobante finalizada',confirmed:'Confirmado',preparing:'En preparación',shipped:'En camino',
    delivered:'Entregado',cancelled:'Cancelado',expired:'Reserva vencida'};
  const orderSteps=['pending','confirmed','preparing','shipped','delivered'];
  const progressLabels=['Pendiente','Confirmado','En proceso de envío','Despachado','Entregado'];
  const dispatchNote='Tu pedido va en camino. Estate pendiente para recibirlo y confirma la entrega solo cuando lo tengas.';
  const shipmentBanner=document.getElementById('apGuestShipmentNotice');
  let watchOrders=false, pollTimer=null, pollBusy=false, watchEpoch=0;
  try{watchOrders=!!sessionStorage.getItem(guestStorageKey);}catch{}
  function renderShipmentNotice(orders){
    const shipped=orders.filter(item=>item.order_status==='shipped');
    const message=shipped.length===1?dispatchNote:shipped.length>1?
      'Tienes '+shipped.length+' pedidos despachados. Estate pendiente y confirma cada entrega cuando la recibas.':'';
    const history=q('history-alert');
    if(history.textContent!==message)history.textContent=message;
    history.hidden=!message;
    if(shipmentBanner){
      const status=shipmentBanner.querySelector('[role=status]');
      if(status.textContent!==message)status.textContent=message;
      shipmentBanner.hidden=!message||!guestOnly();
    }
  }
  function observeOrders(orders){
    watchOrders=orders.some(o=>['pending','confirmed','preparing','shipped'].includes(orderPhase(o)));
    renderShipmentNotice(orders);
    scheduleShipmentPoll();
  }
  function scheduleShipmentPoll(delay=45000){
    clearTimeout(pollTimer);
    if(watchOrders&&guestOnly()&&!document.hidden&&enabled()){
      pollTimer=setTimeout(()=>void checkShipments(),delay);
    }
  }
  async function checkShipments(){
    if(!watchOrders||!guestOnly()||document.hidden||!enabled())return;
    if(busy||pollBusy){scheduleShipmentPoll();return;}
    const current=watchEpoch, token=epoch, revision=historyRevision;
    pollBusy=true;
    try{
      const api=getApi();
      const saved=await api.auth.getSession();
      if(current!==watchEpoch||!guestOnly())return;
      if(saved.error)throw saved.error;
      if(!hasGuestRole(saved.data?.session)){
        if(busy||revision!==historyRevision||token!==epoch){scheduleShipmentPoll();return;}
        observeOrders([]);
        if(live(token)&&stage==='history'){clearHistory();say(emptyGuestOrders);}
        return;
      }
      const {data,error}=await api.rpc('ap_guest_orders');
      if(current!==watchEpoch||!guestOnly())return;
      if(busy||revision!==historyRevision||token!==epoch){scheduleShipmentPoll();return;}
      if(error)throw Error('orders');
      const orders=normalizeOrders(data);
      observeOrders(orders);
      if(live(token)&&stage==='history'){
        paintHistory(orders,token);
        if(historyLoadError){historyLoadError=false;say(orders.length?'':emptyGuestOrders);}
      }
      if(live(token)&&stage==='done'&&order){
        const updated=orders.find(row=>row.sale_id===order.sale_id);
        if(updated&&orderPhase(updated)&&orderPhase(updated)!==orderPhase(order)&&
            (!canSendProof(updated)||['shipped','delivered','cancelled'].includes(orderPhase(updated)))){
          // Refresh read-only status without losing the tracking link or closing the dialog.
          const changed=guestOrderMicro?.observe(updated.sale_id,updated.order_status);
          renderDoneStatus({...order,...updated},true);
          if(changed)window.apOrderMicro?.pulse(q('receipt'));
        }
      }
    }catch{scheduleShipmentPoll();}
    finally{pollBusy=false;}
  }
  shipmentBanner?.querySelector('button')?.addEventListener('click',()=>void openOrders());
  document.addEventListener('visibilitychange',()=>scheduleShipmentPoll(document.hidden?45000:600));
  function orderPhase(value){
    const phase=value.order_status;
    if(phase==='delivered'||phase==='shipped')return phase;
    if(value.state==='expired')return 'expired';
    if(phase==='cancelled'||value.state==='cancelled')return 'cancelled';
    if(orderSteps.includes(phase))return phase;
    return orderSteps.includes(value.state)?value.state:null;
  }
  function statusText(value){
    const phase=orderPhase(value);
    if(phase==='shipped')return 'Despachado · Pendiente de entrega';
    if(phase==='pending'||!phase){
      const label=stateLabels[value.state];
      return value.state==='pending'?'Recibido · Pendiente de confirmación':label||'Estado no disponible';
    }
    return progressLabels[orderSteps.indexOf(phase)]||stateLabels[phase]||'Estado no disponible';
  }
  function orderProgress(value){
    const phase=orderPhase(value);
    if(!phase)return el('p','Estado del pedido no disponible.');
    if(phase==='cancelled'||phase==='expired'){
      const badge=el('p',phase==='expired'?'La reserva venció.':'Este pedido fue cancelado.');
      badge.className='customer-order-cancelled';
      return badge;
    }
    const track=el('ol');
    track.className='customer-order-progress ap-gc-order-progress';
    track.setAttribute('role','list');
    track.setAttribute('aria-label','Progreso del pedido');
    const current=orderSteps.indexOf(phase);
    progressLabels.forEach((label,index)=>{
      const step=el('li');
      step.className='customer-order-step';
      if(index<=current)step.classList.add('completed');
      if(index===current){
        step.classList.add('current');
        step.setAttribute('aria-current','step');
      }
      const icon=el('span',index<=current?'✓':String(index+1));
      icon.className='customer-order-circle';
      icon.setAttribute('aria-hidden','true');
      step.append(icon,el('small',label));
      track.append(step);
    });
    return track;
  }
  const canSendProof=value=>value?.payment_mode==='transferencia'&&['awaiting_payment','proof_rejected','expired'].includes(value?.state);
  function payableTransfer(value){
    const expires=Date.parse(String(value.expires_at||''));
    const bank=value.payment_method;
    return value.state==='awaiting_payment'&&Number.isFinite(expires)&&expires>Date.now()&&bank&&
      typeof bank.account_number==='string'&&bank.account_number.trim()&&
      typeof bank.account_holder==='string'&&bank.account_holder.trim();
  }
  function orderOverview(value){
    const phase=orderPhase(value), state=value.state;
    let payment='Estado de pago no disponible';
    let delivery={pending:'Pendiente de confirmación',confirmed:'Pedido confirmado',preparing:'En proceso de envío',
      shipped:'En camino',delivered:'Recepción confirmada',cancelled:'Pedido cancelado',expired:'Reserva vencida'}[phase]||
      'Estado de entrega no disponible';
    let next={pending:'Consulta aquí si el negocio confirma tu pedido.',confirmed:'Consulta aquí el avance del envío.',
      preparing:'Consulta aquí cuándo sale tu pedido.',shipped:'Confirma la recepción solo cuando tengas el pedido.',
      delivered:'Si quieres, puedes dejar tu opinión en APeople.',cancelled:'No hagas pagos para este pedido.',
      expired:'No hagas una nueva transferencia para esta reserva.'}[phase]||'Actualiza Mis pedidos para consultar el estado.';
    if(value.payment_mode==='contra_entrega'){
      payment=phase==='cancelled'?'Pago contra entrega · Pedido cancelado':phase==='delivered'?'Pago contra entrega · Cobro no verificado aquí':'Pagas al recibir';
    }else if(value.payment_mode==='transferencia'){
      const expires=Date.parse(String(value.expires_at||''));
      const expired=phase==='expired'||(state==='awaiting_payment'&&Number.isFinite(expires)&&expires<=Date.now());
      if(expired)delivery='Reserva vencida';
      if(state==='approved')payment='Transferencia aprobada';
      else if(state==='proof_pending'){
        payment='Comprobante en revisión';
        next='Espera la revisión. No vuelvas a transferir.';
      }else if(state==='late_review'){
        payment='Comprobante recibido fuera de plazo · En revisión';
        next='Espera el resultado. Enviar el comprobante no reactiva la reserva.';
      }else if(state==='late_resolved'){
        payment='Revisión del comprobante finalizada';
        next='No hagas una nueva transferencia. Si tienes dudas sobre el resultado, contacta con el negocio.';
      }else if(phase==='cancelled')payment='Transferencia · Pedido cancelado';
      else if(state==='proof_rejected'){
        payment='Comprobante no aprobado';
        next='Si ya pagaste, envía el comprobante correcto. No hagas un pago nuevo.';
      }else if(expired){
        payment='Plazo de transferencia vencido';
        next='No transfieras. Si ya pagaste, envía el comprobante para revisión.';
      }else if(state==='awaiting_payment'){
        payment='Pendiente de transferencia';
        next=payableTransfer(value)?'Transfiere el total indicado antes del vencimiento y envía el comprobante.':
          'Consulta el detalle antes de transferir. Si no aparecen datos de pago vigentes, no transfieras.';
      }else payment='Transferencia · Verificación no disponible';
    }
    if(phase==='shipped')next='Confirma la recepción solo cuando tengas el pedido.';
    if(phase==='delivered')next=window.apGuestReview?.open?'Si quieres, deja tu opinión en APeople.':'No tienes pasos pendientes para la entrega.';
    const list=el('dl');list.className='ap-gc-order-overview';
    for(const [label,description] of [['Pago',payment],['Entrega',delivery],['Qué sigue',next]]){
      const row=el('div');row.append(el('dt',label),el('dd',description));list.append(row);
    }
    return list;
  }
  function showTransfer(value){
    const ending=value.sale_id.slice(0,8);
    const expires=Date.parse(String(value.expires_at||''));
    const bank=value.payment_method;
    const canPay=payableTransfer(value);
    q('transfer-status').replaceChildren(orderOverview(value));
    renderOrderHelp(value,'transfer');
    q('account').replaceChildren();
    q('bank-note').textContent=canPay?
      'Pedido #'+ending+'. Usa estos datos de pago y adjunta tu comprobante.':
      value.state==='proof_rejected'?'Tu comprobante no fue aprobado. Si ya pagaste, envía el comprobante correcto; no hagas un pago nuevo.':
      'No transfieras. La reserva venció o no hay datos de pago confirmados. Si ya pagaste, adjunta el comprobante para revisión.';
    q('reserved-amount').hidden=!canPay;
    q('reserved-amount').textContent=canPay?'Productos · transfiere exactamente '+money(value.total)+' a AP Accesorios.':'';
    q('reserved-freight').hidden=!canPay;
    q('reserved-freight').textContent=canPay?'Cartago: domicilio gratis. Fuera de Cartago: la transportadora fija el flete y se lo pagas al recibir; no lo sumes a esta transferencia.':'';
    if(canPay){
      for(const [title,value] of [['Medio',bank.name],['Entidad',bank.entity],['Tipo de cuenta',bank.account_type],['Número de cuenta',bank.account_number],['Titular',bank.account_holder],['Instrucciones',bank.instructions]]){
        if(!value)continue;
        const row=el('div');row.append(el('dt',title),el('dd',value));q('account').append(row);
      }
      clearTimeout(expiryTimer);
      expiryTimer=setTimeout(()=>{if(dialog.open&&order?.sale_id===value.sale_id&&stage==='transfer')showTransfer(value);},Math.min(2147480000,Math.max(100,expires-Date.now()+100)));
    }
    q('account').hidden=!canPay;
    q('cancel').hidden=value.state!=='awaiting_payment'||!canPay;
    q('switch-note').hidden=!canPay;
    q('expiry').textContent=canPay?'Paga antes de '+date.format(expires)+'.':'No generes una nueva transferencia para esta reserva.';
  }
  function renderOrderHelp(value,key,keepControls=false){
    const host=q(key+'-help');
    const reference='#'+value.sale_id.slice(0,8);
    const details=el('details');
    details.className='ap-gc-order-help';
    details.open=host.dataset.sale===value.sale_id&&!!host.querySelector('details')?.open;
    host.dataset.sale=value.sale_id;
    details.append(el('summary','Necesito ayuda con este pedido'));
    const phase=orderPhase(value), state=value.state;
    let question,answer;
    if(value.payment_mode==='transferencia'&&['proof_rejected','expired','awaiting_payment'].includes(state)){
      question='Ya pagué y mi pedido sigue pendiente';
      answer=canSendProof(value)&&!['shipped','delivered','cancelled'].includes(phase)?
        'Si ya transferiste, no vuelvas a pagar. Usa el botón «Enviar comprobante» de este pedido para que lo revisen.':
        'Si ya transferiste, no repitas el pago. Conserva tu comprobante y la referencia de este pedido.';
    }else if(['proof_pending','late_review'].includes(state)){
      question='Mi comprobante sigue en revisión';
      answer='No vuelvas a transferir. Consulta el resultado desde Mis pedidos, en la misma pestaña donde compraste.';
    }else{
      question='¿Cómo consulto un cambio?';
      answer='En esta misma pestaña, abre «Mis pedidos» y toca «Actualizar». El enlace privado también muestra el estado, pero no permite cambiar el pedido.';
    }
    const receiptHelp=phase==='shipped'?'Déjalo en camino. Confirma la recepción solo cuando tengas el pedido.':
      phase==='delivered'?'Aquí figura como recibido. Guarda la referencia si necesitas consultar una diferencia con la tienda.':
      'Revisa «Entrega» para ver el último estado, sin hacer otro pedido por el mismo producto.';
    const previous=host.querySelector('details');
    if(keepControls&&previous?.dataset.order===value.sale_id){
      previous.querySelector('[data-gc-help-question]').textContent=question;
      previous.querySelector('[data-gc-help-answer]').textContent=answer;
      previous.querySelector('[data-gc-help-receipt]').textContent=receiptHelp;
      return;
    }
    details.dataset.order=value.sale_id;
    const title=el('h4',question);title.dataset.gcHelpQuestion='';
    const explanation=el('p',answer);explanation.dataset.gcHelpAnswer='';
    const receipt=el('p',receiptHelp);receipt.dataset.gcHelpReceipt='';
    details.append(title,explanation,el('h4','Todavía no recibí mi pedido'),receipt);
    const label=el('label','Referencia del pedido');
    const code=el('input');code.type='text';code.readOnly=true;code.value=reference;code.autocomplete='off';
    label.append(code);
    const copy=el('button','Copiar referencia');copy.className='secondary-btn';copy.type='button';
    const notice=el('p');notice.setAttribute('role','status');
    copy.addEventListener('click',async()=>{
      try{
        await navigator.clipboard.writeText(reference);
        if(details.isConnected)notice.textContent='Referencia copiada.';
      }catch{
        if(!details.isConnected)return;
        code.focus();code.select();notice.textContent='Seleccionamos la referencia para que puedas copiarla.';
      }
    });
    details.append(label,copy,notice);
    const caseHost=el('section');
    const current=epoch,sale=value.sale_id;
    details.append(caseHost);
    window.apGuestSupport?.mount(caseHost,details,async (name,args)=>{
      if(!live(current)||order?.sale_id!==sale||!details.isConnected)throw Error('inactive');
      const api=getApi();
      const session=await getGuestSession(api,current,false);
      if(!session||!live(current)||order?.sale_id!==sale||!details.isConnected)throw Error('inactive');
      return api.rpc(name,{...args,p_sale_id:sale});
    });
    host.replaceChildren(details);
  }
  function displayOrder(value){
    q('order-check').hidden=true;
    clearTimeout(expiryTimer);order=value;proof=null;q('proof').value='';
    for(const {box,clear,section} of trackingBlocks){clear();box.open=section==='done';box.hidden=false;}
    q('account').replaceChildren();q('account').hidden=true;
    if(canSendProof(value)&&!['shipped','delivered','cancelled'].includes(orderPhase(value))){
      q('transfer-progress').replaceChildren(orderProgress(value));
      showTransfer(value);showPart('transfer');return;
    }
    renderDoneStatus(value);
    showPart('done');
  }
  function renderDoneStatus(value,keepControls=false){
    if(!orderSteps.includes(orderPhase(value)))q('order-check').hidden=true;
    order=value;
    const ending=value.sale_id.slice(0,8);
    q('receipt').textContent='Pedido #'+ending+' · '+money(value.total)+'. '+statusText(value)+'.';
    q('detail-status').replaceChildren(orderOverview(value));
    renderOrderHelp(value,'detail',keepControls);
    const post=q('posventa');post.replaceChildren();
    if(value.order_status==='delivered'){
      const current=epoch,sale=value.sale_id;
      window.apGuestInbox?.mountPost(post,value,async(name,args)=>{
        if(!live(current)||order?.sale_id!==sale||!post.isConnected)throw Error('inactive');
        const api=getApi();
        if(!await getGuestSession(api,current,false)||!live(current)||order?.sale_id!==sale)throw Error('inactive');
        return api.rpc(name,{...args,p_sale_id:sale});
      });
    }
    document.dispatchEvent(new Event('ap:guest-activity'));
    q('progress').replaceChildren(orderProgress(value));
    const shipped=value.order_status==='shipped';
    q('receive').hidden=!shipped;
    q('review').hidden=value.order_status!=='delivered'||!window.apGuestReview?.open;
    q('dispatch-note').hidden=!shipped;
  }
  async function submitOrder(event){
    event.preventDefault();
    if(busy||stage!=='payment'||!draft||!q('payment').reportValidity()||!enabled())return;
    method=new FormData(q('payment')).get('mode');
    if(!['contra_entrega','transferencia'].includes(method)||(method==='transferencia'&&!transferEnabled()))return;
    const token=epoch;
    setBusy(true);say('Confirmando disponibilidad y total…');
    try{
      const api=getApi();
      const prior=pendingAttempt();
      const session=await getGuestSession(api,token,!prior);
      if(!live(token))return;
      if(!session)throw Error('session');
      if(prior){
        if(prior.id!==requestId)throw Error('pending');
        const existing=await lookupAttempt(api,prior);
        if(!live(token))return;
        if(existing){resolveAttempt(existing,prior,true);return;}
      }
      rememberAttempt(requestId);
      const referral=new FormData(q('payment')).has('use_referral')&&guestInvite();
      const {data,error}=await api.rpc(referral?'ap_guest_order_create_referred':'ap_guest_order_create',{
        p_request_id:requestId,p_products:items.map(r=>({product_id:r.product_id,quantity:r.quantity})),
        p_delivery:draft.delivery,p_recipient_name:draft.name,p_payment_mode:method,
        p_expected_total:estimated(),p_payment_method_id:null,...(referral?{p_referral:referral}:{})
      });
      if(!live(token))return;
      if(error)throw error;
      const confirmed=normalizeOrder(data);
      if(!confirmed)throw Error('response');
      resolveAttempt(confirmed,{id:requestId,cart:cartSignature(items)},false);
    }catch(e){if(live(token)){
      say(issueMessage(e));q('payment-orders').hidden=false;
    }}
    finally{if(live(token))setBusy(false);}
  }
  async function sendProof(){
    if(busy||stage!=='transfer'||!canSendProof(order))return;
    const file=q('proof').files?.[0];
    if(!file?.size){say('Selecciona una foto del comprobante primero.');return;}
    const token=epoch;
    const sale=order.sale_id;
    setBusy(true);say('Enviando comprobante…');
    try{
      const api=getApi();
      const session=await getGuestSession(api,token,false);
      if(!live(token))return;
      if(!session||!uuid.test(session.user?.id||''))throw Error('session');
      if(!proof||proof.file!==file){
        let prepared;
        try{prepared=await window.apPurchaseProof.prepare(file);}catch(error){
          if(live(token))say(error?.message||'Adjunta una captura del comprobante.');return;
        }
        if(!live(token)||order?.sale_id!==sale)return;
        proof={file,image:prepared.image,path:session.user.id+'/'+crypto.randomUUID()+'.'+prepared.extension,uploaded:false};
      }
      if(!proof.uploaded){
        const {error}=await api.storage.from('comprobantes_compras').upload(proof.path,proof.image,{
          upsert:false,contentType:proof.image.type,cacheControl:'0'
        });
        if(!live(token))return;
        // An interrupted upload can leave this exact randomly named file already on disk.
        if(error&&!['409','Duplicate','ResourceAlreadyExists','KeyAlreadyExists'].includes(String(error.statusCode||error.code||''))&&
          !/already exists|duplicate/i.test(String(error.message||'')))throw Error('upload');
        proof.uploaded=true;
      }
      const confirmedProof=data=>{
        const verified=normalizeOrder(data);
        return verified?.sale_id===sale&&verified.payment_mode==='transferencia'&&
          ['proof_pending','late_review','approved'].includes(verified.state)?verified:null;
      };
      let updated=null;
      try{
        const {data,error}=await api.rpc('ap_guest_attach_proof',{p_sale_id:sale,p_proof_path:proof.path});
        if(!error)updated=confirmedProof(data);
      }catch{}
      if(!live(token)||order?.sale_id!==sale)return;
      if(!updated){
        say('Verificando si quedó registrado el comprobante…');
        const {data,error}=await api.rpc('ap_guest_get_order',{p_sale_id:sale});
        if(!live(token)||order?.sale_id!==sale)return;
        if(!error)updated=confirmedProof(data);
      }
      if(!updated)throw Error('unconfirmed');
      say('');displayOrder(updated);
    }catch(e){
      if(live(token))say(e.message==='session'?'No se pudo recuperar tu sesión. No realices otro pago.':
        'No se pudo confirmar el envío del comprobante. Reintenta con el mismo archivo; no realices otro pago.');
    }finally{if(live(token))setBusy(false);}
  }
  async function updateOrder(action, current=order){
    if(busy||!current||!guestOnly())return;
    const cancelling=action==='ap_guest_cancel_transfer';
    if(cancelling){
      if(current.state!=='awaiting_payment'||!window.confirm('¿Cancelar la reserva? Si ya transferiste, no la canceles: adjunta el comprobante.'))return;
    }else if(current.order_status!=='shipped'||!window.confirm('¿Confirmas que recibiste este pedido?'))return;
    const token=epoch;
    setBusy(true);say(cancelling?'Cancelando la reserva…':'Confirmando la recepción…');
    try{
      const api=getApi();
      const session=await getGuestSession(api,token,false);
      if(!live(token))return;
      if(!session)throw Error('session');
      const {data,error}=await api.rpc(action,{p_sale_id:current.sale_id});
      if(!live(token))return;
      if(error)throw error;
      let result;
      if(cancelling){
        result=normalizeOrder(data);
        if(!result||result.sale_id!==current.sale_id||orderPhase(result)!=='cancelled')throw Error('response');
      }else{
        // The hosted receipt procedure returns true only for a confirmed transition
        // (or an already recorded national receipt). False is not a success.
        if(data!==true)throw Error('receipt');
        try{
          const fresh=await api.rpc('ap_guest_get_order',{p_sale_id:current.sale_id});
          if(!live(token))return;
          if(!fresh.error)result=normalizeOrder(fresh.data);
        }catch{if(!live(token))return;}
        if(!result||result.sale_id!==current.sale_id||result.order_status!=='delivered'){
          result={...current,state:'delivered',order_status:'delivered'};
        }
      }
      say(cancelling?'':'Entrega confirmada. Gracias por tu compra.');
      displayOrder(result);
      renderShipmentNotice([]);scheduleShipmentPoll(600);
    }catch{if(live(token))say(cancelling?'No se pudo cancelar la reserva. Consulta su estado.':'No se pudo confirmar la recepción. Actualiza Mis pedidos para comprobar el estado.');}
    finally{if(live(token))setBusy(false);}
  }
  async function readOrder(r,token){
    if(!live(token)||busy)return;
    setBusy(true);say('Cargando pedido…');
    try{
      const {data,error}=await getApi().rpc('ap_guest_get_order',{p_sale_id:r.sale_id});
      if(!live(token))return;
      if(error)throw error;
      const details=normalizeOrder(data);
      if(!details||details.sale_id!==r.sale_id)throw Error('invalid');
      say('');displayOrder(details);
      guestOrderMicro?.observe(details.sale_id,details.order_status);
      if(!q('receive').hidden)q('receive').focus({preventScroll:true});
      window.apOrderMicro?.expand(q(stage));
    }catch{if(live(token))say('No se pudo cargar este pedido.');}
    finally{if(live(token))setBusy(false);}
  }
  async function inboxRpc(name,args){
    if(!guestOnly()||!enabled()||!['ap_guest_inbox','ap_guest_inbox_seen'].includes(name))return {unavailable:true};
    if(!client){try{if(!sessionStorage.getItem(guestStorageKey))return {unavailable:true};}catch{return {unavailable:true};}}
    const api=getApi(), saved=await api.auth.getSession();
    if(!guestOnly())return {unavailable:true};
    if(saved.error)throw saved.error;
    if(!hasGuestRole(saved.data?.session))return {unavailable:true};
    return api.rpc(name,args);
  }
  async function openNoticeOrder(sale,action,opener){
    if(!guestOnly()||!enabled()||busy||dialog.open||!uuid.test(sale))return;
    opening=opener;
    dialog.showModal();showPart('history');clearHistory();
    const token=epoch;
    try{
      if(!await getGuestSession(getApi(),token,false)||!live(token)){
        if(live(token))say(emptyGuestOrders);return;
      }
      await readOrder({sale_id:sale},token);
      if(!live(token)||order?.sale_id!==sale)return;
      if(action==='review')openReview(order,q('review'));
      if(action==='post'){
        const target=q('posventa').querySelector('details');
        if(target){target.open=true;target.scrollIntoView({block:'nearest'});target.querySelector('summary')?.focus({preventScroll:true});}
        else{
          const help=q('detail-help').querySelector('details');
          if(help){help.open=true;help.scrollIntoView({block:'nearest'});}
        }
      }
    }catch{if(live(token))say('No pudimos abrir este pedido. Consulta Mis pedidos para reintentar.');}
  }
  function openReview(current,opener){
    if(busy||!guestOnly()||current?.order_status!=='delivered'||!window.apGuestReview?.open)return;
    window.apGuestReview.open({api:getApi(),saleId:current.sale_id,opener});
  }
  function historyCard(r,token){
    const card=el('article');
    card.className='customer-order-card ap-gc-order-card';
    const title=el('h4','Pedido #'+r.sale_id.slice(0,8));
    card.append(title);
    const stamp=Date.parse(String(r.created_at||''));
    if(Number.isFinite(stamp))card.append(el('p','Fecha: '+date.format(stamp)));
    const status=el('p','Estado: '+statusText(r));
    status.className='customer-order-status';
    const total=el('strong','Total: '+money(r.total));
    const actions=el('div');
    actions.className='ap-gc-actions';
    const button=(label,task,kind)=>{
      const b=el('button',label);
      b.type='button';b.className=kind;b.dataset.gcOrderAction='';
      b.addEventListener('click',task);actions.append(b);
    };
    card.append(status,orderOverview(r),orderProgress(r),total);
    if(r.order_status==='shipped'){
      const note=el('p',dispatchNote);
      note.className='ap-gc-dispatch-note';
      card.append(note);
      button('Confirmar recepción',()=>void updateOrder('ap_guest_confirm_receipt',r),'primary-btn');
    }
    if(r.order_status==='delivered'&&window.apGuestReview?.open){
      button('Opinar en APeople',event=>openReview(r,event.currentTarget),'primary-btn');
    }
    if(canSendProof(r)&&!['shipped','delivered','cancelled'].includes(orderPhase(r)))
      button('Adjuntar comprobante',()=>void readOrder(r,token),'primary-btn');
    button('Ver pedido #'+r.sale_id.slice(0,8),()=>void readOrder(r,token),'secondary-btn');
    card.append(actions);
    return card;
  }
  function paintHistory(orders,token){
    const list=q('order-list'), kept=new Set(orders.map(row=>row.sale_id));
    for(const [key,entry] of historyCards){
      if(!kept.has(key)){entry.node.remove();historyCards.delete(key);}
    }
    for(const [index,row] of orders.entries()){
      const key=row.sale_id;
      const stamp=JSON.stringify([row.state,row.order_status,row.payment_mode,row.total,row.created_at,
        row.expires_at,!!payableTransfer(row)]);
      const prior=historyCards.get(key);
      const changed=guestOrderMicro?.observe(key,row.order_status);
      const pulse=changed&&window.apOrderMicro?.visible(prior?.node?.querySelector('.customer-order-status'));
      let node=prior?.node;
      if(prior?.stamp!==stamp){
        const active=node?.contains(document.activeElement)?document.activeElement:null;
        node=historyCard(row,token);
        node.querySelector('h4').tabIndex=-1;
        if(prior)prior.node.replaceWith(node);
        historyCards.set(key,{stamp,node});
        if(active){
          const replacement=[...node.querySelectorAll('button')].find(b=>b.textContent===active.textContent);
          (replacement||node.querySelector('h4')).focus({preventScroll:true});
        }
      }
      if(list.children[index]!==node)list.insertBefore(node,list.children[index]||null);
      if(pulse)window.apOrderMicro?.pulse(node.querySelector('.customer-order-status'));
    }
  }
  const emptyGuestOrders='No vemos pedidos en esta pestaña. Si compraste en otra, abre el enlace privado desde el mensaje o la nota donde lo guardaste. Si no lo encuentras, conserva la referencia o el comprobante para pedir ayuda a AP Accesorios. No repitas el pedido ni el pago sin comprobar qué pasó con el primero.';
  async function openOrders(){
    if(!guestOnly()||busy)return;
    if(!dialog.open){opening=document.activeElement;dialog.showModal();}
    if(!enabled()){showPart('history');say('No se pudieron abrir tus pedidos. Actualiza la app en esta misma pestaña y vuelve a intentar.');return;}
    const token=epoch;
    clearTimeout(expiryTimer);q('account').replaceChildren();q('account').hidden=true;
    if(stage!=='history')showPart('history');
    setBusy(true);say('Consultando tus pedidos sin cuenta…');
    try{
      const api=getApi();
      const session=await getGuestSession(api,token,false);
      if(!live(token))return;
      if(!session){clearHistory();say(emptyGuestOrders);return;}
      const attempt=pendingAttempt();
      if(attempt){
        const found=await lookupAttempt(api,attempt).catch(()=>null);
        if(!live(token))return;
        if(found){resolveAttempt(found,attempt,true);return;}
      }
      const {data,error}=await api.rpc('ap_guest_orders');
      if(!live(token))return;
      if(error)throw error;
      const orders=normalizeOrders(data);
      paintHistory(orders,token);
      historyLoadError=false;
      observeOrders(orders);
      say(orders.length?'':emptyGuestOrders);
    }catch{if(live(token)){historyLoadError=true;say(historyError);}}
    finally{if(live(token))setBusy(false);}
  }
  q('local').addEventListener('click',()=>{
    const city=q('delivery').querySelector('input[name=city]');
    city.value=localCityText;
    city.focus({preventScroll:true});
  });
  q('payment').addEventListener('change',event=>{
    if(event.target.name==='mode'){
      const transfer=event.target.value==='transferencia';
      q('wire-note').hidden=!transfer;
      q('submit').textContent=transfer?'Reservar para transferir':'Confirmar pedido';
    }
  });
  q('retry-recovery').addEventListener('click',()=>{if(!busy)void recoverBeforeCheckout();});
  q('delivery').addEventListener('submit',advance);
  q('payment').addEventListener('submit',submitOrder);
  q('send-proof').addEventListener('click',()=>void sendProof());
  q('cancel').addEventListener('click',()=>void updateOrder('ap_guest_cancel_transfer'));
  q('receive').addEventListener('click',()=>void updateOrder('ap_guest_confirm_receipt'));
  q('review').addEventListener('click',event=>openReview(order,event.currentTarget));
  q('choose-proof').addEventListener('click',()=>{
    if(stage==='transfer'&&!busy&&canSendProof(order))q('proof').click();
  });
  q('proof').addEventListener('change',()=>{
    proof=null;
    if(q('proof').files?.length){say('Foto seleccionada. Toca Enviar comprobante.');q('send-proof').scrollIntoView({block:'nearest'});}
  });
  q('close').addEventListener('click',()=>{if(!busy)dialog.close();});
  q('back').addEventListener('click',()=>{if(!busy){dialog.close();window.apPublicCatalog?.showCart();}});
  q('edit').addEventListener('click',()=>{if(!busy){say('');showPart('summary','delivery');}});
  q('correct-city').addEventListener('click',()=>{
    if(busy)return;
    say('');
    showPart('summary','delivery');
    q('delivery').querySelector('input[name=city]')?.focus();
  });
  q('credit').addEventListener('click',()=>{
    if(busy)return;
    dialog.close();
    document.querySelector('#apPublicCart')?.close?.();
    document.querySelector('#showRegisterBtn')?.click();
  });
  dialog.querySelectorAll('[data-gc-orders]').forEach(b=>b.addEventListener('click',()=>void openOrders()));
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  dialog.addEventListener('close',()=>{
    ++epoch;clearTimeout(expiryTimer);setBusy(false);items=[];draft=null;order=null;method='';requestId=null;proof=null;
    for(const {box,clear} of trackingBlocks){clear();box.open=false;box.hidden=true;}
    q('delivery').reset();q('payment').reset();q('proof').value='';
    q('status').textContent='';q('posventa').replaceChildren();clearHistory();q('account').replaceChildren();q('items').replaceChildren();
    q('progress').replaceChildren();q('transfer-progress').replaceChildren();q('order-check').hidden=true;
    for(const part of ['detail','transfer']){const help=q(part+'-help');help.replaceChildren();delete help.dataset.sale;}
    q('challenge').replaceChildren();
    if(opening?.isConnected&&guestOnly())opening.focus({preventScroll:true});
    opening=null;
  });
  const guestScope=new MutationObserver(()=>{
    if(!guestOnly()){
      ++watchEpoch;
      if(dialog.open){++epoch;dialog.close();}
      renderShipmentNotice([]);
    }
    scheduleShipmentPoll(1200);
  });
  guestScope.observe(login,{attributes:true,attributeFilter:['hidden']});
  if(home)guestScope.observe(home,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('ap:guest-checkout',event=>start(event.detail?.items||window.apPublicCatalog?.getCart(),event.detail?.opener));
  document.addEventListener('ap:guest-orders',()=>void openOrders());
  function goBack(){
    if(!guestOnly()||!dialog.open||busy)return;
    if(stage==='payment'){q('edit').click();return;}
    if(stage==='delivery'||stage==='summary'){q('back').click();return;}
    if(['done','transfer'].includes(stage)){void openOrders();return;}
    dialog.close();
  }
  window.apGuestCheckout={openOrders,inboxRpc,openNoticeOrder,goBack};
  if(enabled())window.apPublicCatalog?.enableCheckout();
  scheduleShipmentPoll(1200);
})();
