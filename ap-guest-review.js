(() => {
  'use strict';
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const alias='Compra de invitado';
  const login=document.getElementById('loginSection');
  const make=(tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e;};
  const button=(title,action,cls='secondary-btn')=>{
    const b=make('button',title);b.type='button';b.className=cls;b.addEventListener('click',action);return b;
  };
  const catalog=document.getElementById('apPublicCatalog');
  const needSession=()=>!!login&&!login.hidden&&(!catalog||!catalog.hidden);
  let current=null;
  const photoTypes=new Set(['image/jpeg','image/png','image/webp']);
  const photoLimit=5*1024*1024;
  async function cleanPhoto(file){
    if(!photoTypes.has(file.type)||!file.size||file.size>photoLimit)throw Error('Elige JPG, PNG o WEBP de hasta 5 MB.');
    let bitmap,sourceUrl;
    if(typeof createImageBitmap==='function'){
      try{bitmap=await createImageBitmap(file);}catch{/* Safari may require normal image decoding. */}
    }
    if(!bitmap){
      sourceUrl=URL.createObjectURL(file);
      bitmap=new Image();
      try{
        await new Promise((ok,bad)=>{
          bitmap.onload=ok;bitmap.onerror=()=>bad(Error('No se pudo abrir la foto.'));
          bitmap.src=sourceUrl;
        });
      }catch(error){URL.revokeObjectURL(sourceUrl);throw error;}
    }
    try{
      const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const ctx=canvas.getContext('2d',{alpha:false});
      if(!ctx)throw Error('No se pudo preparar la foto.');
      ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88));
      if(!blob?.size||blob.type!=='image/jpeg'||blob.size>photoLimit)throw Error('No se pudo preparar la foto.');
      const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
      const sha=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
      return {blob,sha};
    }finally{bitmap.close?.();if(sourceUrl)URL.revokeObjectURL(sourceUrl);}
  }
  function open({api,saleId,opener}={}) {
    if(!needSession()||!api||typeof api.rpc!=='function'||!uuid.test(saleId??'')||current?.open)return false;
    const d=make('dialog');current=d;
    d.id='apGuestReview';d.className='ap-public-dialog';
    d.setAttribute('aria-labelledby','apGuestReviewTitle');
    const header=make('header'),title=make('h2','Tu opinión en APeople');title.id='apGuestReviewTitle';
    const close=button('Cerrar',()=>{if(!busy)d.close();});
    header.append(title,close);
    const status=make('p');status.className='muted';status.setAttribute('role','status');
    const body=make('section');body.style.overflowWrap='anywhere';
    d.append(header,status,body);document.body.append(d);
    let busy=false,epoch=0;
    const urls=[];
    function clearUrls(){for(const url of urls.splice(0))URL.revokeObjectURL(url);}
    const still=currentEpoch=>d.open&&current===d&&needSession()&&currentEpoch===epoch;
    function setBusy(next){busy=next;close.disabled=next;}
    function reset(){clearUrls();body.replaceChildren();status.textContent='';}
    async function load() {
      const e=++epoch;reset();setBusy(false);
      status.textContent='Consultando los productos de tu pedido…';
      try {
        const {data,error}=await api.rpc('ap_guest_review_items',{p_sale_id:saleId});
        if(!still(e))return;
        if(error||!Array.isArray(data))throw Error('list');
        reset();
        const items=data.filter(item=>uuid.test(item?.sale_item_id)&&typeof item.product_name==='string');
        if(!items.length){status.textContent='No hay productos entregados disponibles para opinar.';return;}
        const list=make('ul');
        for(const item of items){
          const li=make('li');
          li.append(make('p',item.product_name),item.published?make('p','Ya enviaste tu opinión.'):button('Opinar',()=>edit(item)));
          list.append(li);
        }
        body.append(list);
      } catch {
        if(!still(e))return;
        reset(); status.textContent='No se pudo consultar tu pedido. Reintenta desde la misma pestaña.';
        body.append(button('Reintentar',()=>void load()));
      }
    }
    function edit(item,draft={}) {
      reset();const form=make('form');form.className='metric';form.append(make('h3',item.product_name));
      const field=(name,title,options)=>{
        const label=make('label',title),select=make('select'); select.name=name;select.required=true;select.setAttribute('aria-label',title);
        label.style.display='grid'; label.style.gap='.25rem'; select.style.minHeight='44px';
        select.append(new Option('Selecciona',''));
        for(const [value,text] of options)select.append(new Option(text,value));
        select.value=draft[name]??'';label.append(select);form.append(label);
      };
      field('rating','Calificación',[['1','1 de 5'],['2','2 de 5'],['3','3 de 5'],['4','4 de 5'],['5','5 de 5']]);
      const rating=form.elements.namedItem('rating');
      let ratingPulse;
      rating.addEventListener('change',()=>{
        ratingPulse?.cancel();
        if(rating.value&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
          ratingPulse=rating.animate?.(
            [{opacity:1},{opacity:.82,offset:.4},{opacity:1}],
            {duration:140,easing:'ease-out'}
          );
        }
      });
      field('speed','Rapidez de entrega',['Muy rápida','Normal','Demorada'].map(x=>[x,x]));
      field('condition','Estado del producto',['Excelente','Bueno','Regular','Malo'].map(x=>[x,x]));
      field('expectations','¿Cumplió tus expectativas?',[['true','Sí'],['false','No']]);
      const label=make('label','Opinión (opcional)'),area=make('textarea');area.name='text';area.rows=3;area.maxLength=1000;area.value=draft.text??'';
      label.style.display='grid';label.style.gap='.25rem';
      label.append(area);form.append(label,make('p','No incluyas nombres, datos de contacto, direcciones ni información de pago.'));
      let files=Array.isArray(draft.files)?draft.files:[];
      if(typeof api.storage?.from==='function'){
        const photoLabel=make('label','Fotos del producto (opcional, máximo cuatro)');
        const input=make('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';input.multiple=true;
        const note=make('p',files.length?files.length+' foto(s) seleccionada(s).':'No subas comprobantes, etiquetas de entrega ni fotos con datos privados.');
        input.addEventListener('change',()=>{
          const next=Array.from(input.files||[]);
          if(next.length>4||next.some(f=>!photoTypes.has(f.type)||!f.size||f.size>photoLimit)){
            input.value='';files=[];note.textContent='Elige hasta cuatro fotos JPG, PNG o WEBP de máximo 5 MB cada una.';return;
          }
          files=next;note.textContent=files.length?files.length+' foto(s) seleccionada(s).':'Puedes publicar solo texto.';
        });
        photoLabel.append(input);
        form.append(photoLabel,note,button('Quitar fotos',()=>{files=[];input.value='';note.textContent='Puedes publicar solo texto.';}));
      }
      const preview=make('button','Ver antes de publicar');preview.type='submit';preview.className='primary-btn';
      form.append(preview,button('Elegir otro producto',()=>void load()));
      form.addEventListener('submit',event=>{
        event.preventDefault();if(!form.reportValidity()||busy)return;
        previewReview(item,{...Object.fromEntries(new FormData(form)),files});
      });
      body.append(form);form.querySelector('select')?.focus();
    }
    function previewReview(item,draft) {
      reset();body.append(
        make('h3','Así se verá en APeople'),make('p',alias),make('p',item.product_name),
        make('p',draft.rating+' de 5 · Entrega: '+draft.speed+' · Estado: '+draft.condition+' · Expectativas: '+(draft.expectations==='true'?'Sí':'No')),
        make('p',draft.text.trim()||'Sin comentario adicional.'),
        make('p','La comunidad de APeople y la tienda podrán ver esta opinión. No se comparte el nombre de quien recibió el pedido.')
      );
      const photoChoices=(draft.files||[]).map((file,i)=>{
        const img=make('img'),url=URL.createObjectURL(file);urls.push(url);img.src=url;img.alt='Vista previa de la foto '+(i+1);
        img.style.width='min(100%, 160px)';img.style.display='block';img.style.objectFit='contain';
        const check=make('input');check.type='checkbox';check.id='apGuestReviewPhotoConsent-'+(i+1);
        const label=make('label');label.htmlFor=check.id;
        label.append(check,make('span',' Autorizo que se publique la foto '+(i+1)+'.'));
        body.append(img,label);
        return {file,check};
      });
      const filesAllowed=()=>photoChoices.filter(p=>p.check.checked);
      let consent=false;
      const c=make('input');c.type='checkbox';c.id='apGuestReviewConsent';
      const label=make('label');label.htmlFor=c.id;label.append(c,make('span',' Quiero publicar esta opinión en APeople.'));
      const publish=button('Publicar opinión',async()=>{
        if(!consent||busy)return;
        const e=epoch;setBusy(true);publish.disabled=true;c.disabled=true;ret.disabled=true;
        for(const p of photoChoices)p.check.disabled=true;
        status.textContent='Publicando…';
        try {
          const common={
            p_sale_id:saleId,p_sale_item_id:item.sale_item_id,p_rating:Number(draft.rating),
            p_delivery_speed:draft.speed,p_product_condition:draft.condition,
            p_met_expectations:draft.expectations==='true',p_review_text:draft.text.trim(),p_public_consent:true
          };
          let result;
          const selected=filesAllowed();
          if(selected.length){
            status.textContent='Preparando las fotos autorizadas…';
            const files=await Promise.all(selected.map(p=>cleanPhoto(p.file)));
            if(!still(e))return;
            if(new Set(files.map(f=>f.sha)).size!==files.length)throw Error('No selecciones la misma foto dos veces.');
            const prepared=await api.rpc('ap_guest_prepare_review_photos',{...common,p_photo_shas:files.map(f=>f.sha)});
            if(!still(e))return;
            if(prepared.error||!Array.isArray(prepared.data)||prepared.data.length!==files.length)throw prepared.error||Error('No pudimos preparar las fotos.');
            const bucket=api.storage.from('apeople_fotos'), paths=[];
            const ticketPath=/^[a-f0-9-]{36}\/publicacion\/[a-f0-9-]{36}[.]jpg$/i;
            for(const file of files){
              const ticket=prepared.data.find(t=>t.content_sha===file.sha);
              if(!ticket||!ticketPath.test(ticket.storage_path??''))throw Error('La foto no está autorizada.');
              if(!ticket.uploaded){
                status.textContent='Subiendo solo las fotos autorizadas…';
                const up=await bucket.upload(ticket.storage_path,file.blob,{contentType:'image/jpeg',cacheControl:'60',upsert:false});
                if(!still(e))return;
                if(up.error)throw up.error;
              }
              paths.push(ticket.storage_path);
            }
            result=await api.rpc('ap_guest_finalize_review_photos',{
              p_sale_id:saleId,p_sale_item_id:item.sale_item_id,p_paths:paths,p_photo_consents:paths.map(()=>true),p_public_consent:true
            });
          }else{
            result=await api.rpc('ap_guest_publish_review',common);
          }
          const {data,error}=result;
          if(!still(e))return;
          if(error||!uuid.test(data??''))throw error||Error('publish');
          reset();status.textContent='Tu opinión se publicó en APeople.';
          body.append(button('Opinar sobre otro producto',()=>void load()));
        } catch(error) {
          if(!still(e))return;
          if(error?.code==='23505'){reset();status.textContent='Este producto ya tiene una opinión.';body.append(button('Ver productos',()=>void load()));}
          else if(error?.code==='22023'){status.textContent='Revisa la encuesta o vuelve a seleccionar las fotos preparadas. Puedes publicar sin fotos.';}
          else{status.textContent='No se pudo publicar. Puedes revisar tu opinión e intentarlo nuevamente.';}
        } finally {
          if(still(e)){setBusy(false);publish.disabled=!consent;c.disabled=false;ret.disabled=false;for(const p of photoChoices)p.check.disabled=false;}
        }
      },'primary-btn');
      const ret=button('Editar opinión',()=>edit(item,draft));
      function syncConsent(){
        consent=c.checked;publish.disabled=!consent;
        publish.textContent=photoChoices.length&&!filesAllowed().length?'Publicar solo texto':'Publicar opinión';
      }
      c.addEventListener('change',syncConsent);for(const p of photoChoices)p.check.addEventListener('change',syncConsent);syncConsent();
      body.append(label,publish,ret);ret.focus();
    }
    const observer=new MutationObserver(()=>{if(!needSession()&&d.open)d.close();});
    observer.observe(login,{attributes:true,attributeFilter:['hidden']});
    if(catalog)observer.observe(catalog,{attributes:true,attributeFilter:['hidden']});
    d.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
    d.addEventListener('close',()=>{++epoch;clearUrls();observer?.disconnect();if(current===d)current=null;d.remove();if(opener?.isConnected&&needSession())opener.focus();},{once:true});
    d.showModal();close.focus();void load();
    return true;
  }
  window.apGuestReview=Object.freeze({open});
})();
