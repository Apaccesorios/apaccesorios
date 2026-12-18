(() => {
  'use strict';
  const issues={delivery:'Entrega',payment:'Pago o comprobante',product:'Producto recibido',other:'Otro problema'};
  const el=(tag,text,klass)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(klass)node.className=klass;return node;};
  const button=(label,fn)=>{
    const node=el('button',label,'secondary-btn');node.type='button';
    node.addEventListener('click',fn);return node;
  };
  const status=()=>{const node=el('p');node.setAttribute('role','status');return node;};
  const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
  const valid=row=>uuid(row?.id)&&uuid(row?.sale_id)&&Object.hasOwn(issues,row.issue)&&['open','resolved'].includes(row.status);
  const labelText=(label,field)=>{const wrap=el('label',label);field.setAttribute('aria-label',label);wrap.append(field);return wrap;};
  const textArea=(min,rows=3)=>{const node=el('textarea');node.required=true;node.minLength=min;node.maxLength=500;node.rows=rows;return node;};
  const privateNote='No incluyas cédula, teléfono, dirección, claves, datos de tarjeta o transferencia ni fotos.';
  function summarize(row){
    const block=el('div');
    block.append(el('strong',row.status==='resolved'?'Solicitud resuelta':'Solicitud abierta'),
      el('p','Motivo: '+issues[row.issue]),el('p','Mensaje: '+String(row.note||'')));
    if(row.status==='resolved'&&row.reply)block.append(el('p','Respuesta de AP Accesorios: '+String(row.reply)));
    return block;
  }
  function mount(host,details,rpc){
    host.setAttribute('aria-label','Ayuda para esta compra sin cuenta');
    host.append(el('h4','Solicitar ayuda a la tienda'),el('p','La solicitud queda en este pedido. Vuelve a abrirlo en la pestaña de la compra para consultar la respuesta.','muted'));
    const message=status(), content=el('div');let busy=false, loaded=false;
    const refresh=button('Consultar ayuda del pedido',()=>void load());
    host.append(refresh,message,content);
    async function run(name,args,onSuccess,leaveForm=false){
      if(busy||!host.isConnected)return;
      busy=true;refresh.disabled=true;
      const fields=[...content.querySelectorAll('button,input,textarea,select')];fields.forEach(f=>f.disabled=true);
      message.textContent='Un momento…';
      try{
        const {data,error}=await rpc(name,args);
        if(!host.isConnected)return;
        if(error)throw error;
        onSuccess(data);
      }catch{if(host.isConnected){message.textContent=leaveForm?'No se confirmó el envío. Puedes volver a intentar sin abrir dos solicitudes a la vez.':'No pudimos consultar la ayuda. Intenta de nuevo desde este pedido.';}}
      finally{busy=false;refresh.disabled=false;fields.forEach(f=>f.disabled=false);}
    }
    function render(row){
      if(row!==null&&!valid(row))throw Error('response');
      loaded=true;
      content.replaceChildren();
      if(row)content.append(summarize(row));
      if(row?.status==='open')return;
      const form=el('form');const select=el('select');select.required=true;
      const placeholder=el('option','Selecciona un motivo');placeholder.value='';placeholder.disabled=true;placeholder.selected=true;select.append(placeholder);
      for(const [value,title] of Object.entries(issues)){const option=el('option',title);option.value=value;select.append(option);}
      const note=textArea(10);const submit=el('button','Enviar solicitud','primary-btn');submit.type='submit';
      form.append(labelText('Motivo',select),labelText('Cuéntanos qué pasó',note),el('p',privateNote,'muted'),submit);
      form.addEventListener('submit',event=>{
        event.preventDefault();
        const description=note.value.trim();
        if(description.length<10){message.textContent='Escribe al menos 10 caracteres.';note.focus();return;}
        void run('ap_guest_support_report',{p_issue:select.value,p_note:description},data=>{
          if(!valid(data))throw Error('response');
          render(data);message.textContent=data.status==='open'?'Solicitud abierta. Consulta la respuesta desde este pedido.':'La solicitud ya fue resuelta. Puedes leer la respuesta aquí.';
        },true);
      });
      content.append(form);
    }
    function load(){return run('ap_guest_support_case',{},data=>{
      render(data);message.textContent=data===null?'Todavía no hay una solicitud para este pedido.':'Solicitud actualizada.';
    });}
    details.addEventListener('toggle',()=>{if(details.open&&!loaded)void load();});
    if(details.open)queueMicrotask(()=>void load());
  }
  window.apGuestSupport={mount};
  if(typeof supabaseClient==='undefined')return;
  const api=supabaseClient, admin=document.getElementById('adminSection');
  const grid=document.querySelector('#adminMoreView .more-grid');
  if(!admin||!grid)return;
  const dialog=el('dialog',null,'ap-guest-admin-help');
  const title=el('h2','Ayuda de compras sin cuenta');title.id='apGuestAdminHelpTitle';title.tabIndex=-1;
  dialog.setAttribute('aria-labelledby',title.id);
  const refreshStatus=status(), list=el('div',null,'ap-gah-list');
  refreshStatus.className='ap-gah-status muted';
  let revision=0,showOnlyOpen=true,busy=false;
  const open=button('',()=>{
    if(admin.hidden||dialog.open)return;
    dialog.showModal();title.focus({preventScroll:true});void load();
  });
  open.className='more-card';open.id='apGuestSupportAdminEntry';
  open.setAttribute('aria-label','Ayuda de compras sin cuenta');
  open.setAttribute('aria-haspopup','dialog');
  const makeIcon=(paths,klass)=>{
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','24');svg.setAttribute('height','24');
    svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');
    svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');
    if(klass)svg.setAttribute('class',klass);
    for(const d of paths){const path=document.createElementNS(ns,'path');path.setAttribute('d',d);svg.append(path);}
    return svg;
  };
  const badge=el('span',null,'more-icon');
  badge.append(makeIcon(['M4 14v-3a8 8 0 0 1 16 0v3','M7 12H5a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h1a1 1 0 0 0 1-1z','M17 12h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-1a1 1 0 0 1-1-1z','M17 18c0 2-2 3-5 3h-1']));
  open.append(badge,el('b','Ayuda de compras sin cuenta'),el('small','Atiende las solicitudes de compradores invitados'),el('em','Ver bandeja'));
  const close=button('',()=>dialog.close());
  close.classList.add('ap-gah-close');close.setAttribute('aria-label','Cerrar');
  close.append(makeIcon(['M6 6l12 12M18 6 6 18']));
  const refresh=button('Actualizar',()=>void load());
  refresh.classList.add('ap-gah-refresh');
  const mode=el('select');mode.id='apGuestAdminHelpFilter';
  for(const [value,text] of [['open','Abiertas'],['all','Abiertas y resueltas']]){
    const option=el('option',text);option.value=value;mode.append(option);
  }
  mode.addEventListener('change',()=>{showOnlyOpen=mode.value==='open';void load();});
  const filter=el('label','Estado de las solicitudes','ap-gah-filter');filter.htmlFor=mode.id;
  const select=el('span',null,'ap-gah-select');select.append(mode,makeIcon(['m7 10 5 5 5-5'],'ap-gah-chevron'));filter.append(select);
  const head=el('header',null,'ap-gah-head');head.append(title,close);
  const tools=el('div',null,'ap-gah-tools');tools.append(filter,refresh);
  const content=el('div',null,'ap-gah-content');
  content.append(el('p','Responde a los compradores invitados. Verán tu mensaje en su pedido.','ap-gah-intro muted'),tools,refreshStatus,list);
  dialog.append(head,content);
  grid.append(open);document.body.append(dialog);
  const isLive=token=>token===revision&&!admin.hidden&&dialog.open;
  function render(rows){
    list.replaceChildren();
    if(!rows.length){
      refreshStatus.textContent='';
      const empty=el('div',null,'ap-gah-empty');
      empty.append(el('strong',showOnlyOpen?'No hay solicitudes abiertas':'No hay solicitudes en esta vista'),
        el('p',showOnlyOpen?'Las nuevas solicitudes de invitados aparecerán aquí.':'Todavía no hay solicitudes de compras sin cuenta.','muted'));
      list.append(empty);return;
    }
    refreshStatus.textContent='Mostrando hasta 25 solicitudes recientes.';
    for(const row of rows){
      const card=el('article',null,'ap-gah-case');
      card.append(el('h3','Pedido #'+row.sale_id.slice(0,8)),summarize(row));
      if(row.status==='open'){
        const form=el('form'),reply=textArea(3),send=el('button','Responder y resolver','primary-btn');send.type='submit';
        const feedback=status();
        form.append(labelText('Respuesta para el comprador',reply),el('p',privateNote,'muted'),send,feedback);
        form.addEventListener('submit',async event=>{
          event.preventDefault();
          const text=reply.value.trim();
          if(busy||send.disabled||!dialog.open||admin.hidden||text.length<3)return;
          const token=revision;send.disabled=true;reply.disabled=true;feedback.textContent='Guardando…';
          try{
            const {data,error}=await api.rpc('ap_admin_guest_support_resolve',{p_case_id:row.id,p_reply:text});
            if(!isLive(token)||!card.isConnected)return;
            if(error||!valid(data)||data.status!=='resolved'||data.id!==row.id)throw Error('response');
            await load('Respuesta guardada y solicitud resuelta.');
          }catch{if(isLive(token)&&card.isConnected)feedback.textContent='No se confirmó el cambio. Actualiza la bandeja y vuelve a intentar.';}
          finally{send.disabled=false;reply.disabled=false;}
        });
        card.append(form);
      }
      list.append(card);
    }
  }
  async function load(notice){
    const token=++revision;busy=true;refresh.disabled=true;
    list.replaceChildren();refreshStatus.textContent='Consultando solicitudes…';
    try{
      const {data,error}=await api.rpc('ap_admin_guest_support_list',{p_open_only:showOnlyOpen,p_limit:25});
      if(!isLive(token))return;
      if(error||!Array.isArray(data)||!data.every(valid))throw Error('response');
      render(data);
      if(notice)refreshStatus.textContent=notice;
    }catch{if(isLive(token))refreshStatus.textContent='No pudimos cargar las solicitudes. Intenta actualizar.';}
    finally{if(isLive(token)){busy=false;refresh.disabled=false;}}
  }
  dialog.addEventListener('close',()=>{
    ++revision;busy=false;refresh.disabled=false;list.replaceChildren();
    if(!admin.hidden&&open.isConnected)open.focus({preventScroll:true});
  });
  new MutationObserver(()=>{if(admin.hidden&&dialog.open)dialog.close();}).observe(admin,{attributes:true,attributeFilter:['hidden']});
})();
