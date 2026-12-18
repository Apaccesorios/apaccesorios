(() => {
  'use strict';
  const login=document.querySelector('#loginSection');
  if(!login)return;
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const types={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  const cop=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0,maximumFractionDigits:2});
  const date=new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'});
  const localCities=new Set(['cartago','cartago valle','cartago valle del cauca','cartago colombia','cartago valle del cauca colombia']);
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
        <label>Ciudad<input name="city" autocomplete="shipping address-level2" minlength="2" maxlength="100" required></label>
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
      <p class="muted" data-gc-shipping></p>
      <label class="ap-gc-mode" data-gc-cod><input type="radio" name="mode" value="contra_entrega" required>Pago contra entrega</label>
      <label class="ap-gc-mode" data-gc-wire><input type="radio" name="mode" value="transferencia" required>Transferencia o consignación</label>
      <p class="muted">No transfieras todavía. Si corresponde, te mostraremos el monto y los datos de pago después de reservar tu pedido.</p>
      <div data-gc-challenge></div>
      <div class="ap-gc-actions">
        <button class="primary-btn" type="submit" data-gc-submit>Confirmar pedido</button>
        <button class="secondary-btn" type="button" data-gc-edit>Editar entrega</button>
      </div>
    </form>
    <section data-gc-transfer hidden>
      <h3>Transferencia del pedido</h3>
      <p data-gc-bank-note></p>
      <dl data-gc-account></dl>
      <p class="muted" data-gc-expiry></p>
      <label>Foto del comprobante<input type="file" data-gc-proof accept="image/jpeg,image/png,image/webp"></label>
      <p class="muted">JPG, PNG o WEBP, máximo 5 MB.</p>
      <div class="ap-gc-actions">
        <button class="primary-btn" type="button" data-gc-send-proof>Enviar comprobante</button>
        <button class="secondary-btn" type="button" data-gc-cancel>Cancelar reserva</button>
        <button class="secondary-btn" type="button" data-gc-orders>Ver mis pedidos</button>
      </div>
    </section>
    <section data-gc-done hidden>
      <h3>Pedido registrado</h3><p data-gc-receipt></p>
      <p class="muted">Para ver si está en preparación, en camino o entregado, abre Mis pedidos en esta misma pestaña. No cierres la pestaña si necesitas seguir el pedido.</p>
      <div class="ap-gc-actions">
        <button class="primary-btn" type="button" data-gc-receive hidden>Confirmar recepción</button>
        <button class="secondary-btn" type="button" data-gc-orders>Ver mis pedidos</button>
      </div>
    </section>
    <section data-gc-history hidden aria-label="Mis pedidos sin cuenta">
      <h3>Mis pedidos sin cuenta</h3>
      <p class="muted">Solo puedes ver los pedidos de esta pestaña. Aquí puedes volver a consultar su estado; no se envían avisos automáticos.</p>
      <div data-gc-order-list></div>
    </section>
    <div class="ap-gc-actions">
      <button class="secondary-btn" type="button" data-gc-credit>Crear cuenta para solicitar crédito</button>
    </div>
  </div>`;
  document.body.append(dialog);
  const q=k=>dialog.querySelector('[data-gc-'+k+']');
  const sections=['summary','delivery','payment','transfer','done','history'];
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
  const el=(tag,t)=>{const n=document.createElement(tag);if(t!=null)n.textContent=t;return n;};
  const money=n=>cop.format(Number(n));
  const clean=s=>String(s??'').trim().replace(/\s+/g,' ');
  const showPart=(...visible)=>{
    for(const name of sections)q(name).hidden=!visible.includes(name);
    stage=visible.at(-1)||'';
    q('credit').hidden=!['delivery','payment',''].includes(stage);
    dialog.scrollTop=0;
  };
  function setBusy(value){
    busy=value;
    for(const selector of ['close','back','edit','submit','send-proof','proof','credit','cancel','receive'])q(selector).disabled=value;
    for(const b of dialog.querySelectorAll('[data-gc-orders]'))b.disabled=value;
    q('delivery').querySelector('button[type=submit]').disabled=value;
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
      auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,storage:guestSessionStorage,storageKey:'ap-guest-checkout-auth-v1'}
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
    if(!items||!Number.isFinite(estimated())||estimated()<=0||estimated()>1000000000){
      items=[];showPart();say('Revisa tu carrito. No se pudo preparar el pedido.');return false;
    }
    q('items').replaceChildren(...items.map(r=>{
      const li=el('li');li.append(el('span',r.quantity+' × '+r.name),el('strong',money(r.quantity*r.unit/100)));return li;
    }));
    q('total').textContent='Total estimado: '+money(estimated());
    q('estimate').textContent='El total de productos se confirma antes de pagar.';
    requestId=crypto.randomUUID();
    showPart('summary','delivery');
    q('delivery').querySelector('input[name=name]').focus();
    return true;
  }
  function advance(e){
    e.preventDefault();
    if(busy||stage!=='delivery'||!q('delivery').reportValidity())return;
    const data=new FormData(q('delivery'));
    const name=clean(data.get('name')),phone=clean(data.get('phone')),city=clean(data.get('city'));
    const address=clean(data.get('address')),barrio=clean(data.get('barrio'));
    if(!name||!city||!address||!barrio||!/^\+?[0-9 ()+.-]+$/.test(phone)||phone.replace(/\D/g,'').length<7||phone.replace(/\D/g,'').length>15){
      say('Revisa el nombre, teléfono y dirección de entrega.');return;
    }
    draft={name,delivery:{city,address,barrio,phone,reference:clean(data.get('reference'))||null,instructions:clean(data.get('instructions'))||null}};
    const local=localCities.has(city.toLowerCase().replace(/[^a-z]+/g,' ').trim());
    const cod=q('cod').querySelector('input');
    q('payment').reset();q('cod').hidden=!local;cod.disabled=!local;
    q('referral').hidden=!guestInvite();
    q('wire').hidden=!transferEnabled();q('wire').querySelector('input').disabled=!transferEnabled();
    if(!local&&!transferEnabled()){
      say('La compra sin cuenta fuera de Cartago no está habilitada todavía. No realices pagos.');return;
    }
    q('shipping').textContent=local?'Contra entrega disponible en Cartago. Si eliges transferencia, espera las instrucciones.':
      'Fuera de Cartago, paga los productos por transferencia. El flete se paga aparte a la transportadora al recibir.';
    say(''); showPart('summary','payment');
    q('payment').querySelector('input:not([disabled])')?.focus();
  }
  function issueMessage(error){
    const code=String(error?.code||''),value=String(error?.message||'').toLowerCase();
    if(value==='captcha')return 'Completa la verificación para continuar. No debes pagar todavía.';
    if(value==='session')return 'No se pudo verificar la sesión de compra. No realices pagos; vuelve a intentar.';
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
  const stateLabels={pending:'Recibido',awaiting_payment:'Pendiente de transferencia',proof_pending:'Comprobante en revisión',
    proof_rejected:'Comprobante no aprobado',approved:'Pago aprobado',late_review:'Comprobante en revisión',
    late_resolved:'Revisión del comprobante finalizada',confirmed:'Confirmado',preparing:'En preparación',shipped:'En camino',
    delivered:'Entregado',cancelled:'Cancelado',expired:'Reserva vencida'};
  const canSendProof=value=>value?.payment_mode==='transferencia'&&['awaiting_payment','proof_rejected','expired'].includes(value?.state);
  function showTransfer(value){
    const ending=value.sale_id.slice(0,8);
    const expires=Date.parse(String(value.expires_at||''));
    const bank=value.payment_method;
    const canPay=value.state==='awaiting_payment'&&Number.isFinite(expires)&&expires>Date.now()&&bank&&
      typeof bank.account_number==='string'&&bank.account_number.trim()&&
      typeof bank.account_holder==='string'&&bank.account_holder.trim();
    q('account').replaceChildren();
    q('bank-note').textContent=canPay?
      'Pedido #'+ending+'. Transfiere exactamente '+money(value.total)+' a estos datos y adjunta el comprobante.':
      value.state==='proof_rejected'?'Tu comprobante no fue aprobado. Si ya pagaste, envía el comprobante correcto; no hagas un pago nuevo.':
      'No transfieras. La reserva venció o no hay datos de pago confirmados. Si ya pagaste, adjunta el comprobante para revisión.';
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
    q('expiry').textContent=canPay?'Paga antes de '+date.format(expires)+'. Fuera de Cartago, el flete se paga aparte.':'No generes una nueva transferencia para esta reserva.';
  }
  function displayOrder(value){
    clearTimeout(expiryTimer);order=value;proof=null;q('proof').value='';
    q('account').replaceChildren();q('account').hidden=true;
    const ending=value.sale_id.slice(0,8);
    if(canSendProof(value)){showTransfer(value);showPart('transfer');return;}
    const state=value.order_status&&value.order_status!=='pending'?value.order_status:value.state;
    q('receipt').textContent='Pedido #'+ending+' · '+money(value.total)+'. '+(stateLabels[state]||'Consulta su estado aquí.')+'.';
    q('receive').hidden=value.order_status!=='shipped';
    showPart('done');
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
      const session=await getGuestSession(api,token,true);
      if(!session||!live(token))return;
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
      // Clear only the purchased cart after a confirmed server response.
      try{window.apPublicCatalog?.clearCart();}catch{/* The order is already recorded. */}
      draft=null;q('delivery').reset();
      say('');displayOrder(confirmed);
    }catch(e){if(live(token))say(issueMessage(e));}
    finally{if(live(token))setBusy(false);}
  }
  async function sendProof(){
    if(busy||stage!=='transfer'||!canSendProof(order))return;
    const file=q('proof').files?.[0];
    if(!file||!types[file.type]||file.size<=0||file.size>5*1024*1024){
      say('Selecciona una imagen JPG, PNG o WEBP de hasta 5 MB.');return;
    }
    const token=epoch;
    const sale=order.sale_id;
    setBusy(true);say('Enviando comprobante…');
    try{
      const api=getApi();
      const session=await getGuestSession(api,token,false);
      if(!live(token))return;
      if(!session||!uuid.test(session.user?.id||''))throw Error('session');
      if(!proof||proof.file!==file)proof={
        file,path:session.user.id+'/'+crypto.randomUUID()+'.'+types[file.type],uploaded:false
      };
      if(!proof.uploaded){
        const {error}=await api.storage.from('comprobantes_compras').upload(proof.path,file,{
          upsert:false,contentType:file.type,cacheControl:'0'
        });
        if(!live(token))return;
        // An interrupted upload can leave this exact randomly named file already on disk.
        if(error&&!['409','Duplicate','ResourceAlreadyExists','KeyAlreadyExists'].includes(String(error.statusCode||error.code||''))&&
          !/already exists|duplicate/i.test(String(error.message||'')))throw Error('upload');
        proof.uploaded=true;
      }
      const {data,error}=await api.rpc('ap_guest_attach_proof',{p_sale_id:sale,p_proof_path:proof.path});
      if(!live(token))return;
      if(error)throw error;
      const updated=normalizeOrder(data);
      if(updated&&!canSendProof(updated)){say('');displayOrder(updated);}
      else{
        say('');
        displayOrder({...order,state:data?.state==='late_review'?'late_review':'proof_pending'});
      }
    }catch(e){
      if(live(token))say(e.message==='session'?'No se pudo recuperar tu sesión. No realices otro pago.':
        'No se pudo confirmar el envío del comprobante. Reintenta con el mismo archivo; no realices otro pago.');
    }finally{if(live(token))setBusy(false);}
  }
  async function updateOrder(action){
    if(busy||!order||!guestOnly())return;
    const cancelling=action==='ap_guest_cancel_transfer';
    if(cancelling){
      if(order.state!=='awaiting_payment'||!window.confirm('¿Cancelar la reserva? Si ya transferiste, no la canceles: adjunta el comprobante.'))return;
    }else if(order.order_status!=='shipped'||!window.confirm('¿Confirmas que recibiste este pedido?'))return;
    const token=epoch;
    setBusy(true);say(cancelling?'Cancelando la reserva…':'Confirmando la recepción…');
    try{
      const api=getApi();
      if(!await getGuestSession(api,token,false)||!live(token))return;
      const {data,error}=await api.rpc(action,{p_sale_id:order.sale_id});
      if(!live(token))return;
      if(error)throw error;
      const result=normalizeOrder(data);
      say('');displayOrder(result||{...order,state:cancelling?'cancelled':'delivered',order_status:cancelling?'cancelled':'delivered'});
    }catch{if(live(token))say(cancelling?'No se pudo cancelar la reserva. Consulta su estado.':'No se pudo confirmar la recepción. Consulta su estado.');}
    finally{if(live(token))setBusy(false);}
  }
  async function openOrders(){
    if(!guestOnly()||busy)return;
    if(!dialog.open){opening=document.activeElement;dialog.showModal();}
    if(!enabled()){showPart('history');say('No se pudieron abrir tus pedidos. Actualiza la app en esta misma pestaña y vuelve a intentar.');return;}
    const token=epoch;
    clearTimeout(expiryTimer);q('account').replaceChildren();q('account').hidden=true;
    showPart('history');setBusy(true);say('Consultando tus pedidos sin cuenta…');
    const list=q('order-list');list.replaceChildren();
    try{
      const api=getApi();
      const session=await getGuestSession(api,token,false);
      if(!live(token))return;
      if(!session){say('No hay pedidos sin cuenta en esta pestaña.');return;}
      const {data,error}=await api.rpc('ap_guest_orders');
      if(!live(token))return;
      if(error)throw error;
      const orders=(Array.isArray(data)?data:data?.orders||[]).map(normalizeOrder).filter(Boolean);
      for(const r of orders){
        const b=el('button','Pedido #'+r.sale_id.slice(0,8)+' · '+money(r.total)+' · '+(stateLabels[r.state]||'Ver estado'));
        b.type='button';b.className='secondary-btn';
        b.addEventListener('click',async()=>{
          if(!live(token)||busy)return;
          setBusy(true);say('Cargando pedido…');
          try{
            const {data,error}=await api.rpc('ap_guest_get_order',{p_sale_id:r.sale_id});
            if(!live(token))return;
            if(error)throw error;
            const details=normalizeOrder(data);
            if(!details)throw Error('invalid');
            say('');displayOrder(details);
          }catch{if(live(token))say('No se pudo cargar este pedido.');}
          finally{if(live(token))setBusy(false);}
        });
        list.append(b);
      }
      say(orders.length?'':'No hay pedidos sin cuenta en esta pestaña.');
    }catch{if(live(token))say('No se pudieron consultar tus pedidos sin cuenta.');}
    finally{if(live(token))setBusy(false);}
  }
  q('delivery').addEventListener('submit',advance);
  q('payment').addEventListener('submit',submitOrder);
  q('send-proof').addEventListener('click',()=>void sendProof());
  q('cancel').addEventListener('click',()=>void updateOrder('ap_guest_cancel_transfer'));
  q('receive').addEventListener('click',()=>void updateOrder('ap_guest_confirm_receipt'));
  q('proof').addEventListener('change',()=>{proof=null;});
  q('close').addEventListener('click',()=>{if(!busy)dialog.close();});
  q('back').addEventListener('click',()=>{if(!busy){dialog.close();window.apPublicCatalog?.showCart();}});
  q('edit').addEventListener('click',()=>{if(!busy){say('');showPart('summary','delivery');}});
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
    q('delivery').reset();q('payment').reset();q('proof').value='';
    q('status').textContent='';q('order-list').replaceChildren();q('account').replaceChildren();q('items').replaceChildren();
    q('challenge').replaceChildren();
    if(opening?.isConnected&&guestOnly())opening.focus({preventScroll:true});
    opening=null;
  });
  const guestScope=new MutationObserver(()=>{if(!guestOnly()&&dialog.open){++epoch;dialog.close();}});
  guestScope.observe(login,{attributes:true,attributeFilter:['hidden']});
  if(home)guestScope.observe(home,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('ap:guest-checkout',event=>start(event.detail?.items||window.apPublicCatalog?.getCart(),event.detail?.opener));
  document.addEventListener('ap:guest-orders',()=>void openOrders());
  window.apGuestCheckout={openOrders};
  if(enabled())window.apPublicCatalog?.enableCheckout();
})();
