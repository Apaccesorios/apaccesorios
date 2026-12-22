(() => {
  'use strict';
  if (typeof supabaseClient === 'undefined') return;
  const api=supabaseClient;
  const mime={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  let context=null, confirmed=null, generation=0;
  function el(tag, cls, text){
    const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n
  }
  function button(label, primary=false){
    const b=el('button',primary?'primary-btn':'secondary-btn',label);b.type='button';return b
  }
  async function checkout(delivery,receiver){
    const node=document.querySelector('#apShippingCheckout');if(!node)return null;
    const token=++generation;context=null;confirmed=null;node.hidden=false;
    node.textContent='Consultando el destino del pedido…';
    try{
      const r=await api.rpc('ap_shipping_destination_context',{p_city:delivery.city});
      if(token!==generation)return null;
      if(r.error||!r.data?.shipping_scope)throw r.error||Error('destino no disponible');
      context=r.data;
      const city=context.shipping_city || 'Ciudad no registrada';
      node.replaceChildren(el('strong','',context.shipping_scope==='national'?'Envío nacional':'Domicilio en Cartago'),
        el('p','', 'Destino: '+city),
        el('p','','Dirección: '+delivery.address+' · Barrio: '+delivery.barrio),
        el('p','','Teléfono: '+delivery.phone),
        el('p','','Recibe: '+(receiver.name || 'Cualquier persona en la dirección de entrega')));
      if(delivery.reference)node.append(el('p','', 'Punto de referencia: '+delivery.reference));
      if(delivery.instructions)node.append(el('p','ap-delivery-note','Instrucciones: '+delivery.instructions));
      if(context.shipping_scope==='local'){
        const holiday=window.apHolidayDeliveryMessage?.();
        if(holiday)node.append(el('p','ap-delivery-note',holiday));
      }
      if(context.shipping_scope==='national'){
        node.append(el('p','muted',context.national_enabled
          ? 'Paga el producto por transferencia o consignación. Despachamos después de verificar el comprobante. El flete no está incluido: se lo pagas a la transportadora al recibir.'
          : 'El envío nacional no está habilitado en este momento. No transfieras para este pedido todavía.'));
      }
      return context;
    }catch{
      if(token===generation){
        node.textContent='No se pudo confirmar la ciudad de entrega. Vuelve al carrito y abre el pago nuevamente.';
        context={shipping_scope:'unknown',national_enabled:false};
      }
      return context;
    }
  }
  function reset(){
    generation++;context=null;confirmed=null;
    const node=document.querySelector('#apShippingCheckout');if(node){node.hidden=true;node.replaceChildren()}
  }
  function typedGuestGuide(orderId) {
    const details=el('details','ap-shipping-typed-guide');
    details.append(el('summary','','Datos para el enlace de seguimiento'));
    const status=el('p','muted');status.setAttribute('role','status');
    const form=el('form','ap-shipping-typed-guide-form');form.hidden=true;
    const carrier=el('select'), number=el('input');carrier.required=true;
    carrier.append(new Option('Selecciona una transportadora',''));
    for(const [code,name] of [['servientrega','Servientrega'],['interrapidisimo','Inter Rapidísimo'],
      ['coordinadora','Coordinadora'],['envia','Envía'],['tcc','TCC'],['472','4-72'],['deprisa','Deprisa']]){
      carrier.append(new Option(name,code));
    }
    number.type='text';number.required=true;number.maxLength=32;number.minLength=6;number.autocomplete='off';number.spellcheck=false;
    const carrierLabel=el('label','','Transportadora'), numberLabel=el('label','','Número de guía');
    carrierLabel.append(carrier);numberLabel.append(number);
    const confirmation=el('input');confirmation.type='checkbox';confirmation.required=true;
    const confirmLabel=el('label','ap-shipping-guide-confirm');confirmLabel.append(confirmation,
      el('span','','Confirmo que es el número de guía de este pedido, no un dato personal.'));
    const save=button('Guardar datos de seguimiento',true);save.type='submit';
    const clear=button('Quitar datos del enlace');clear.hidden=true;
    const retry=button('Reintentar');retry.hidden=true;
    form.append(el('p','muted','La transportadora y la guía podrán verse en el enlace privado después del despacho. No escribas nombres, teléfonos, direcciones ni enlaces. La foto de guía se guarda por separado.'),
      carrierLabel,numberLabel,confirmLabel,save,clear);
    details.append(status,retry,form);
    let loaded=false,busy=false,editable=true;
    function setBusy(value){
      busy=value;
      for(const control of [carrier,number,confirmation,save])control.disabled=value||!editable;
      clear.disabled=retry.disabled=value;
    }
    async function load(){
      if(busy||loaded||!details.open)return;
      setBusy(true);retry.hidden=true;status.textContent='Consultando datos de seguimiento…';
      try{
        const out=await api.rpc('ap_admin_guest_tracking_guide',{p_sale_id:orderId});
        if(out.error)throw out.error;
        if(!details.isConnected)return;
        loaded=true;
        if(!out.data){
          status.textContent='Esta opción es para pedidos nacionales de invitados con pago verificado.';return;
        }
        editable=out.data.editable!==false;confirmLabel.hidden=save.hidden=!editable;
        carrier.value=out.data.carrier||'';number.value=out.data.guide_number||'';
        clear.hidden=!number.value;form.hidden=false;status.textContent='';
      }catch{status.textContent='No pudimos consultar los datos. Intenta nuevamente.';retry.hidden=false;}
      finally{setBusy(false);}
    }
    async function store(remove){
      if(busy||!loaded||form.hidden||(!remove&&!editable))return;
      const guide=number.value.trim().toUpperCase();
      if(!remove&&(!confirmation.checked||!/^[A-Z0-9][A-Z0-9-]{4,30}[A-Z0-9]$/.test(guide)||!/[0-9]/.test(guide))){
        status.textContent='Escribe de 6 a 32 caracteres: números, letras o guiones. Confirma que es la guía del pedido.';return;
      }
      setBusy(true);status.textContent='Guardando…';
      try{
        const out=await api.rpc('ap_admin_save_guest_tracking_guide',{p_sale_id:orderId,
          p_carrier:remove?null:carrier.value,p_guide:remove?null:guide,p_remove:remove});
        if(out.error||out.data!==true)throw out.error||Error('save');
        if(!details.isConnected)return;
        confirmation.checked=false;
        if(remove){carrier.value='';number.value='';clear.hidden=true;status.textContent='Datos retirados del enlace.';}
        else{number.value=guide;clear.hidden=false;status.textContent='Datos guardados. Se muestran después del despacho.';}
      }catch{status.textContent='No se pudo guardar. Revisa que el pedido tenga el pago verificado e intenta de nuevo.';}
      finally{setBusy(false);}
    }
    details.addEventListener('toggle',()=>{if(details.open)void load();});
    retry.onclick=()=>void load();
    form.onsubmit=event=>{event.preventDefault();if(form.reportValidity())void store(false);};
    clear.onclick=()=>void store(true);
    return details;
  }
  async function guideBox(card,order,admin=false){
    if(order.shipping_scope!=='national'||!order.id)return;
    const section=el('section','ap-shipping-box ap-shipping-guide'); 
    section.append(el('strong','', 'Envío nacional · '+(order.shipping_city||'Colombia')));
    if(admin&&!order.entregaDireccion&&(order.shipping_address||order.shipping_barrio)){
      section.append(el('p','muted',[order.shipping_address,order.shipping_barrio].filter(Boolean).join(' · ')));
    }
    if(order.status==='cancelled'){if(admin)section.append(typedGuestGuide(order.id));card.append(section);return}
    section.append(el('p','muted','El flete se paga a la transportadora al recibir. No está incluido en el total del pedido.'));
    if(order.status==='shipped')section.append(el('p','muted','Pendiente de confirmación de recepción por el cliente.'));

    const note=el('p','muted');
    note.setAttribute('role','status');
    const media=el('div','ap-shipping-media');media.hidden=true;
    const consult=button('Ver foto de la guía');
    consult.onclick=async()=>{
      consult.disabled=true;note.textContent='Buscando la guía…';media.hidden=true;media.replaceChildren();
      try{
        const out=await api.rpc('obtener_guia_envio',{p_sale_id:order.id});
        if(out.error)throw out.error;
        const path=typeof out.data==='string'?out.data:out.data?.path;
        if(!path){note.textContent='Todavía no se ha adjuntado la guía.';return;}
        const signed=await api.storage.from('guias_envio').createSignedUrl(path,60);
        if(signed.error||!signed.data?.signedUrl)throw signed.error||Error('url');
        const url=new URL(signed.data.signedUrl);
        if(url.protocol!=='https:'||url.origin!==new URL(SUPABASE_URL).origin)throw Error('url');
        const a=el('a','','Abrir imagen completa');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';
        const img=el('img');img.src=url.href;img.alt='Foto de la guía de envío de tu pedido';
        img.addEventListener('error',()=>{media.hidden=true;note.textContent='No se pudo mostrar la foto. Toca Ver foto de la guía otra vez.'},{once:true});
        media.append(img,a);media.hidden=false;note.textContent='Guía adjuntada al pedido.';
      }catch{note.textContent='No pudimos abrir la guía. Intenta nuevamente.';}
      finally{consult.disabled=false;}
    };
    const proof=Array.isArray(order.sale_payment_proofs)?order.sale_payment_proofs[0]:order.sale_payment_proofs;
    if(admin&&['confirmed','preparing','shipped'].includes(order.status)&&proof?.status==='approved'){
      const select=el('input','ap-shipping-file');select.type='file';select.accept='image/jpeg,image/png,image/webp';select.setAttribute('aria-label','Foto de la guía de envío');
      const upload=button('Adjuntar foto de la guía',true);
      upload.onclick=async()=>{
        const file=select.files?.[0];if(!file){note.textContent='Elige una foto de la guía.';select.focus();return;}
        if(!mime[file.type]||file.size===0||file.size>5*1024*1024){note.textContent='Usa JPG, PNG o WebP de hasta 5 MB.';return;}
        const path=order.id+'/'+crypto.randomUUID()+'.'+mime[file.type];
        upload.disabled=true;select.disabled=true;note.textContent='Subiendo foto de la guía…';
        let stored=false;
        try{
          const added=await api.storage.from('guias_envio').upload(path,file,{cacheControl:'0',upsert:false,contentType:file.type});
          if(added.error)throw added.error;
          stored=true;
          const saved=await api.rpc('admin_adjuntar_guia_envio',{p_sale_id:order.id,p_path:path});
          if(saved.error)throw saved.error;
          select.value='';note.textContent='Guía guardada. El cliente ya puede verla en Pedidos.';
        }catch{
          if(stored)try{await api.storage.from('guias_envio').remove([path])}catch{}
          note.textContent='No se pudo guardar la guía. Comprueba que el pedido y el pago estén aprobados e intenta de nuevo.';
        }finally{upload.disabled=false;select.disabled=false;}
      };
      section.append(el('p','muted','Adjunta la foto de la guía antes de marcar el pedido En camino.'),select,upload,typedGuestGuide(order.id));
    }else if(admin&&['pending','confirmed','preparing'].includes(order.status)){
      section.append(el('p','muted','Para adjuntar la guía, primero aprueba el comprobante y confirma el pedido.'));
    }
    if(admin&&order.status==='delivered')section.append(typedGuestGuide(order.id));
    section.append(consult,note,media);card.append(section);
    if(order.status==='delivered'){
      receiptBox(section,order.id);
      void showDeliveryIssue(section,order.id,admin);
    }
  }
  function okPhoto(file){
    return Boolean(file && mime[file.type] && file.size>0 && file.size<=5*1024*1024);
  }
  async function openImage(bucket,path,ttl=60){
    const signed=await api.storage.from(bucket).createSignedUrl(path,ttl);
    if(signed.error||!signed.data?.signedUrl)throw signed.error||Error('url');
    const url=new URL(signed.data.signedUrl);
    if(url.protocol!=='https:'||url.origin!==new URL(SUPABASE_URL).origin)throw Error('url');
    return url.href;
  }
  function receiptBox(section,saleId){
    const view=button('Ver fotos de recepción');
    const pictures=el('div','ap-shipping-media');pictures.hidden=true;
    const text=el('p','muted');text.setAttribute('role','status');
    view.onclick=async()=>{
      view.disabled=true;pictures.hidden=true;pictures.replaceChildren();text.textContent='Buscando fotos…';
      try{
        const r=await api.rpc('ap_fotos_entrega_envio',{p_sale_id:saleId});
        if(r.error)throw r.error;
        const paths=Array.isArray(r.data)?r.data:[];
        if(!paths.length){text.textContent='No se adjuntaron fotos de recepción.';return;}
        const urls=await Promise.all(paths.slice(0,4).map(path=>openImage('fotos_entrega_envio',path)));
        urls.forEach((url,i)=>{
          const a=el('a','');a.href=url;a.target='_blank';a.rel='noopener noreferrer';
          const img=el('img','');img.src=url;img.alt='Foto de recepción '+(i+1);
          a.append(img);pictures.append(a);
        });
        pictures.hidden=false;text.textContent=paths.length+' foto'+(paths.length===1?' de recepción.':'s de recepción.');
      }catch{text.textContent='No pudimos abrir las fotos. Intenta de nuevo.';}
      finally{view.disabled=false;}
    };
    section.append(view,text,pictures);
  }
  async function showDeliveryIssue(section,saleId,admin){
    try{
      const out=await api.rpc('ap_novedad_entrega_envio',{p_sale_id:saleId});
      if(out.error||!out.data?.observacion||!section.isConnected)return;
      const panel=el('div','ap-receipt-report');
      panel.append(el('strong','',admin?'Novedad reportada por el cliente':'Tu novedad de entrega'),
        el('p','ap-receipt-observation',out.data.observacion),
        el('p','muted','Teléfono de contacto: '+(out.data.phone||'No indicado')));
      section.append(panel);
    }catch{}
  }
  function confirmReceipt(saleId){
    return new Promise(resolve=>{
      if(document.querySelector('#apReceiptDialog')){resolve(null);return;}
      const d=el('dialog','ap-shipping-receipt');d.id='apReceiptDialog';
      const title=el('h2','','Confirmar recepción');title.id='apReceiptTitle';
      d.setAttribute('aria-labelledby',title.id);
      const describe=el('p','','Si ya recibiste el pedido, puedes confirmar la entrega. Si quieres mostrar cómo llegó, adjunta hasta cuatro fotos; es opcional.');
      const label=el('label','','Fotos de recepción (opcional)');label.htmlFor='apReceiptFiles';
      const picker=el('input','ap-shipping-file');picker.id='apReceiptFiles';
      picker.type='file';picker.accept='image/jpeg,image/png,image/webp';picker.multiple=true;
      const selected=el('p','muted','JPG, PNG o WebP, hasta 5 MB por foto. Solo tú y el equipo de AP pueden verlas.');
      selected.setAttribute('role','status');
      const message=el('p','muted');message.setAttribute('role','alert');
      const issueToggle=el('input');issueToggle.type='checkbox';issueToggle.id='apReceiptIssue';
      const issueLabel=el('label','ap-receipt-issue-toggle');
      issueLabel.append(issueToggle,el('span','','El producto llegó dañado o incompleto'));
      const issueFields=el('div','ap-receipt-issue-fields');issueFields.hidden=true;
      const remark=el('textarea');remark.id='apReceiptComment';remark.rows=3;remark.maxLength=1000;
      remark.placeholder='Cuéntanos qué pasó con el pedido';
      const remarkLabel=el('label','','Observación');remarkLabel.htmlFor=remark.id;
      const phone=el('input');phone.id='apReceiptPhone';phone.type='tel';phone.inputMode='tel';phone.maxLength=28;phone.autocomplete='tel';
      phone.placeholder='Tu número de teléfono';
      const phoneLabel=el('label','','Teléfono de contacto');phoneLabel.htmlFor=phone.id;
      issueFields.append(el('p','muted','El equipo de AP verá tu reporte y podrá contactarte para revisarlo. No incluyas contraseñas ni fotos de documentos.'),
        remarkLabel,remark,phoneLabel,phone);
      issueToggle.onchange=()=>{issueFields.hidden=!issueToggle.checked;message.textContent='';};

      const controls=el('div','ap-receipt-actions');
      const back=button('Volver');
      const confirm=button('Confirmar recepción',true);
      const clear=button('Quitar fotos');clear.hidden=true;
      controls.append(back,clear,confirm);
      d.append(title,describe,label,picker,selected,issueLabel,issueFields,message,controls);document.body.append(d);
      let busy=false,result=null;
      back.onclick=()=>d.close();
      d.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
      d.addEventListener('close',()=>{d.remove();resolve(result)},{once:true});
      clear.onclick=()=>{picker.value='';picker.dispatchEvent(new Event('change'));};
      picker.addEventListener('change',()=>{
        const n=picker.files?.length||0;
        clear.hidden=!n;
        message.textContent=n>4?'Puedes adjuntar hasta cuatro fotos.':Array.from(picker.files||[]).some(f=>!okPhoto(f))?'Usa fotos JPG, PNG o WebP de hasta 5 MB cada una.':'';
        selected.textContent=n?n+(n===1?' foto seleccionada.':' fotos seleccionadas.'):'No has elegido fotos. Puedes confirmar sin adjuntar ninguna.';
      });
      confirm.onclick=async()=>{
        if(busy)return;
        const files=Array.from(picker.files||[]);
        if(files.length>4||files.some(f=>!okPhoto(f))){message.textContent='Elige hasta cuatro fotos JPG, PNG o WebP de máximo 5 MB cada una.';return;}
        const report=issueToggle.checked;
        const observation=remark.value.trim(), contact=phone.value.trim();
        if(report&&(!observation||observation.length>1000)){
          message.textContent='Cuéntanos qué pasó en la observación.';remark.focus();return;
        }
        if(report&&(!/^\+?[0-9 ()-]+$/.test(contact)||!/^\d{7,15}$/.test(contact.replace(/\D/g,'')))){
          message.textContent='Escribe un teléfono de contacto válido.';phone.focus();return;
        }
        busy=true;back.disabled=confirm.disabled=picker.disabled=clear.disabled=issueToggle.disabled=remark.disabled=phone.disabled=true;message.textContent='';
        const paths=[];
        try{
          for(let i=0;i<files.length;i++){
            selected.textContent='Subiendo foto '+(i+1)+' de '+files.length+'…';
            const file=files[i], path=saleId+'/'+crypto.randomUUID()+'.'+mime[file.type];
            const added=await api.storage.from('fotos_entrega_envio').upload(path,file,{cacheControl:'0',upsert:false,contentType:file.type});
            if(added.error)throw added.error;
            paths.push(path);
          }
          selected.textContent='Confirmando la recepción…';
          const params={p_sale_id:saleId,p_paths:paths};
          if(report){params.p_observacion=observation;params.p_phone=contact;}
          const out=await api.rpc(report?'ap_confirmar_entrega_con_novedad':'ap_confirmar_entrega_con_fotos',params);
          if(out.error||out.data!==true)throw out.error||Error('recepción');
          result=true;d.close();
        }catch{
          // A network failure can happen after the server has already committed.
          try{
            const check=await api.from('sales').select('status').eq('id',saleId).maybeSingle();
            if(!check.error&&check.data?.status==='delivered'){
              const issue=report?await api.rpc('ap_novedad_entrega_envio',{p_sale_id:saleId}):null;
              if(!report||(!issue.error&&issue.data?.observacion===observation&&
                  String(issue.data?.phone||'').replace(/\D/g,'')===contact.replace(/\D/g,''))){
                result=true;d.close();return;
              }
            }
          }catch{}
          if(paths.length)try{await api.storage.from('fotos_entrega_envio').remove(paths)}catch{}
          selected.textContent='Puedes volver a intentar o confirmar sin fotos.';
          message.textContent='No se pudo confirmar la recepción. No cambies el estado si aún no recibiste el paquete.';
        }finally{busy=false;back.disabled=confirm.disabled=picker.disabled=clear.disabled=issueToggle.disabled=remark.disabled=phone.disabled=false;}
      };
      if(!d.showModal){d.remove();resolve(null);return}
      d.showModal();
    });
  }
  async function loadDeliveryDetails(orders){
    const byId=new Map(orders.map(order=>[order.id,order]));
    const ids=[...byId.keys()];
    for(let start=0;start<ids.length;start+=100){
      try{
        const {data,error}=await api.rpc('ap_order_delivery_details',{p_sale_ids:ids.slice(start,start+100)});
        if(error||!Array.isArray(data))continue;
        for(const row of data){const order=byId.get(row.sale_id);if(order)order.entregaDireccion=row;}
      }catch{/* The order remains visible if its address snapshot could not load. */}
    }
  }
  function renderDeliveryDetails(card,order){
    const details=order.entregaDireccion;
    if(!details||!details.shipping_address)return;
    const box=el('section','ap-shipping-box ap-delivery-summary');
    box.append(el('strong','','Entrega de este pedido'));
    const lines=[['Ciudad',details.shipping_city],['Dirección',details.shipping_address],['Barrio',details.shipping_barrio],
      ['Teléfono de entrega',details.delivery_phone],['Punto de referencia',details.delivery_reference],['Instrucciones',details.delivery_instructions]];
    for(const [title,value] of lines){if(value)box.append(el('p','ap-delivery-note',title+': '+value));}
    card.append(box);
  }
  function approveCheckout(delivery,receiver,canCredit){
    confirmed={delivery:{...delivery},receiver:{...receiver},canCredit};
  }
  window.apShipping={checkout,reset,guideBox,confirmReceipt,loadDeliveryDetails,renderDeliveryDetails,approveCheckout,get:()=>context,confirmed:()=>confirmed};

  const section=document.getElementById('customerSection');
  if(section)new MutationObserver(()=>{
    if(!section.hidden)return;
    reset();
    if(typeof volverAlCarrito==='function')volverAlCarrito();
    if(typeof cerrarCarrito==='function')cerrarCarrito();
  }).observe(section,{attributes:true,attributeFilter:['hidden']});
})();
