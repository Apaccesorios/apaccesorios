/* Los datos bancarios se obtienen únicamente desde un pedido ya reservado. */
(()=>{
  'use strict';
  const format=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0,maximumFractionDigits:2});
  const hour=new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'});
  let pending=null, currentUser=null, db=null, drawer=null, transferGeneration=0, stopExpiry=()=>{};
  const el=(tag,label='',className='')=>{const node=document.createElement(tag);node.textContent=label;if(className)node.className=className;return node;};
  async function rpc(name,args){
    const {data,error}=await db.rpc(name,args);
    if(error) throw error;
    return data;
  }
  const saleIdPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  function normalize(data){return Array.isArray(data)?data[0]:data;}
  function reset(){
    stopExpiry();++transferGeneration;pending=null;currentUser=null;
    if(drawer?.open) drawer.close();
    drawer?.replaceChildren();
  }
  function init(client){db=client;return api;}
  async function reserve(userId,args){
    if(currentUser!==userId){reset();currentUser=userId;}
    const canonical=JSON.stringify({...args,p_products:args.p_products.slice().sort((a,b)=>a.product_id.localeCompare(b.product_id))});
    if(!pending || pending.canonical!==canonical) pending={canonical,id:crypto.randomUUID()};
    const generation=transferGeneration;
    const data=normalize(await rpc('ap_transfer_reserve',{...args,p_request_id:pending.id}));
    if(transferGeneration!==generation) throw new Error('La sesión cambió. Consulta Mis pedidos antes de continuar.');
    const total=typeof data?.total==='number'||typeof data?.total==='string'?Number(data.total):NaN;
    if(typeof data?.sale_id!=='string'||!saleIdPattern.test(data.sale_id)||
       !Number.isFinite(total)||total<=0||!Object.hasOwn(statuses,data.state)||
       typeof data.expires_at!=='string'||!Number.isFinite(Date.parse(data.expires_at))){
      throw new Error('No pudimos comprobar la reserva. Revisa Mis pedidos antes de pagar.');
    }
    pending=null;
    return data;
  }
  function button(label,handler,className='secondary-btn'){
    const b=el('button',label,className);b.type='button';b.addEventListener('click',handler);return b;
  }
  const statuses={awaiting_payment:'Pago pendiente',proof_pending:'Comprobante en revisión',proof_rejected:'Comprobante no aprobado',approved:'Pago verificado',expired:'Reserva vencida',cancelled:'Reserva cancelada',late_review:'Pago fuera de plazo en revisión',late_resolved:'Caso fuera de plazo atendido'};
  function kick(drawerId,title){
    stopExpiry();
    drawer ||= el('dialog','','ap-profile-dialog ap-transfer-dialog');
    if(!drawer.isConnected)document.body.append(drawer);
    const top=el('header','','ap-profile-head');
    const heading=el('h2',title);heading.id=drawerId;
    const close=button('Cerrar',()=>drawer.close());
    top.append(heading,close);
    const body=el('section','','ap-transfer-body');
    drawer.replaceChildren(top,body);
    drawer.setAttribute('aria-labelledby',drawerId);
    drawer.addEventListener('close',()=>{if(!drawer.open){stopExpiry();drawer.replaceChildren();}},{once:true});
    if(!drawer.open)drawer.showModal();
    return body;
  }
  function render(body,data,onChange){
    if(!data?.sale_id)throw new Error('No fue posible recuperar la reserva.');
    const saleId=data.sale_id;
    stopExpiry();
    const deadline=Date.parse(data.expires_at||'');
    const payable=['awaiting_payment','proof_rejected'].includes(data.state);
    const canPay=payable&&Number.isFinite(deadline)&&deadline>Date.now();
    const preserveProof=payable||['expired','cancelled'].includes(data.state);
    const stateLine=el('p',statuses[data.state]||'Consulta el estado en Mis pedidos');
    const notice=el('p','','muted');
    notice.setAttribute('role','status');notice.hidden=true;
    const paymentNodes=[];
    let cancelControl=null, busy=false, paymentHidden=false;
    const active=()=>body.isConnected&&drawer?.open;
    const hidePayment=(label,message)=>{
      paymentHidden=true;
      paymentNodes.splice(0).forEach(node=>node.remove());
      if(label)stateLine.textContent=label;
      notice.textContent=message;notice.hidden=false;
    };
    const expire=()=>hidePayment('Reserva vencida','Esta reserva ya no está activa. No transfieras. Si ya pagaste, envía el comprobante para revisión.');
    body.replaceChildren(
      el('p','Pedido #'+String(saleId).slice(0,8),'eyebrow'),
      stateLine,
      el('strong','Total de productos: '+format.format(Number(data.total))),
      el('p','Puedes volver a esta reserva en Mis pedidos. Si ya pagaste, no hagas otra transferencia.','muted'),
      notice
    );
    if(data.shipping_scope==='national') body.append(el('p','El flete no está incluido. Lo pagas a la transportadora al recibir.','muted'));
    if(data.state==='proof_rejected' && data.note)body.append(el('p','Motivo: '+data.note));
    if(canPay && data.payment_method){
      const method=data.payment_method;
      const reference=el('dl','','ap-transfer-details');
      [['Medio de pago',method.name],['Entidad',method.entity],['Tipo de cuenta',method.account_type],['Número de cuenta',method.account_number],['Titular',method.account_holder],['Instrucciones',method.instructions]].forEach(([key,val])=>{
        if(val)reference.append(el('dt',key),el('dd',String(val)));
      });
      paymentNodes.push(el('p',data.state==='proof_rejected'?'Envía una foto legible del comprobante. No vuelvas a transferir sin revisar el motivo.':'Transfiere el valor exacto y guarda el comprobante.'));
      paymentNodes.push(el('p','Reserva vigente hasta '+hour.format(deadline)+ ' (hora de Colombia).'));
      paymentNodes.push(reference);
      if(method.account_number&&navigator.clipboard)paymentNodes.push(button('Copiar número de cuenta',async (event)=>{
        const control=event.currentTarget;
        if(Date.now()>=deadline){expire();return;}
        try{await navigator.clipboard.writeText(String(method.account_number));control.textContent='Número copiado';}
        catch{control.textContent='No se pudo copiar. Selecciona el número.';}
      }));
    }
    body.append(...paymentNodes);
    if(data.state==='expired'||(payable&&Number.isFinite(deadline)&&!canPay))expire();
    if(payable&&!Number.isFinite(deadline))hidePayment('Vigencia sin confirmar','No transfieras hasta verificar la reserva en Mis pedidos. Si ya pagaste, puedes adjuntar el comprobante.');
    if(data.state==='cancelled')hidePayment(null,'Esta reserva está cancelada. No transfieras. Si ya pagaste, envía el comprobante para revisión.');
    if(preserveProof){
      const form=el('form','','ap-transfer-proof');
      const file=document.createElement('input');
      file.type='file';file.id='apTransferProof';file.accept='image/*';file.required=true;
      const label=el('label','Foto del comprobante');label.htmlFor=file.id;
      const hint=el('p','JPG, PNG o WebP, hasta 5 MB. Si tu iPhone no abre la foto, adjunta una captura del comprobante.','muted');
      const choose=button('Ya pagué · Adjuntar foto',()=>file.click(),'primary-btn');
      body.insertBefore(choose,body.children[3]||null);
      const feedback=el('p','','message');feedback.setAttribute('role','status');
      const send=el('button','Enviar comprobante','primary-btn');send.type='submit';
      let upload=null;
      form.append(label,file,hint,send,feedback);
      file.addEventListener('change',()=>{upload=null;if(file.files?.[0]){feedback.textContent='Foto seleccionada. Toca Enviar comprobante.';form.scrollIntoView({block:'nearest'});}});
      form.addEventListener('submit',async event=>{
        event.preventDefault();
        if(send.disabled||busy)return;
        const chosen=file.files?.[0];
        if(!chosen){feedback.textContent='Adjunta la foto antes de enviarla.';return;}
        const generation=transferGeneration;
        const active=()=>generation===transferGeneration&&body.isConnected&&drawer?.open;
        busy=true;send.disabled=true;file.disabled=true;choose.disabled=true;
        if(cancelControl)cancelControl.disabled=true;
        try{
          const auth=await db.auth.getUser();
          if(!active())return;
          const uid=auth.data?.user?.id;
          if(!uid||auth.error)throw new Error('Inicia sesión para enviar el comprobante.');
          if(!upload||upload.file!==chosen){
            const prepared=await window.apPurchaseProof.prepare(chosen);
            if(!active())return;
            upload={file:chosen,image:prepared.image,path:uid+'/'+crypto.randomUUID()+'.'+prepared.extension,uploaded:false};
          }
          if(!upload.uploaded){
            feedback.textContent='Subiendo la imagen…';
            const result=await db.storage.from('comprobantes_compras').upload(upload.path,upload.image,{upsert:false,contentType:upload.image.type});
            if(!active())return;
            if(result.error&&!['409','Duplicate','ResourceAlreadyExists','KeyAlreadyExists'].includes(String(result.error.statusCode||result.error.code||'')))
              throw new Error('No logramos subir la imagen. Vuelve a intentar.');
            upload.uploaded=true;
          }
          if(!active())return;
          feedback.textContent='Registrando el comprobante…';
          const saved=normalize(await rpc('ap_transfer_attach_proof',{p_sale_id:saleId,p_proof_path:upload.path}));
          if(saved?.sale_id!==saleId||!['proof_pending','approved','late_review','late_resolved'].includes(saved.state))throw new Error('No pudimos confirmar el envío. Revisa Mis pedidos antes de volver a intentar.');
          if(!active())return;
          render(body,{...data,...saved},onChange);onChange?.();
        }catch(error){
          if(active())feedback.textContent=error.message||'No se pudo registrar el comprobante. Revisa la conexión y vuelve a intentar.';
        }finally{busy=false;send.disabled=false;file.disabled=false;choose.disabled=false;if(cancelControl)cancelControl.disabled=false;}
      });
      body.append(form);
    }
    if(data.state==='awaiting_payment'&&canPay){
      cancelControl=button('Cancelar reserva sin pagar',async event=>{
        const control=event.currentTarget;
        if(busy)return;
        if(Date.now()>=deadline){expire();return;}
        if(!confirm('¿Confirmas que no has transferido? Si ya pagaste, envía el comprobante en lugar de cancelar.'))return;
        if(Date.now()>=deadline){expire();return;}
        busy=true;control.disabled=true;
        try{
          let result=null;
          try{result=normalize(await rpc('ap_transfer_cancel',{p_sale_id:saleId}));}catch{}
          if(!active())return;
          const matches=value=>value?.sale_id===saleId&&Object.hasOwn(statuses,value.state);
          if(!matches(result)||!['cancelled','expired'].includes(result.state)){
            try{result=normalize(await rpc('ap_transfer_get',{p_sale_id:saleId}));}catch{result=null;}
          }
          if(!active())return;
          if(matches(result)&&!['awaiting_payment','proof_rejected'].includes(result.state)){
            if(result.state==='expired'){
              expire();onChange?.();return;
            }
            render(body,{...data,...result},onChange);onChange?.();return;
          }
          hidePayment('Cancelación sin confirmar','No pudimos confirmar la cancelación. No transfieras. Consulta el estado en Mis pedidos.');
        }finally{busy=false;control.disabled=false;}
      });
      paymentNodes.push(cancelControl);body.append(cancelControl);
    }
    if(canPay){
      let timer;
      const check=()=>{
        clearTimeout(timer);
        if(!active())return;
        const remaining=deadline-Date.now();
        if(remaining<=0){
          // Never replace the proof form or override a more recent cancellation result.
          if(!paymentHidden)expire();
          return;
        }
        timer=setTimeout(check,Math.min(remaining,2147483647));
      };
      document.addEventListener('visibilitychange',check);
      window.addEventListener('pageshow',check);
      window.addEventListener('focus',check);
      stopExpiry=()=>{
        clearTimeout(timer);
        document.removeEventListener('visibilitychange',check);
        window.removeEventListener('pageshow',check);
        window.removeEventListener('focus',check);
      };
      check();
    }
  }
  async function open(idOrData,onChange,scope){
    const body=kick('apTransferTitle','Pago por transferencia');
    try{
      if(typeof idOrData==='string')body.append(el('p','Consultando la reserva…','muted'));
      const data=typeof idOrData==='string'?normalize(await rpc('ap_transfer_get',{p_sale_id:idOrData})):idOrData;
      if(body.isConnected&&drawer.open){
        if(typeof idOrData==='string'&&data?.sale_id!==idOrData)throw new Error('No pudimos comprobar la reserva. No transfieras.');
        render(body,{...data,shipping_scope:data?.shipping_scope||scope},onChange);
      }
    }catch(error){
      if(body.isConnected)body.replaceChildren(el('p',error.message||'No pudimos consultar la reserva. No hagas otra transferencia.','message'));
    }
  }
  async function loadOrders(orders){
    const rows=await rpc('ap_transfer_overview');
    const map=new Map((rows||[]).map(r=>[r.sale_id,r]));
    for(const order of orders)order.apTransfer=map.get(order.id)||null;
  }
  function customerBox(card,order,refresh){
    const data=order.apTransfer;
    if(!data)return;
    const node=el('section','','ap-transfer-order');
    node.append(el('p','Transferencia: '+(statuses[data.state]||'Consulta el pago')));
    const canAttach=['awaiting_payment','proof_rejected','expired','cancelled'].includes(data.state);
    if(canAttach)node.append(button('Adjuntar comprobante',()=>open(order.id,refresh,order.shipping_scope),'primary-btn'));
    node.append(button(['proof_pending','approved','late_review','late_resolved'].includes(data.state)?'Ver estado del pago':'Ver reserva y comprobante',()=>open(order.id,refresh,order.shipping_scope)));
    card.append(node);
  }
  async function adminFlags(orders){
    const ids=orders.filter(o=>o.payment_mode==='transferencia').map(o=>o.id);
    for(let i=0;i<ids.length;i+=50){
      const flags=await rpc('ap_transfer_admin_flags',{p_sales:ids.slice(i,i+50)});
      const map=new Map((flags||[]).map(f=>[typeof f==='string'?f:f.sale_id,f]));
      for(const row of orders){if(map.has(row.id))row.apTransfer=map.get(row.id);}
    }
  }
  async function approve(order,approveOld){
    if(!order.apTransfer)return approveOld();
    const amount=prompt('Revisa el movimiento en tu banco. Indica el valor efectivamente recibido en pesos (sin separador de miles).');
    if(amount===null)return null;
    const value=amount.trim().replace(',','.');
    if(!/^\d+(\.\d{1,2})?$/.test(value)||Number(value)<=0)throw new Error('Ingresa un valor válido en pesos.');
    const reference=prompt('Escribe la referencia del movimiento que aparece en tu banco. No escribas el número de cuenta ni la cédula.');
    if(reference===null)return null;
    if(!reference.trim())throw new Error('Falta la referencia del movimiento.');
    return db.rpc('ap_transfer_admin_approve',{p_sale_id:order.id,p_received_total:Number(value),p_bank_reference:reference.trim()});
  }
  function lateQueue(){
    const body=kick('apTransferLateTitle','Pagos fuera de plazo');
    body.append(el('p','Estos pagos no reactivan pedidos. Verifica el movimiento en tu banco, resuelve el caso y registra el resultado.','muted'));
    const target=el('div');
    body.append(target);
    async function load(offset){
      target.replaceChildren(el('p','Consultando casos…','muted'));
      try{
        const rows=await rpc('ap_transfer_admin_late',{p_offset:offset});
        if(!target.isConnected)return;
        target.replaceChildren();
        if(!rows?.length)target.append(el('p','No hay casos en esta página.','muted'));
        for(const row of rows||[]){
          const box=el('article','','ap-transfer-order');
          box.append(el('strong','Pedido #'+String(row.sale_id).slice(0,8)),el('p','Total original: '+format.format(Number(row.total))));
          const status=el('p','','message');status.setAttribute('role','status');
          if(row.proof_path)box.append(button('Abrir comprobante',async ()=>{
            try{
              const {data,error}=await db.storage.from('comprobantes_compras').createSignedUrl(row.proof_path,60);
              if(error||!data?.signedUrl)throw new Error();
              const link=document.createElement('a');link.href=data.signedUrl;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Ver la imagen del comprobante';status.replaceChildren(link);
            }catch{status.textContent='No fue posible abrir el comprobante.';}
          }));
          if(row.status==='late_review')box.append(button('Registrar resolución',async event=>{
            const note=prompt('Indica cómo resolviste este caso. Esto no mueve dinero ni reactiva el pedido.');
            if(note===null||!note.trim())return;
            const control=event.currentTarget;control.disabled=true;
            try{await rpc('ap_transfer_admin_resolve_late',{p_sale_id:row.sale_id,p_note:note.trim()});await load(offset);}
            catch(error){status.textContent=error.message||'No se pudo guardar el resultado.';control.disabled=false;}
          }));
          box.append(status);
          target.append(box);
        }
        if(offset>0)target.append(button('Página anterior',()=>load(Math.max(0,offset-25))));
        if(rows?.length>=25)target.append(button('Página siguiente',()=>load(offset+25)));
      }catch(error){target.replaceChildren(el('p',error.message||'No pudimos consultar los casos.','message'));}
    }
    void load(0);
  }
  const api={init,reserve,open,reset,loadOrders,customerBox,adminFlags,approve,lateQueue};
  window.apTransfer=api;
})();
