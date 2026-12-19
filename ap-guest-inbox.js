(() => {
  'use strict';
  const bell=document.getElementById('apGuestInboxBell'), home=document.getElementById('apPublicCatalog'), login=document.getElementById('loginSection');
  const pane=document.getElementById('apGuestInboxDialog'), badge=document.getElementById('apGuestInboxCount'), help=document.getElementById('apGuestHelpEntry');
  if(!bell||!pane||!home||!login||!badge)return;
  const out=pane.querySelector('[role=status]'), list=pane.querySelector('ul'), title=pane.querySelector('h2'), reload=pane.querySelector('[data-update]'), toggle=pane.querySelector('[data-enable]');
  const clearBtn=pane.querySelector('[data-clear-visitor]');
  const clearing=window.apInboxClear?.('sessionStorage','ap-inbox-cleared-guest-v1');
  const labels={confirmed:'Confirmamos tu pedido',preparing:'Estamos preparando tu envío',shipped:'Tu pedido fue despachado y va en camino',delivered:'Confirmaste que recibiste el pedido',review:'¿Cómo te fue con tu compra?'};
  const states={received:'Recibido',review:'En revisión',resolved:'Resuelto'};
  const issues={different:'Recibí un producto distinto',incomplete:'Faltó un producto',damaged:'Llegó roto o en mal estado',aroma:'El aroma no era el esperado',function:'El dispositivo no funciona bien',other:'Otra novedad'};
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const fmt=new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'});
  const access=()=>window.apGuestCheckout;
  const allowed=()=>!home.hidden&&!login.hidden;
  const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
  const btn=(text,fn,cls='secondary-btn')=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',fn);return b;};
  const label=(text,input)=>{const l=el('label',text);l.append(input);return l;};
  const pref='ap-guest-foreground-alerts-v1';
  const capability=()=>isSecureContext&&'Notification' in window&&'serviceWorker' in navigator;
  const consent=()=>{try{return sessionStorage.getItem(pref)==='yes'&&capability()&&Notification.permission==='granted';}catch{return false;}};
  let rows=[], generation=0, busy=false, mode='list', ready=false, session=false, problem='', source=null, restored=false;
  function count(){
    if(clearBtn){clearBtn.hidden=mode!=='list';clearBtn.disabled=!session||!rows.length;}
    const n=rows.filter(x=>!x.seen).length;badge.hidden=!n;badge.textContent=n||'';
    bell.setAttribute('aria-label',n?'Notificaciones de invitado, '+n+' sin leer':'Notificaciones de invitado');
    toggle.hidden=mode==='help'||!session;
    toggle.textContent=consent()?'Desactivar avisos del teléfono':'Activar avisos con la app abierta';
  }
  function showOpen(from,kind){
    if(pane.open||!allowed())return;
    source=from;mode=kind;render();pane.showModal();pane.querySelector('[data-close]').focus();
    if(kind==='list')void latest(true);
  }
  function go(row,task){
    if(!allowed())return;
    pane.close();void access()?.openNoticeOrder(row.sale_id,task,bell);
  }
  async function seen(row){
    if(row.seen)return;
    const rev=generation;
    try{
      const r=await access()?.inboxRpc('ap_guest_inbox_seen',{p_keys:[row.key]});
      if(rev===generation&&allowed()&&r&&!r.error&&!r.unavailable){row.seen=true;count();}
    }catch{}
  }
  function render(){
    count();list.replaceChildren();
    reload.hidden=mode==='help';
    title.textContent=mode==='help'?'Ayuda con mi compra':'Notificaciones de invitado';
    if(mode==='help'){
      out.textContent='No necesitas crear una cuenta para pedir ayuda con una compra.';
      const item=el('li','','ap-ci-review');
      item.append(el('p','Abre Mis pedidos en la pestaña donde compraste. Elige el pedido y entra en «Necesito ayuda con este pedido». Si ya lo recibiste, abre «Seguimiento posventa».'),
        el('p','Si compraste en otra pestaña, allí queda el acceso para enviar mensajes. El enlace privado que guardaste sirve para consultar el estado.'),
        btn('Abrir Mis pedidos',()=>{pane.close();void access()?.openOrders();},'primary-btn'));
      list.append(item);return;
    }
    if(mode==='review')return;
    out.textContent=problem||(!ready?'Consultando tus avisos…':!session?'Aquí verás los avisos de compras hechas en esta pestaña, sin crear cuenta.':!rows.length?'Todavía no hay avisos nuevos para tus compras.':'');
    for(const row of rows){
      const li=el('li','','ap-notice-entry');if(!row.seen)li.dataset.unread='';
      const b=btn('',()=>{
        void seen(row);
        if(row.kind!=='review'){go(row,'order');return;}
        mode='review';count();reload.hidden=true;
        list.replaceChildren();
        const detail=el('li','','ap-ci-review');
        out.textContent='';
        detail.append(el('h3','¿Cómo te fue con tu compra?'),el('p','Puedes pedirnos ayuda en privado o publicar tu opinión del producto por separado.'),
          btn('Me fue bien · Opinar en APeople',()=>go(row,'review'),'primary-btn'),
          btn('Tuve un problema · Abrir reporte privado',()=>go(row,'post')),
          btn('Volver a mis notificaciones',()=>{mode='list';render();}));
        list.append(detail);detail.querySelector('button')?.focus();
      },'');
      const copy=el('span'), d=new Date(row.created_at);
      copy.append(el('strong',labels[row.kind]),el('small','Pedido #'+row.sale_id.slice(0,8)+(Number.isFinite(+d)?' · '+fmt.format(d):'')));
      b.append(el('span',row.kind==='review'?'☆':'▣','ap-notice-type'),copy,el('span','','ap-notice-unread'));li.append(b);list.append(li);
    }
  }
  async function latest(force=false){
    if(!allowed()||busy||document.hidden||!access()?.inboxRpc)return;
    busy=true;reload.disabled=true;const rev=generation;
    try{
      const reply=await access().inboxRpc('ap_guest_inbox');
      if(rev!==generation||!allowed())return;
      if(reply.error||(!reply.unavailable&&!Array.isArray(reply.data)))throw Error('invalid');
      const past=new Set(rows.map(x=>x.key));
      const previous=JSON.stringify(rows);
      session=!reply.unavailable;
      rows=(reply.data||[]).filter(row=>uuid.test(row?.sale_id)&&Object.hasOwn(labels,row?.kind)&&row.key===row.kind+':'+row.sale_id&&!clearing?.has(row.key));
      const fresh=restored&&rows.some(row=>!row.seen&&!past.has(row.key));
      const wasReady=ready;ready=true;restored=session;problem='';
      if(mode==='list'&&(force||!wasReady||previous!==JSON.stringify(rows)))render();else count();
      if(fresh&&consent()&&!document.hidden){
        try{
          const reg=await navigator.serviceWorker.getRegistration('./');
          if(rev===generation&&allowed()&&consent()&&!document.hidden)
            await reg?.showNotification('AP Accesorios',{body:'Tienes una novedad de tu compra en la app.',tag:'ap-invitado-avisos'});
        }catch{/* The inbox remains authoritative if the device cannot show a banner. */}
      }
    }catch{if(rev===generation&&allowed()){problem='No pudimos consultar tus avisos. Intenta actualizar.';if(mode==='list')render();}}
    finally{if(rev===generation){busy=false;reload.disabled=false;}}
  }
  toggle.addEventListener('click',async()=>{
    if(!allowed()||!session)return;
    if(!capability()){
      out.textContent='Si estás en iPhone, abre AP desde la pantalla de inicio. Puedes usar la campana aunque tu navegador no admita avisos del teléfono.';return;
    }
    try{
      if(consent()){
        sessionStorage.removeItem(pref);count();out.textContent='Avisos del teléfono desactivados. La campana sigue disponible.';return;
      }
      const perm=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
      if(!allowed())return;
      if(perm!=='granted'){
        out.textContent='No se activaron los avisos del teléfono. Puedes seguir comprando y revisar la campana.';return;
      }
      const reg=await navigator.serviceWorker.getRegistration('./');
      if(!allowed())return;
      if(!reg?.active){out.textContent='No se pudo activar en este navegador. La campana sigue disponible.';return;}
      sessionStorage.setItem(pref,'yes');count();out.textContent='Activados para esta pestaña mientras la app esté abierta. No llegan con la app cerrada.';
    }catch{out.textContent='No se activaron los avisos. La campana sigue disponible.';}
  });
  function sync(){
    bell.hidden=!allowed();
    if(!allowed()){
      ++generation;rows=[];restored=false;session=false;ready=false;busy=false;problem='';reload.disabled=false;list.replaceChildren();count();
      if(pane.open)pane.close();
    }else void latest();
  }
  bell.addEventListener('click',()=>showOpen(bell,'list'));
  help?.addEventListener('click',()=>showOpen(help,'help'));
  clearBtn?.addEventListener('click',()=>{
    if(!allowed()||!pane.open||mode!=='list'||!session||!rows.length||!clearing)return;
    if(!confirm('¿Limpiar los avisos actuales de esta pestaña? Tus pedidos y los avisos nuevos no cambian.'))return;
    clearing.add(rows.map(row=>row.key));
    rows=[];problem='Notificaciones limpiadas.';render();reload.focus({preventScroll:true});
  });
  reload.addEventListener('click',()=>{mode='list';void latest(true);});
  pane.querySelector('[data-close]').addEventListener('click',()=>pane.close());
  pane.addEventListener('close',()=>{mode='list';if(allowed()&&!pane.open&&document.activeElement===document.body)source?.focus({preventScroll:true});});
  const observer=new MutationObserver(sync);[home,login].forEach(node=>observer.observe(node,{attributes:true,attributeFilter:['hidden']}));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void latest();});
  document.addEventListener('ap:guest-activity',()=>void latest());
  setInterval(()=>void latest(),45000);
  sync();
  function mountPost(host,order,rpc){
    const detail=el('details','','ap-guest-post');
    const content=el('div'), note=el('p');note.setAttribute('role','status');
    let pending=false,loaded=false;
    const refresh=btn('Consultar caso',()=>void read());
    detail.append(el('summary','Seguimiento posventa'),el('p','Puedes reportar problemas durante los tres días siguientes a confirmar la entrega. Tu reporte es privado y no se convierte en una reseña.'),refresh,note,content);
    host.append(detail);
    const live=()=>detail.isConnected&&allowed();
    const isCase=x=>x?.sale_id===order.sale_id&&uuid.test(x.id)&&Object.hasOwn(states,x.state)&&Object.hasOwn(issues,x.issue);
    function form(){
      const form=el('form','','ap-post-form');
      const choice=el('select');choice.required=true;choice.append(new Option('Selecciona el motivo',''));
      for(const [k,v] of Object.entries(issues))choice.append(new Option(v,k));
      const desc=el('textarea');desc.required=true;desc.minLength=10;desc.maxLength=500;desc.rows=3;
      const send=btn('Enviar novedad',()=>{},'primary-btn');send.type='submit';
      form.append(label('Motivo de la novedad',choice),label('Cuéntanos qué pasó',desc),el('small','Si el pedido tiene varios productos, dinos cuál tuvo el problema. No escribas cédula, dirección, claves ni datos de pago.'),send);
      form.addEventListener('submit',async event=>{
        event.preventDefault();if(pending||!live()||!form.reportValidity()||desc.value.trim().length<10)return;
        pending=true;[send,choice,desc,refresh].forEach(x=>x.disabled=true);note.textContent='Guardando tu caso…';
        try{
          const {data,error}=await rpc('ap_guest_posventa_create',{p_issue:choice.value,p_body:desc.value.trim()});
          if(!live())return;
          if(error?.code==='22023'&&error.message?.includes('3 días')){
            note.textContent='El plazo del seguimiento rápido terminó. Todavía puedes pedir ayuda desde «Necesito ayuda con este pedido».';content.replaceChildren();return;
          }
          if(error||!isCase(data))throw Error();
          view(data);note.textContent='Recibimos tu caso. Vuelve aquí para consultar la respuesta de AP.';
        }catch{if(live())note.textContent='No pudimos confirmar el envío. Puedes reintentar sin abrir un caso duplicado.';}
        finally{pending=false;[send,choice,desc,refresh].forEach(x=>x.disabled=false);}
      });
      return form;
    }
    function view(row){
      if(row===null){content.replaceChildren(form());return;}
      const box=el('div','','ap-post-case');
      box.append(el('strong','Estado: '+states[row.state]),el('p','Motivo: '+issues[row.issue]),el('p',row.body||''));
      if(row.reply)box.append(el('strong','Respuesta de AP Accesorios'),el('p',row.reply));
      content.replaceChildren(box);
    }
    async function read(){
      if(pending||!live())return;
      pending=true;refresh.disabled=true;note.textContent='Consultando el caso…';
      try{
        const {data,error}=await rpc('ap_guest_posventa_get',{});
        if(!live())return;
        if(error||(data!==null&&!isCase(data)))throw Error();
        loaded=true;view(data);note.textContent='';
      }catch{if(live())note.textContent='No pudimos consultar el caso. Toca Consultar caso para reintentar.';}
      finally{pending=false;refresh.disabled=false;}
    }
    detail.addEventListener('toggle',()=>{if(detail.open&&!loaded)void read();});
  }
  window.apGuestInbox={mountPost};
})();
