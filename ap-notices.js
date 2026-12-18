(() => {
  'use strict';
  const bell=document.getElementById('apNoticeBell'), pane=document.getElementById('apNoticeDialog');
  const admin=document.getElementById('adminSection'), badge=document.getElementById('apNoticeCount');
  if(!bell||!pane||!admin||!badge||typeof supabaseClient==='undefined')return;
  const status=pane.querySelector('.ap-notice-status'), list=pane.querySelector('.ap-notice-list');
  const markAll=pane.querySelector('[data-apn-all]');
  const clearAll=pane.querySelector('[data-apn-clear]');
  const kinds={
    like:['♥','Le dieron me gusta a una publicación','APeople','apeople'],
    comment:['💬','Nuevo comentario en APeople','APeople','apeople'],
    account:['👤','Se confirmó una cuenta nueva','Clientes','customers'],
    order:['▣','Nuevo pedido por revisar','Pedidos','orders'],
    cancellation:['×','Se canceló un pedido','Pedidos','orders'],
    delivered:['✓','Un cliente confirmó la entrega','Pedidos','orders'],
    dispatch:['▣','Pedido pendiente de despacho','Pedidos','orders'],
    credit:['▤','Nueva solicitud de crédito','Créditos','credits'],
    credit_update:['▤','Una solicitud de crédito volvió a revisión','Créditos','credits'],
    purchase_proof:['▤','Comprobante de compra por revisar','Pedidos','orders'],
    credit_proof:['▤','Comprobante de cuota por revisar','Pagos','payments'],
    support:['💬','Un chat necesita respuesta','Ayuda AP','support'],
    suggestion:['💡','Nueva sugerencia de un cliente','Buzón de sugerencias','suggestion'],
    posventa:['▤','Un cliente reportó una novedad','Seguimiento posventa','posventa']
  };
  const uuid=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
  const fmt=new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'});
  let rows=[], active=false, token=0, loaded=false, checking=false, marking=false, failure=false;
  const node=(tag,txt,cls)=>{const el=document.createElement(tag);if(txt)el.textContent=txt;if(cls)el.className=cls;return el;};
  function render(){
    const count=rows.filter(r=>!r.seen).length;
    badge.hidden=!count;
    badge.textContent=count||'';
    bell.setAttribute('aria-label',count?'Notificaciones, '+count+' sin leer':'Notificaciones');
    markAll.disabled=!count||marking;
    clearAll.disabled=!rows.length||marking||failure;
    const focused=document.activeElement?.dataset?.apNoticeId;
    list.replaceChildren();
    for(const r of rows){
      const [icon,title,section,dest]=kinds[r.kind];
      const li=node('li','','ap-notice-entry');if(!r.seen)li.dataset.unread='';
      const b=node('button');b.type='button';b.dataset.apNoticeId=r.id;
      b.setAttribute('aria-label',title+'. '+section+(r.seen?'':'. Sin leer'));
      const symbol=node('span',icon,'ap-notice-type');symbol.setAttribute('aria-hidden','true');
      const text=node('span');const date=new Date(r.created_at);
      text.append(node('strong',title),node('small',section+(Number.isFinite(date.valueOf())?' · '+fmt.format(date):'')));
      b.append(symbol,text,node('span','','ap-notice-unread'));li.append(b);list.append(li);
      b.addEventListener('click',()=>{
        if(!active)return;
        if(!r.seen)void read([r.id]);
        pane.close();
        if(dest==='support')document.getElementById('apSupportFab')?.click();
        else if(dest==='suggestion')window.apSuggestions?.openAdmin();
        else if(dest==='posventa')window.apPosventa?.openAdmin(bell);
        else if(typeof mostrarVistaAdmin==='function')mostrarVistaAdmin(dest);
      });
    }
    if(focused&&pane.open)list.querySelector('[data-ap-notice-id="'+focused+'"]')?.focus({preventScroll:true});
    status.textContent=failure?'No se pudieron actualizar los avisos. Toca Actualizar para reintentar.':
      marking?'Guardando…':!loaded?'Cargando avisos…':!rows.length?'No tienes notificaciones.':'';
  }
  async function refresh(){
    if(!active||checking||marking||document.visibilityState==='hidden')return;
    checking=true;const seq=token;
    try{
      const {data,error}=await supabaseClient.rpc('ap_admin_notices');
      if(seq!==token||!active)return;
      if(error||!Array.isArray(data))throw new Error();
      const before=new Set(rows.map(r=>r.id));
      rows=data.filter(r=>uuid.test(r?.id)&&Object.hasOwn(kinds,r.kind));
      const fresh=loaded?rows.filter(r=>!r.seen&&!before.has(r.id)):[];
      if(fresh.length&&!pane.open&&typeof notify==='function')
        notify(fresh.length===1?kinds[fresh[0].kind][1]:fresh.length+' notificaciones nuevas');
      loaded=true;failure=false; render();
    } catch {if(seq===token&&active){failure=true;render();}}
    finally {if(seq===token)checking=false;}
  }
  async function read(ids){
    if(!active||marking||!ids.length)return false;
    const seq=++token; marking=true;checking=false;failure=false;render();
    try{
      const {error}=await supabaseClient.rpc('ap_admin_notices_seen',{p_ids:ids});
      if(seq!==token||!active)return false;
      if(error)throw new Error();
      const readIds=new Set(ids);rows=rows.map(r=>readIds.has(r.id)?{...r,seen:true}:r);
      return true;
    }catch { if(seq===token&&active)failure=true;return false; }
    finally {if(seq===token&&active){marking=false;render();}}
  }
  async function clear(){
    if(!active||marking||!rows.length)return;
    const through=rows[0].id;
    if(!window.confirm('¿Limpiar las notificaciones de esta bandeja? Tus pedidos, pagos y demás pendientes no cambian.'))return;
    const seq=++token;marking=true;checking=false;failure=false;render();
    let saved=false;
    try{
      const {error}=await supabaseClient.rpc('ap_admin_notices_clear',{p_through:through});
      if(seq!==token||!active)return;
      if(error)throw new Error();
      rows=[];saved=true;
    }catch{if(seq===token&&active)failure=true;}
    finally{
      if(seq===token&&active){
        marking=false;render();
        if(pane.open)pane.querySelector('[data-apn-refresh]').focus({preventScroll:true});
        if(saved)void refresh();
      }
    }
  }
  function sync(){
    const adminShown=!admin.hidden;
    if(active===adminShown)return;
    active=adminShown;++token; rows=[];loaded=false;checking=false;marking=false;failure=false;
    bell.hidden=!active;
    if(!active&&pane.open)pane.close();
    render();
    if(active)void refresh();
  }
  bell.addEventListener('click',()=>{if(!active||pane.open)return;render();pane.showModal();void refresh();});
  pane.querySelector('[data-apn-close]').addEventListener('click',()=>pane.close());
  pane.querySelector('[data-apn-refresh]').addEventListener('click',()=>void refresh());
  clearAll.addEventListener('click',()=>void clear());
  markAll.addEventListener('click',()=>void read(rows.filter(r=>!r.seen).map(r=>r.id)));
  new MutationObserver(sync).observe(admin,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',()=>void refresh());
  setInterval(()=>void refresh(),25000);
  sync();
})();
