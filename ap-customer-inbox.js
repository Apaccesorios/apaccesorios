(() => {
  'use strict';
  const area=document.getElementById('customerSection');
  const bell=document.getElementById('apCustomerInboxBell'), dot=document.getElementById('apCustomerInboxCount');
  const pane=document.getElementById('apCustomerInboxDialog');
  if(!area||!bell||!dot||!pane||typeof supabaseClient==='undefined')return;
  const list=pane.querySelector('ul'), status=pane.querySelector('[role="status"]'), refreshBtn=pane.querySelector('[data-update]');
  const clearBtn=pane.querySelector('[data-clear-visitor]');
  const clearing=window.apInboxClear?.('localStorage');
  let actor=null;
  const titles={confirmed:'Confirmamos tu pedido',preparing:'Estamos preparando tu envío',shipped:'Tu pedido fue despachado y va en camino',delivered:'Confirmaste que recibiste el pedido',review:'¿Cómo te fue con tu compra?'};
  const id=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const date=new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'});
  let generation=0, rows=[], busy=false, ready=false, detail=false, pendingSupport=null, message='';
  const active=()=>!area.hidden;
  const make=(tag,text='',className='')=>{const el=document.createElement(tag);el.textContent=text;el.className=className;return el;};
  const button=(text,onClick,cls='secondary-btn')=>{const b=make('button',text,cls);b.type='button';b.addEventListener('click',onClick);return b;};
  function badge(){
    if(clearBtn)clearBtn.disabled=detail||!rows.length;
    const n=rows.filter(r=>!r.seen).length;
    dot.hidden=!n;dot.textContent=n||'';
    bell.setAttribute('aria-label',n?'Mis notificaciones, '+n+' sin leer':'Mis notificaciones');
  }
  function close(){if(pane.open)pane.close();}
  function goOrder(sale,wantsSupport=false){
    close();if(!active()||typeof mostrarVistaCliente!=='function')return;
    pendingSupport=wantsSupport?sale:null;
    orderToFocus=sale;mostrarVistaCliente('orders');focusNewCustomerOrder();
    if(orderToFocus)document.getElementById('customerOrdersView')?.querySelector('h2')?.scrollIntoView({block:'nearest'});
  }
  function goReview(sale){
    close();if(!active()||typeof mostrarVistaCliente!=='function')return;
    mostrarVistaCliente('apeople',{pedidoId:sale,vista:'experiences'});
  }
  async function seen(row){
    if(row.seen)return;
    const token=generation;
    try{
      const r=await supabaseClient.rpc('ap_customer_inbox_seen',{p_keys:[row.key]});
      if(token!==generation||!active()||r.error)return;
      rows=rows.map(v=>v.key===row.key?{...v,seen:true}:v);
      badge();
    }catch{}
  }
  function render(){
    detail=false;badge();
    status.textContent=message||(!ready?'Cargando tus avisos…':!rows.length?'Todavía no tienes avisos. Aquí verás el avance de tus pedidos.':'');
    const content=document.createDocumentFragment();
    for(const row of rows){
      const entry=make('li','','ap-notice-entry');
      if(!row.seen)entry.dataset.unread='';
      const action=button('',()=>{
        if(!active())return;
        void seen(row);
        if(row.kind!=='review'){goOrder(row.sale_id);return;}
        detail=true;badge();
        const info=make('li','','ap-ci-review');
        info.append(make('h3','¿Cómo te fue con tu compra?'),
          make('p','Tu opinión sobre el producto puede ayudar a otras personas. Solo se publica en APeople si tú pulsas Publicar. Si algo salió mal, puedes reportarlo de forma privada desde el pedido.'),
          button('Me fue bien · Opinar en APeople',()=>goReview(row.sale_id),'primary-btn'),
          button('Tuve un problema · Abrir reporte privado',()=>goOrder(row.sale_id,true)),
          button('Volver a mis notificaciones',render));
        list.replaceChildren(info);info.querySelector('button').focus();
      },'');
      const wrap=make('span');const time=new Date(row.created_at);
      wrap.append(make('strong',titles[row.kind]),make('small','Pedido #'+row.sale_id.slice(0,8)+(Number.isFinite(+time)?' · '+date.format(time):'')));
      action.append(make('span',row.kind==='review'?'☆':'▣','ap-notice-type'),wrap,make('span','','ap-notice-unread'));
      entry.append(action);content.append(entry);
    }
    list.replaceChildren(content);
  }
  async function refresh(force=false){
    if(!active()||busy||document.visibilityState==='hidden')return;
    busy=true;const token=generation;
    refreshBtn.disabled=true;
    try{
      const [r,session]=await Promise.all([
        supabaseClient.rpc('ap_customer_inbox'),
        supabaseClient.auth.getSession().catch(()=>null),
      ]);
      if(token!==generation||!active())return;
      if(r.error||!Array.isArray(r.data))throw Error();
      const user=session?.data?.session?.user?.id;
      const next=id.test(user||'')?user:null;
      if(next!==actor){actor=next;clearing?.scope(actor?'ap-inbox-cleared-customer:'+actor:null);}
      const before=JSON.stringify(rows);
      rows=r.data.filter(v=>id.test(v?.sale_id)&&Object.hasOwn(titles,v?.kind)&&v.key===v.kind+':'+v.sale_id&&!clearing?.has(v.key));
      ready=true;message='';
      if(!detail&&(!pane.open||force||before!==JSON.stringify(rows)||status.textContent.startsWith('Cargando')))render();else badge();
    }catch{
      if(token===generation&&active()){message='No pudimos actualizar los avisos. Toca Actualizar para reintentar.';if(pane.open&&!detail)render();}
    }finally{if(token===generation){busy=false;refreshBtn.disabled=false;}}
  }
  function reset(){++generation;actor=null;clearing?.scope(null);rows=[];busy=false;ready=false;detail=false;pendingSupport=null;message='';refreshBtn.disabled=false;close();list.replaceChildren();bell.hidden=true;badge();}
  function sync(){if(!active()){reset();return;}if(bell.hidden){bell.hidden=false;void refresh();}}
  bell.addEventListener('click',()=>{
    if(!active()||pane.open)return;
    render();pane.showModal();pane.querySelector('[data-close]').focus();void refresh(true);
  });
  clearBtn?.addEventListener('click',()=>{
    if(!active()||!pane.open||detail||!rows.length||!clearing)return;
    if(!confirm('¿Limpiar los avisos actuales en este navegador? Tus pedidos y los avisos nuevos no cambian.'))return;
    clearing.add(rows.map(row=>row.key));
    rows=[];message='Notificaciones limpiadas.';render();refreshBtn.focus({preventScroll:true});
  });
  refreshBtn.addEventListener('click',()=>void refresh(true));
  pane.querySelector('[data-close]').addEventListener('click',close);
  pane.addEventListener('close',()=>{if(active()&&!pane.open&&document.activeElement===document.body)bell.focus({preventScroll:true});});
  new MutationObserver(sync).observe(area,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',()=>{if(active())void refresh();});
  setInterval(()=>{if(active())void refresh();},30000);
  function onOrderFocused(card){
    if(!pendingSupport||card?.dataset.apCustomerOrder!==pendingSupport)return;
    pendingSupport=null;
    card.querySelector('.ap-post-entry')?.click();
  }
  window.apCustomerInbox={reset,onOrderFocused};
  sync();
})();
