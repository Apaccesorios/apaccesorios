(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const card=byId('apTrackCard'),status=byId('apTrackStatus'),refresh=byId('apTrackRefresh');
  const secret=/^#pedido=([a-f0-9]{64})$/.exec(location.hash)?.[1];
  const states=[['pending','Recibido · Pendiente de confirmación'],['confirmed','Confirmado'],
    ['preparing','En proceso de envío'],['shipped','Despachado · Pendiente de entrega'],['delivered','Entregado']];
  const base='https://edazffbsoslkwprogdiv.supabase.co';
  const key='sb_publishable_5BYHRIsSwOUJ0mm_O6HLIw_qJPDg5r2';
  async function check(){
    card.hidden=true;
    if(!secret){
      status.textContent='El enlace de seguimiento está incompleto. Abre el enlace completo que guardaste.';
      refresh.disabled=true;
      return;
    }
    status.textContent='Consultando el pedido…';refresh.disabled=true;
    try{
      const response=await fetch(base+'/rest/v1/rpc/ap_guest_tracking_status',{
        method:'POST',headers:{apikey:key,'Content-Profile':'public','Content-Type':'application/json'},
        body:JSON.stringify({p_secret:secret}),cache:'no-store',referrerPolicy:'no-referrer',
        credentials:'omit',signal:AbortSignal.timeout(10000)
      });
      if(!response.ok)throw Error('request');
      const value=await response.json();
      const position=states.findIndex(([id])=>id===value?.status);
      if(!value||!/^[0-9a-f]{8}$/.test(value.reference)||(position<0&&value.status!=='cancelled')){
        status.textContent='Este enlace venció, se reemplazó o ya no está disponible.';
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
      status.textContent='Estado actualizado.';
      card.hidden=false;
    }catch{status.textContent='No pudimos consultar el estado. Revisa tu conexión y vuelve a intentar.';}
    finally{refresh.disabled=false;}
  }
  refresh.addEventListener('click',check);
  void check();
})();
