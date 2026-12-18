(() => {
  'use strict';
  if(typeof supabaseClient==='undefined')return;
  const api=supabaseClient, customer=document.getElementById('customerSection'), admin=document.getElementById('adminSection');
  const clientBox=document.getElementById('apSuggestionCustomer'), adminBox=document.getElementById('apSuggestionAdmin');
  if(!customer||!admin||!clientBox||!adminBox)return;
  const customerOpener=document.getElementById('apSuggestionCustomerOpen'), adminOpener=document.getElementById('apSuggestionAdminOpen');
  const form=clientBox.querySelector('form'), kind=form.querySelector('select'), input=form.querySelector('textarea');
  const clientStatus=form.querySelector('[data-aps-customer-status]'), send=form.querySelector('[type="submit"]');
  const adminStatus=adminBox.querySelector('[data-aps-admin-status]'), items=adminBox.querySelector('[data-aps-items]');
  const filters=[...adminBox.querySelectorAll('[data-aps-filter]')];
  const prev=adminBox.querySelector('[data-aps-prev]'), next=adminBox.querySelector('[data-aps-next]');
  const types={idea:'Idea nueva',mejora:'Algo que mejorar',opinion:'Experiencia en la app'};
  const labels={pending:'Pendientes',applied:'Aplicadas',discarded:'Descartadas'};
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const fmt=new Intl.DateTimeFormat('es-CO',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bogota'});
  const node=(tag,content,cls)=>{const el=document.createElement(tag);if(content!==undefined)el.textContent=String(content);if(cls)el.className=cls;return el;};
  const visible=(section,box)=>!section.hidden&&box.open;
  let request=null, sending=false, customerEpoch=0, adminEpoch=0, filter='pending', offset=0, reviewing=false, adminFocus=null;
  const choice=kind.closest('.aps-choice'), display=choice?.querySelector('.aps-choice-display'), selectedLabel=choice?.querySelector('[data-aps-selected]');
  function syncKind(){if(selectedLabel)selectedLabel.textContent=kind.selectedOptions[0]?.textContent.trim()||'';}
  if(choice&&display&&selectedLabel){
    syncKind();
    display.hidden=false;
    choice.dataset.ready='';
    kind.addEventListener('input',syncKind);
    kind.addEventListener('change',syncKind);
    form.addEventListener('reset',()=>queueMicrotask(syncKind));
  }
  let keyboardReturn=false;
  function clientOpen(event){
    syncKind();
    if(customer.hidden||clientBox.open)return;
    keyboardReturn=event?.detail===0;
    clientStatus.textContent='';
    clientBox.showModal();
  }
  customerOpener?.addEventListener('click',clientOpen);
  clientBox.addEventListener('pointerdown',()=>{keyboardReturn=false;});
  clientBox.addEventListener('keydown',e=>{if(['Tab','Escape','Enter',' '].includes(e.key))keyboardReturn=true;});
  const help=clientBox.querySelector('[data-aps-help]');
  help?.addEventListener('click',()=>{
    if(sending||!visible(customer,clientBox))return;
    const support=document.getElementById('apSupportFab');
    if(!support||support.hidden){
      clientStatus.textContent='Cierra el buzón y busca el botón de Ayuda AP en la pantalla principal.';
      return;
    }
    clientBox.addEventListener('close',()=>{
      if(!customer.hidden && !support.hidden){support.focus();support.click();}
    },{once:true});
    clientBox.close();
  });

  clientBox.querySelector('[data-aps-close]').addEventListener('click',()=>{if(!sending)clientBox.close();});
  clientBox.addEventListener('cancel',event=>{if(sending)event.preventDefault();});
  clientBox.addEventListener('close',()=>{
    ++customerEpoch;
    if(customer.hidden||!customerOpener?.isConnected)return;
    if(keyboardReturn)customerOpener.focus({preventScroll:true});
    else if(document.activeElement===customerOpener)customerOpener.blur();
  });
  form.addEventListener('input',()=>{if(!sending)request=null;});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!visible(customer,clientBox)||sending)return;
    const text=input.value.trim();
    if(text.length<10||text.length>1200){clientStatus.textContent='Escribe entre 10 y 1.200 caracteres.';input.focus();return;}
    if(!request)request={p_kind:kind.value,p_body:text,p_token:crypto.randomUUID()};
    const epoch=customerEpoch;
    sending=true;send.disabled=true;input.disabled=true;kind.disabled=true;
    clientStatus.textContent='Enviando…';
    try{
      const {data,error}=await api.rpc('ap_suggestion_send',request);
      if(epoch!==customerEpoch||!visible(customer,clientBox))return;
      if(error||!uuid.test(String(data||'')))throw error||Error('No se confirmó el envío.');
      request=null;form.reset();clientStatus.textContent='Sugerencia enviada. Gracias por contarnos. El Buzón no abre una solicitud de soporte. Si necesitas ayuda con un pedido o un pago, usa Abrir Ayuda AP.';
    }catch(error){
      if(epoch===customerEpoch&&visible(customer,clientBox))clientStatus.textContent=error?.code==='P0001'
        ? 'Ya enviaste cinco sugerencias en las últimas 24 horas.'
        : 'No se confirmó el envío. Puedes volver a intentar sin duplicarlo.';
    }finally{sending=false;send.disabled=false;input.disabled=false;kind.disabled=false;}
  });

  function renderRow(row){
    const card=node('article',undefined,'ap-suggestion-entry');
    const title=node('strong',types[row.kind]||'Sugerencia');
    const date=new Date(row.created_at);
    const info=node('p',(row.customer_name||'Cliente')+(Number.isFinite(date.valueOf())?' · '+fmt.format(date):''),'muted');
    const body=node('p',row.body,'ap-suggestion-text');
    card.append(title,info,body);
    if(row.state==='pending'){
      const actions=node('div',undefined,'ap-suggestion-filters');
      for(const [decision,label] of [['applied','Marcar como aplicada'],['discarded','Descartar']]){
        const button=node('button',label,decision==='applied'?'primary-btn':'secondary-btn');
        button.type='button';button.dataset.apsDecision=decision;
        button.addEventListener('click',()=>void decide(row.id,decision));
        actions.append(button);
      }
      card.append(actions);
    }
    return card;
  }
  function selected(){
    for(const b of filters)b.setAttribute('aria-pressed',String(b.dataset.apsFilter===filter));
  }
  async function load(notice=''){
    if(!visible(admin,adminBox))return;
    const now=++adminEpoch;
    adminStatus.textContent='Cargando sugerencias…';
    prev.hidden=next.hidden=true;items.replaceChildren();
    try{
      const {data,error}=await api.rpc('ap_admin_suggestions',{p_state:filter,p_offset:offset});
      if(now!==adminEpoch||!visible(admin,adminBox))return;
      if(error||!Array.isArray(data?.items))throw Error('list');
      const total=Number(data.total)||0;
      if(offset>0&&offset>=total){offset=Math.floor(Math.max(0,total-1)/25)*25;void load(notice);return;}
      filters[0].textContent='Pendientes ('+(Number(data.pending)||0)+')';
      const cards=data.items.filter(x=>uuid.test(x.id)).map(renderRow);
      items.replaceChildren(...cards);
      prev.hidden=offset===0;next.hidden=offset+25>=total;
      adminStatus.textContent=notice||(cards.length?'':'No hay sugerencias en esta lista.');
    }catch{
      if(now===adminEpoch&&visible(admin,adminBox)){
        adminStatus.textContent='No se pudieron cargar las sugerencias.';
        const again=node('button','Volver a intentar','secondary-btn');again.type='button';
        again.addEventListener('click',()=>void load());items.replaceChildren(again);
      }
    }
  }
  async function decide(id,decision){
    if(!visible(admin,adminBox)||reviewing||!uuid.test(id))return;
    if(decision==='discarded'&&!window.confirm('¿Descartar esta sugerencia? Podrás verla en Descartadas.'))return;
    const now=adminEpoch;
    reviewing=true;
    adminBox.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{
      const {data,error}=await api.rpc('ap_admin_suggestion_review',{p_id:id,p_decision:decision});
      if(now!==adminEpoch||!visible(admin,adminBox))return;
      if(error)throw error;
      await load(data===true?(decision==='applied'?'Sugerencia marcada como aplicada.':'Sugerencia descartada.'):'Esta sugerencia ya había sido revisada.');
    }catch{
      if(now===adminEpoch&&visible(admin,adminBox))adminStatus.textContent='No se pudo guardar la decisión. Intenta otra vez.';
    }finally{
      reviewing=false;adminBox.querySelectorAll('button').forEach(b=>b.disabled=false);
    }
  }
  function openAdmin(){
    if(admin.hidden||adminBox.open)return;
    adminFocus=document.activeElement;
    filter='pending';offset=0;selected();
    adminBox.showModal();void load();
  }
  window.apSuggestions={openAdmin};
  adminOpener?.addEventListener('click',openAdmin);
  adminBox.querySelector('[data-aps-close]').addEventListener('click',()=>{if(!reviewing)adminBox.close();});
  adminBox.addEventListener('cancel',event=>{if(reviewing)event.preventDefault();});
  adminBox.addEventListener('close',()=>{
    ++adminEpoch;
    if(!admin.hidden&&adminFocus?.isConnected&&!adminFocus.closest('dialog:not([open]),[hidden]'))adminFocus.focus();
    adminFocus=null;items.replaceChildren();
  });
  for(const button of filters)button.addEventListener('click',()=>{
    const option=button.dataset.apsFilter;
    if(reviewing||!Object.hasOwn(labels,option))return;
    filter=option;offset=0;selected();void load();
  });
  prev.addEventListener('click',()=>{if(!reviewing){offset=Math.max(0,offset-25);void load();}});
  next.addEventListener('click',()=>{if(!reviewing){offset+=25;void load();}});
  new MutationObserver(()=>{
    if(customer.hidden){
      ++customerEpoch;request=null;form.reset();clientStatus.textContent='';
      if(clientBox.open)clientBox.close();
    }
  }).observe(customer,{attributes:true,attributeFilter:['hidden']});
  new MutationObserver(()=>{if(admin.hidden&&adminBox.open)adminBox.close();}).observe(admin,{attributes:true,attributeFilter:['hidden']});
})();
