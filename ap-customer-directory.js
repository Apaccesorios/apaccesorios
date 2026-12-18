(() => {
  'use strict';
  const view=document.getElementById('adminCustomersView'), admin=document.getElementById('adminSection');
  const filter=document.getElementById('apDirectoryFilter'), msg=document.getElementById('apDirectoryMessage');
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  if(!view||!admin||!filter||!msg||typeof supabaseClient==='undefined')return;
  const categories={registered:'Cuenta registrada',guest:'Compra de invitado',other:'Otro registro'};
  let version=0,flags=new Map(),ready=false;
  const open=()=>!view.hidden&&!admin.hidden;
  const valid=row=>uuid.test(row?.id)&&Object.hasOwn(categories,row?.kind)&&typeof row.hidden==='boolean';
  const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
  const button=(text,fn,cls='secondary-btn')=>{const b=el('button',text,cls);b.type='button';if(fn)b.addEventListener('click',fn);return b;};
  function begin(){
    const token=++version;
    flags.clear();ready=false;filter.disabled=true;msg.textContent='Clasificando el directorio…';
    return token;
  }
  function isCurrent(token){return token===version&&open();}
  function complete(token,data){
    if(!isCurrent(token))return false;
    ready=Array.isArray(data);
    flags=new Map(ready?data.filter(valid).map(x=>[x.id,x]):[]);
    filter.disabled=!ready;
    msg.textContent=ready?'':'No pudimos separar el directorio. No se mostraron fichas hasta poder verificarlas.';
    return true;
  }
  function reset(){
    ++version; flags.clear(); ready=false;filter.disabled=true;filter.value='registered';msg.textContent='';
    const target=document.getElementById('adminCustomerDetail');if(target){target.hidden=true;target.replaceChildren();}
    const list=document.getElementById('adminCustomersList');if(list){list.hidden=false;list.replaceChildren();}
  }
  function select(rows){
    if(!ready)return [];
    return rows.filter(customer=>{
      const r=flags.get(customer.id);
      if(!r)return false;
      if(filter.value==='hidden')return r.hidden;
      if(r.hidden)return false;
      if(filter.value==='credit')return r.kind==='registered'&&r.credit_active===true;
      return r.kind===filter.value;
    });
  }
  function empty(){
    if(!ready)return 'No pudimos verificar qué fichas corresponden a esta vista.';
    return {registered:'No hay cuentas registradas en esta vista.',guest:'No hay registros de invitado en esta vista.',other:'No hay otros registros en esta vista.',credit:'No hay clientes con cupo aprobado en esta vista.',hidden:'No hay fichas quitadas del directorio.'}[filter.value];
  }
  function mount(host,customer,onSaved){
    const row=flags.get(customer?.id);
    if(!host||!row||!open())return;
    const token=version;
    const live=()=>isCurrent(token)&&host.isConnected&&!host.closest('[hidden]');
    const details=el('details','','ap-dir-manage');
    const summary=el('summary',row.hidden?'Restaurar ficha al directorio':'Quitar del directorio');
    const about=el('p',row.hidden?'La ficha volverá a su vista correspondiente.':'Elimina esta ficha de la vista activa. La cuenta y los pedidos, pagos y créditos se conservan. Puedes restaurarla después.','muted');
    const form=el('form');
    const state=el('p','','muted');state.setAttribute('role','status');
    const reason=el('textarea');reason.rows=2;reason.maxLength=300;reason.minLength=3;reason.required=!row.hidden;
    reason.id='apDirectoryReason';
    const why=el('label','Motivo interno');why.htmlFor=reason.id;
    const send=button(row.hidden?'Confirmar restauración':'Confirmar: quitar del directorio',null,'primary-btn');send.type='submit';
    const cancel=button('Cancelar',()=>{details.open=false;reason.value='';state.textContent='';summary.focus({preventScroll:true});});
    const controls=el('div','','ap-dir-actions');controls.append(cancel,send);
    if(!row.hidden)form.append(why,reason);
    form.append(controls,state);details.append(summary,about,form);host.replaceChildren(details);
    let busy=false;
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(!live()||busy||!details.open||!form.reportValidity())return;
      const note=reason.value.trim();
      if(!row.hidden&&note.length<3){state.textContent='Escribe un motivo de al menos tres caracteres.';reason.focus();return;}
      busy=true;[send,cancel,reason].forEach(n=>n.disabled=true);state.textContent='Guardando…';
      try{
        const {data,error}=await supabaseClient.rpc('ap_admin_customer_directory_set',{p_customer_id:row.id,p_hidden:!row.hidden,p_reason:row.hidden?null:note});
        if(!live())return;
        if(error||!valid(data)||data.id!==row.id||data.hidden===row.hidden)throw Error();
        flags.set(row.id,data);
        onSaved?.();
        msg.textContent=data.hidden?'Ficha quitada del directorio. Se conservó el historial.':'Ficha restaurada en su vista correspondiente.';
        filter.focus({preventScroll:true});
      }catch{if(live())state.textContent='No pudimos confirmar el cambio. Actualiza la lista antes de reintentar.';}
      finally{busy=false;[send,cancel,reason].forEach(n=>n.disabled=false);}
    });
  }
  filter.addEventListener('change',()=>{
    if(!open())return;
    const detail=document.getElementById('adminCustomerDetail'),list=document.getElementById('adminCustomersList');
    if(detail){detail.hidden=true;detail.replaceChildren();}
    if(list)list.hidden=false;
    msg.textContent='';mostrarClientesAdmin();
  });
  document.getElementById('apDirectoryReload')?.addEventListener('click',()=>{if(open())void cargarClientes();});
  window.apCustomerDirectory={begin,isCurrent,complete,reset,select,empty,mount};
})();
