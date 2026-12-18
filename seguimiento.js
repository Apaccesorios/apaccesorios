(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const card=byId('apTrackCard'),status=byId('apTrackStatus'),refresh=byId('apTrackRefresh');
  const secret=/^#pedido=([a-f0-9]{64})$/.exec(location.hash)?.[1];
  const states=[['pending','Recibido · Pendiente de confirmación'],['confirmed','Confirmado'],
    ['preparing','En proceso de envío'],['shipped','Despachado · Pendiente de entrega'],['delivered','Entregado']];
  const guide=byId('apTrackGuide'), carrier=byId('apTrackCarrier'), number=byId('apTrackGuideNumber');
  const copyGuide=byId('apTrackCopyGuide'),copyStatus=byId('apTrackCopyStatus');
  copyGuide.addEventListener('click',async()=>{
    const value=number.value;
    if(!value||guide.hidden)return;
    try{
      await navigator.clipboard.writeText(value);
      if(value===number.value&&!guide.hidden)copyStatus.textContent='Guía copiada.';
    }catch{
      if(value!==number.value||guide.hidden)return;
      number.focus();number.select();
      copyStatus.textContent='Seleccionamos la guía para que puedas copiarla.';
    }
  });
  const carriers=new Set(['Servientrega','Inter Rapidísimo','Coordinadora','Envía','TCC','4-72','Deprisa']);
  const base='https://edazffbsoslkwprogdiv.supabase.co';
  const key='sb_publishable_5BYHRIsSwOUJ0mm_O6HLIw_qJPDg5r2';
  async function check(){
    refresh.textContent='Actualizar estado';
    card.hidden=true;guide.hidden=true;carrier.textContent='';number.value='';copyStatus.textContent='';
    if(!secret){
      status.textContent='El enlace de seguimiento está incompleto. Abre el enlace completo que guardaste.';
      refresh.disabled=true;
      return;
    }
    status.textContent='Consultando el pedido…';refresh.disabled=true;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetch(base+'/rest/v1/rpc/ap_guest_tracking_status',{
        method:'POST',headers:{apikey:key,'Content-Profile':'public','Content-Type':'application/json'},
        body:JSON.stringify({p_secret:secret}),cache:'no-store',referrerPolicy:'no-referrer',
        credentials:'omit',signal:controller.signal
      });
      if(!response.ok)throw Error('request');
      const value=await response.json();
      const position=states.findIndex(([id])=>id===value?.status);
      if(!value||!/^[0-9a-f]{8}$/.test(value.reference)||(position<0&&value.status!=='cancelled')){
        status.textContent='Este enlace venció, se reemplazó o se desactivó. Usa el último que guardaste o pide ayuda antes de crear otro pedido o repetir el pago.';
        return;
      }
      byId('apTrackReference').textContent='Pedido #'+value.reference;
      const steps=byId('apTrackSteps');
      steps.replaceChildren(...(position>=0?states:[]).map(([,label],i)=>{
        const li=document.createElement('li');
        li.textContent=label;
        if(i===position)li.setAttribute('aria-current','step');
        return li;
      }));
      byId('apTrackNote').textContent=value.status==='cancelled'?'Este pedido fue cancelado.':
        value.status==='shipped'?'Estate pendiente para recibirlo. Para confirmar la entrega, usa Mis pedidos en tu pestaña original.':'';
      if(['shipped','delivered'].includes(value.status)&&carriers.has(value.carrier)
        && typeof value.guide_number==='string' && /^[A-Z0-9][A-Z0-9-]{4,30}[A-Z0-9]$/.test(value.guide_number)
        && /[0-9]/.test(value.guide_number)){
        carrier.textContent=value.carrier;number.value=value.guide_number;guide.hidden=false;
      }
      status.textContent='Estado actualizado.';
      card.hidden=false;
    }catch{status.textContent='No pudimos comprobar el estado. Revisa tu conexión y selecciona Reintentar.';refresh.textContent='Reintentar';}
    finally{clearTimeout(timeout);refresh.disabled=false;}
  }
  refresh.addEventListener('click',check);
  void check();
})();
