(() => {
  'use strict';
  if (typeof supabaseClient === 'undefined') return;
  const api = supabaseClient;
  const admin = document.querySelector('#adminSection');
  const customer = document.querySelector('#customerSection');
  if (!admin || !customer) return;
  const icon = '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 30v-5a19 19 0 0 1 38 0v5"/><rect x="9" y="28" width="8" height="13" rx="3"/><rect x="47" y="28" width="8" height="13" rx="3"/><path d="M23 28a9 9 0 0 1 18 0v7a9 9 0 0 1-18 0zM49 41c-1 5-4 7-10 7h-3M18 57c2-5 7-8 13-8h2c6 0 11 3 13 8"/></svg>';
  const fab = document.createElement('button');
  fab.type='button'; fab.id='apSupportFab'; fab.hidden=true;
  fab.setAttribute('aria-label','Abrir servicio al cliente');
  fab.setAttribute('aria-haspopup','dialog');
  fab.innerHTML=icon+'<span class="aps-count" hidden></span>';
  const badge=fab.querySelector('.aps-count');
  const more=document.querySelector('#adminMoreView .more-grid');
  const moreButton=document.createElement('button');
  moreButton.type='button'; moreButton.className='more-card';
  moreButton.setAttribute('aria-haspopup','dialog');
  moreButton.innerHTML='<span class="more-icon" aria-hidden="true">'+icon+'</span><b>Servicio al cliente</b><small>Conversaciones que necesitan un asesor</small><em>Abrir soporte</em>';
  more?.prepend(moreButton);
  const drawer=document.createElement('dialog');
  drawer.id='apSupport'; drawer.setAttribute('aria-labelledby','apsTitle');
  drawer.innerHTML=`<div class="aps-sheet">
    <header class="aps-heading">
      <button class="aps-control" type="button" data-aps-back aria-label="Volver a conversaciones" hidden>‹</button>
      <span class="aps-avatar">${icon}</span>
      <div class="aps-titles"><h2 id="apsTitle">Ayuda AP</h2><p data-aps-status></p></div>
      <button class="aps-control aps-close" type="button" data-aps-close aria-label="Cerrar servicio al cliente" autofocus>✕</button>
    </header>
    <p class="aps-error" data-aps-error role="status" hidden></p>
    <div class="aps-log" data-aps-log role="log" aria-label="Conversación" tabindex="0"></div>
    <footer class="aps-compose">
      <button class="aps-action" type="button" data-aps-escalate hidden>Hablar con un asesor</button>
      <button class="aps-action" type="button" data-aps-resolve hidden>Marcar como resuelto</button>
      <button class="aps-choice aps-menu-shortcut" type="button" data-aps-menu hidden>Ver opciones</button>
      <form data-aps-form>
        <textarea data-aps-input aria-label="Escribe un mensaje" placeholder="Escribe un mensaje…" maxlength="800" rows="1" enterkeyhint="enter" autocomplete="off"></textarea>
        <button class="aps-send" type="button" aria-label="Enviar mensaje"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4zM22 2 11 13"/></svg></button>
      </form>
    </footer>
  </div>`;
  document.body.append(fab,drawer);
  const q=x=>drawer.querySelector('[data-aps-'+x+']');
  const title=drawer.querySelector('h2'), status=q('status'), log=q('log'), alert=q('error');
  const form=q('form'), input=q('input'), send=form.querySelector('button'), back=q('back');
  const escalate=q('escalate'), resolve=q('resolve'), menu=q('menu');
  const stateName={pending:'Esperando asesor',active:'Conversación con el equipo AP',resolved:'Conversación resuelta',self_service:'Asistente virtual'};
  const fresh=()=>({thread_id:null,chat_start_id:0,status:'self_service',offer:false,messages:[],guide:null});
  const quickQuestions=[
    ['Mi próxima cuota','¿Cuándo vence mi próxima cuota?'],
    ['Cuánto debo','¿Cuánto debo en total?'],
    ['Ponerme al día','¿Cuánto debo pagar hoy para quedar al día?'],
    ['Dónde va mi pedido','¿Dónde está mi pedido?'],
    ['Cómo pagar','¿Cómo pago y envío mi comprobante?']
  ];
  function contextualQuestions(){
    if(document.querySelector('#customerOrdersView:not([hidden])'))return [
      quickQuestions[3],quickQuestions[4],
      ['No recibí mi pedido','Mi pedido no me llegó']
    ];
    if(document.querySelector('#customerCreditsView:not([hidden])'))return quickQuestions.slice(0,3);
    if(document.querySelector('#customerAPeopleView:not([hidden])'))return [
      ['Publicar una reseña','¿Cómo publico mi reseña en APeople?'],
      ['Cambiar mis datos','¿Cómo cambio mi teléfono, mi correo o mi dirección en la app?']
    ];
    return quickQuestions;
  }
  function addQuickQuestions(parent){
    const chips=element('div','aps-choices');
    chips.setAttribute('role','group');
    chips.setAttribute('aria-label','Preguntas rápidas');
    for(const [label,question] of contextualQuestions()){
      const b=element('button','aps-choice',label);
      b.type='button'; b.disabled=busy||!ready;
      b.addEventListener('click',()=>submitText(question,true));
      chips.append(b);
    }
    parent.append(chips);
  }
  const usableOption=item=>Number.isInteger(item?.number)&&item.number>=0&&item.number<=9&&typeof item.label==='string';
  function guidedDisplay(text,options){
    if(!Array.isArray(options)||!options.some(usableOption))return text;
    const exact=new Set(options.filter(usableOption).map(o=>o.number+'. '+o.label.trim()));
    return text.split('\n').filter(line=>!exact.has(line.trim())&&line.trim()!=='Responde con el número de tu opción.').join('\n').trim();
  }

  function addMenuChoices(parent, options){
    if(!Array.isArray(options)||!options.length)return;
    const chips=element('div','aps-choices aps-number-choices');
    chips.setAttribute('role','group');
    chips.setAttribute('aria-label','Respuestas del menú');
    for(const item of options){
      if(!usableOption(item))continue;
      const option=element('button','aps-choice',item.label);
      option.type='button';
      option.disabled=busy||!ready;
      option.addEventListener('click',()=>submitText(String(item.number),true));
      chips.append(option);
    }
    if(chips.childElementCount)parent.append(chips);
  }

  let role=null, uid=null, epoch=0, serial=0, unread=0;
  let thread=null, selectedName='', inbox=[], snapshot=fresh(), busy=false, ready=false, loading=false, lastPaint='', timer=null, lastOp=null, opener=null;
  const drafts=new Map();
  const clock=new Intl.DateTimeFormat('es-CO',{hour:'2-digit',minute:'2-digit',timeZone:'America/Bogota'});
  function roleVisible(){return !admin.hidden?'admin':!customer.hidden?'customer':null}
  function same(e,r){return epoch===e && role===r && roleVisible()===r}
  async function assertSession(e,r){
    const out=await api.auth.getSession();
    const id=out.data?.session?.user?.id;
    if (!id || !same(e,r) || (uid && uid!==id)) throw Error('session');
    uid=id;
  }
  function warn(message=''){alert.textContent=message;alert.hidden=!message}
  function draftKey(){return role==='admin'?thread||'':'customer'}
  function rememberDraft(){const k=draftKey();if(k)drafts.set(k,input.value)}
  function fitDraft(){
    input.style.height='auto';
    if(input.clientWidth)input.style.height=Math.max(44,Math.min(116,input.scrollHeight+2))+'px';
  }
  function setDraft(){input.value=drafts.get(draftKey())||'';fitDraft()}
  function sizeNav(){
    const nav=document.querySelector(role==='admin'?'#adminBottomNav':'.customer-bottom-nav');
    const height=nav?.getBoundingClientRect().height||0;
    const navHeight=height?Math.ceil(height)+'px':'calc(66px + env(safe-area-inset-bottom))';
    fab.style.setProperty('--aps-nav-height',navHeight);
    const appStyle=document.documentElement.style;
    if(role==='customer')appStyle.setProperty('--ap-customer-nav-height',navHeight);
    else appStyle.removeProperty('--ap-customer-nav-height');
  }
  function showBadge(n){
    unread=n;badge.hidden=!n;badge.textContent=n>99?'99+':String(n);
    fab.setAttribute('aria-label',role==='admin'?'Abrir servicio al cliente'+(n?', '+n+' pendientes':''):'Abrir servicio al cliente');
    const label=moreButton.querySelector('em');
    if(label)label.textContent=n?n+(n===1?' pendiente':' pendientes'):'Abrir soporte';
  }
  function clearRole(next){
    epoch++;serial++;uid=null;role=next;thread=null;selectedName='';inbox=[];
    snapshot=fresh();busy=false;ready=false;loading=false;lastPaint='';lastOp=null;drafts.clear();
    input.value='';log.replaceChildren();warn();showBadge(0);
    if(drawer.open){opener=null;drawer.close()}
    fab.hidden=!next;sizeNav();
    if(next==='admin')void refresh();
  }
  function syncRole(){const next=roleVisible();if(role!==next)clearRole(next)}
  for(const el of [admin,customer])new MutationObserver(syncRole).observe(el,{attributes:true,attributeFilter:['hidden']});
  api.auth.onAuthStateChange?.((evt)=>{
    if(evt==='SIGNED_OUT')clearRole(null);
  });
  if(typeof ResizeObserver!=='undefined'){
    const ro=new ResizeObserver(sizeNav);
    for(const el of document.querySelectorAll('#adminBottomNav,.customer-bottom-nav'))ro.observe(el,{box:'border-box'});
  }
  window.addEventListener('resize',sizeNav,{passive:true});
  function element(tag,cls,text){
    const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node
  }
  function render(force=false){
    const list=role==='admin'&&!thread;
    const closed=role==='admin'&&snapshot.status==='resolved';
    const selfHelp=role==='customer'&&(snapshot.status==='self_service'||snapshot.status==='resolved');
    const guide=selfHelp&&!snapshot.offer ? snapshot.guide : null;
    title.textContent=list?'Chats de soporte':role==='admin'?selectedName||'Cliente':'Ayuda AP';
    status.textContent=list?'Solo conversaciones sin resolver':stateName[snapshot.status]||'Servicio al cliente';
    if(role==='customer'&&snapshot.status==='pending') status.textContent='Esperando asesor · La respuesta aparecerá aquí';
    back.hidden=!thread||role!=='admin';
    form.hidden=list||closed;
    input.disabled=busy||!ready;
    send.disabled=busy||!ready;
    escalate.hidden=!selfHelp||!ready||!snapshot.offer;
    resolve.hidden=role!=='admin'||!thread||closed||!ready;
    escalate.disabled=resolve.disabled=busy||!ready;
    menu.hidden=!selfHelp||!ready;
    menu.disabled=busy||!ready;
    const source=list?inbox:snapshot.messages;
    const key=JSON.stringify([list,thread,ready,busy,guide,source]);
    if(!force&&key===lastPaint)return;
    lastPaint=key;
    const nearEnd=log.scrollHeight-log.scrollTop-log.clientHeight<100;
    log.replaceChildren();
    if(list){
      log.setAttribute('aria-label','Conversaciones de soporte');
      if(!inbox.length)log.append(element('p','aps-empty',ready?'No tienes chats de soporte pendientes.':'Cargando conversaciones…'));
      for(const item of inbox){
        const b=element('button','aps-case');b.type='button';
        b.append(element('strong','',item.customer_name||'Cliente'),element('small','',stateName[item.status]||'Conversación'));
        b.onclick=()=>{thread=item.id;selectedName=item.customer_name;ready=false;snapshot=fresh();lastOp=null;setDraft();warn();render(true);void refresh(true)};
        log.append(b);
      }
      return;
    }
    log.setAttribute('aria-label','Conversación');
    if(!snapshot.messages.length){
      if(ready&&role==='customer'){
        const welcome=element('div','aps-msg');
        welcome.append(element('span','aps-from','Asistente AP'),
          element('div','aps-body',typeof guide?.text==='string'
            ? '¡Hola! Soy el Asistente AP.\n\n'+guidedDisplay(guide.text,guide.options)
            : '¡Hola! ¿Cómo estás? Espero que estés muy bien. ¿En qué te puedo ayudar hoy? Puedes escribirme o elegir una opción de abajo.'));
        log.append(welcome);
      }else log.append(element('p','aps-empty',!ready?'Cargando chat…':'Aún no hay mensajes.'));
    }
    const fragment=document.createDocumentFragment();
    const last=snapshot.messages[snapshot.messages.length-1];
    for(const m of snapshot.messages){
      const mine=role==='admin'?m.kind==='agent':m.kind==='customer';
      const note=m.kind==='system';
      const b=element('div','aps-msg'+(mine?' aps-mine':'')+(note?' aps-note':''));
      if(!mine&&!note){
        const sender=({assistant:'Asistente AP',agent:'Equipo AP',customer:'Cliente'})[m.kind];
        if(sender)b.append(element('span','aps-from',sender));
      }
      b.append(element('div','aps-body',guide&&m===last&&m.kind==='assistant'
        ? guidedDisplay(m.body||'',guide.options) : (m.body||'')));
      const stamp=new Date(m.created_at);
      if(!note&&Number.isFinite(stamp.getTime()))b.append(element('time','aps-time',clock.format(stamp)));
      fragment.append(b);
    }
    log.append(fragment);
    if(ready&&guide){
      addMenuChoices(log,guide.options);
      if(!last&&role==='customer')addQuickQuestions(log);
    }
    else if(ready&&role==='customer'&&snapshot.status==='self_service'&&!snapshot.offer&&(
       !last||(last.kind==='assistant'&&/^(¡Hola!|¡Me alegra!)/u.test(last.body||''))
    ))addQuickQuestions(log);
    if(force||nearEnd)log.scrollTop=log.scrollHeight;
  }
  function apply(data){
    const next={...fresh(),...data,messages:Array.isArray(data?.messages)?data.messages:[]};
    if(role==='customer'&&next.chat_start_id!==snapshot.chat_start_id){
      drafts.delete('customer');input.value='';lastOp=null;fitDraft();
    }
    snapshot=next;ready=true;
  }
  function showOpenCases(doneId=null){
    if(doneId){inbox=inbox.filter(x=>x.id!==doneId);drafts.delete(doneId);}
    showBadge(inbox.filter(x=>x.status==='pending').length);
    thread=null;selectedName='';snapshot=fresh();lastOp=null;ready=true;
    setDraft();warn();render(true);
  }
  async function refresh(force=false){
    if(!role||busy||(!force&&loading)||document.visibilityState==='hidden')return;
    if(!drawer.open&&role!=='admin')return;
    const e=epoch,r=role, t=thread, req=++serial,list=r==='admin'&&!t;
    loading=true;
    try{
      await assertSession(e,r);
      const res=list?await api.rpc('ap_support_inbox'):await api.rpc('ap_support_read',t?{p_thread:t}:{});
      if(!same(e,r)||req!==serial||thread!==t)return;
      if(r==='admin'&&!list&&(res.data?.status==='resolved'||res.error?.code==='42501')){
        showOpenCases(t);void refresh(true);return;
      }
      if(res.error)throw res.error;
      if(list){
        inbox=Array.isArray(res.data)?res.data.filter(x=>['pending','active'].includes(x?.status)):[];
        showBadge(inbox.filter(x=>x.status==='pending').length);ready=true;
      }else apply(res.data);
      if(drawer.open){warn();render(force)}
    }catch{
      if(drawer.open&&same(e,r)&&req===serial){warn('No pudimos cargar el chat. Comprueba tu conexión o vuelve a abrirlo.');render()}
    }finally{if(req===serial)loading=false}
  }
  async function action(method,args,done){
    if(!role||busy||!ready)return;
    const e=epoch,r=role, t=thread;serial++;loading=false;busy=true;warn();render();
    try{
      await assertSession(e,r);
      const res=await api.rpc(method,args);
      if(!same(e,r)||thread!==t)return;
      if(res.error)throw res.error;
      apply(res.data);
      done?.();render(true);
    }catch(err){
      if(same(e,r)&&thread===t)warn(err?.code==='22023'?'El mensaje no se pudo procesar. Prueba con una frase más breve.':'No se pudo completar. Comprueba tu conexión y vuelve a intentarlo.');
    }finally{if(same(e,r)){
      busy=false;render();
      if(r==='admin'&&(!drawer.open||!thread)){
        if(!drawer.open){thread=null;ready=false;}
        void refresh(true);
      }
    }}
  }
  function openPanel(event){
    syncRole();if(!role||drawer.open||!drawer.showModal)return;
    opener=event?.currentTarget||fab;
    if(!busy){thread=null;selectedName='';if(role==='admin')ready=false;}
    setDraft();warn();drawer.showModal();render(true);fitDraft();void refresh(true);
  }
  fab.onclick=openPanel;moreButton.onclick=openPanel;
  window.apSupport={openCustomer(){if(roleVisible()==='customer')openPanel();}};
  q('close').onclick=()=>drawer.close();
  drawer.addEventListener('click',e=>{if(e.target===drawer)drawer.close()});
  drawer.addEventListener('close',()=>{
    rememberDraft();
    if(opener&&!opener.hidden&&opener.isConnected)opener.focus();
    opener=null;
    if(role==='admin'&&!busy){thread=null;ready=false;void refresh(true)}
  });
  back.onclick=()=>{
    if(busy)return;
    rememberDraft();thread=null;selectedName='';ready=false;lastOp=null;setDraft();warn();render(true);void refresh(true);
  };
  input.addEventListener('input',()=>{rememberDraft();fitDraft()});
  function submitText(value,preserveDraft=false){
    const body=value.trim();
    if(!body||busy||!ready)return;
    const id=lastOp&&lastOp.body===body&&lastOp.thread===thread?lastOp.id:crypto.randomUUID();
    lastOp={id,body,thread};
    const args={p_body:body,p_request:id};if(thread)args.p_thread=thread;
    void action('ap_support_send',args,()=>{
      lastOp=null;
      if(!preserveDraft){input.value='';rememberDraft();fitDraft();}
    });
  }
  form.addEventListener('submit',e=>e.preventDefault());
  send.addEventListener('click',()=>submitText(input.value));

  menu.onclick=()=>submitText('Menú',true);
  escalate.onclick=()=>void action('ap_support_escalate',{},null);
  resolve.onclick=()=>{
    const doneId=thread;
    if(doneId)void action('ap_support_resolve',{p_thread:doneId},()=>showOpenCases(doneId));
  };
  function poll(){
    if(document.visibilityState!=='hidden'&&(drawer.open||role==='admin'))void refresh();
    timer=setTimeout(poll,drawer.open?5500:24000);
  }
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){clearTimeout(timer);poll();}});
  syncRole();poll();
})();
