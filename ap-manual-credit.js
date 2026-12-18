(() => {
  'use strict';
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const fmt=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2});
  const el=(tag,text='',className='')=>{const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n;};
  const admin=document.getElementById('adminSection');
  function mount(host,client,onSaved){
    if(!host||!uuid.test(client?.id??'')||!admin||admin.hidden)return;
    const card=el('details','','metric');
    const summary=el('summary','Asignar cupo manual');
    const about=el('p','Para clientes conocidos. Puedes dejarles cupo disponible sin que envíen una solicitud. Esto no desembolsa dinero ni crea un pedido.','muted');
    const balances=el('p','','muted');
    const form=el('form');
    const amt=el('input');
    amt.type='text';amt.inputMode='decimal';amt.maxLength=14;amt.required=true;amt.id='apManualAvailable';amt.placeholder='Ejemplo: 100000';
    const label=el('label','Cupo disponible que quieres dejar (COP)');label.htmlFor=amt.id;
    const reason=el('textarea');reason.id='apManualReason';reason.maxLength=300;reason.required=true;reason.rows=2;reason.placeholder='Ejemplo: cliente conocido, acuerdo confirmado';
    const reasonLabel=el('label','Motivo (queda en el historial interno)');reasonLabel.htmlFor=reason.id;
    const preview=el('p','','muted');preview.setAttribute('aria-live','polite');
    const submit=el('button','Confirmar cupo manual','primary-btn');submit.type='submit';submit.disabled=true;
    const status=el('p','','message');status.setAttribute('role','status');
    form.append(label,amt,reasonLabel,reason,preview,submit,status);
    card.append(summary,about,balances,form);host.replaceChildren(card);
    let ready=false,busy=false,account=null;
    const live=()=>host.isConnected&&!host.closest('[hidden]')&&!admin.hidden;
    const amount=()=>{
      const s=amt.value.trim().replace(',','.');
      return /^\d{1,10}(?:\.\d{1,2})?$/.test(s)&&Number(s)>0?Number(s):null;
    };
    const pending=() => ready&&account&&account.account_status!=='active';
    function paint(){
      const n=amount(), used=Number(account?.used_balance||0), previous=Number(account?.approved_limit||0);
      const proposed=n===null?null:Math.round((used+n)*100)/100;
      const reducing=proposed!==null&&proposed<previous;
      submit.disabled=!ready||busy||!!pending()||n===null||reducing||reason.value.trim().length<3;
      preview.textContent=!ready||n===null?'Escribe el valor sin separador de miles.':
        reducing?'Esta opción no reduce un cupo ya aprobado.':
        'Dejarías '+fmt.format(n)+' disponibles. Con '+fmt.format(used)+' utilizados, el cupo total sería '+fmt.format(proposed)+'.';
      if(pending())preview.textContent='La cuenta no está activa. Esta opción no la reactiva ni levanta restricciones.';
    }
    async function load(){
      ready=false;submit.disabled=true;balances.textContent='Consultando el cupo actual…';
      try{
        const {data,error}=await supabaseClient.from('credit_accounts')
          .select('approved_limit,used_balance,available_balance,account_status').eq('customer_id',client.id).maybeSingle();
        if(!live())return;
        if(error)throw error;
        account=data??null;ready=true;
        balances.textContent=account?'Cupo actual: '+fmt.format(Number(account.approved_limit))+
          ' · Utilizado: '+fmt.format(Number(account.used_balance))+' · Disponible: '+fmt.format(Number(account.available_balance))+'.':
          'Este cliente todavía no tiene un cupo.';
      }catch{
        if(!live())return;
        const retry=el('button','Reintentar consulta','secondary-btn');retry.type='button';retry.onclick=()=>void load();
        balances.replaceChildren(document.createTextNode('No pudimos verificar el cupo. '),retry);
      }finally{paint();}
    }
    card.addEventListener('toggle',()=>{if(card.open&&!ready&&!busy)void load();});
    for(const input of [amt,reason])input.addEventListener('input',paint);
    form.addEventListener('submit',async(event)=>{
      event.preventDefault();
      if(!live()||busy||submit.disabled)return;
      const n=amount(),note=reason.value.trim();
      if(n===null||note.length<3)return;
      if(!window.confirm('¿Dejar '+fmt.format(n)+' disponibles para '+String(client.full_name||'este cliente')+'? No se enviará dinero.'))return;
      busy=true;paint();status.textContent='Guardando cupo…';
      try{
        const {data,error}=await supabaseClient.rpc('ap_admin_establecer_cupo_manual',{
          p_customer_id:client.id,p_available:n,p_reason:note
        });
        if(!live())return;
        if(error)throw error;
        if(!data?.account_id)throw Error();
        status.textContent='Cupo disponible: '+fmt.format(Number(data.available_balance))+'. '+(data.changed?'El ajuste quedó registrado.':'El cupo ya tenía ese valor.');
        amt.value='';reason.value='';await load();
        if(live())onSaved?.();
      }catch(error){
        if(!live())return;
        status.textContent=error?.code==='42501'?'No tienes permiso para asignar este cupo.':
          error?.code==='22023'||error?.code==='P0001'?(error.message||'No se puede asignar este cupo.'):
          'No pudimos guardar el cupo. Consulta el saldo antes de reintentar.';
      }finally{busy=false;paint();}
    });
  }
  window.apManualCredit={mount};
})();
