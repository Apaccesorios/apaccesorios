(() => {
  'use strict';
  const detail=document.getElementById('apProductDetail');
  const sheet=document.getElementById('apProductShareSheet');
  if(!detail||!sheet)return;
  const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const node=(tag,text='',className='')=>{
    const element=document.createElement(tag);
    if(text)element.textContent=text;
    if(className)element.className=className;
    return element;
  };
  const format=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0,maximumFractionDigits:2});
  const shareInput=sheet.querySelector('input');
  const shareStatus=sheet.querySelector('[role=status]');
  const shareCopy=sheet.querySelector('[data-copy]');
  const shareWhatsapp=sheet.querySelector('[data-whatsapp]');
  let shareButton=null, detailRequest=0;
  function urlFor(id){
    const link=new URL('./',location.href);
    link.searchParams.set('producto',id.toLowerCase());
    return link.href;
  }
  async function share(id,name,opener){
    if(sheet.open)return;
    const url=urlFor(id);
    const text='Te recomiendo '+name+' de AP Accesorios.';
    const data={title:name+' · AP Accesorios',text,url};
    try{
      if(typeof navigator.share==='function'&&(!navigator.canShare||navigator.canShare(data))){
        await navigator.share(data);
        return;
      }
    }catch(error){if(error?.name==='AbortError')return;}
    if(sheet.open)return;
    shareButton=opener;
    shareInput.value=url;
    shareStatus.textContent='';
    shareWhatsapp.href='https://wa.me/?text='+encodeURIComponent(text+' '+url);
    sheet.showModal();
    shareCopy.focus({preventScroll:true});
  }
  function button(product){
    if(product?.active===false||!idPattern.test(product?.id)||typeof product.name!=='string')return null;
    const id=product.id, name=product.name.trim().slice(0,180);
    if(!name)return null;
    const b=node('button','Compartir producto','secondary-btn ap-product-share');
    b.type='button';
    b.setAttribute('aria-label','Compartir producto: '+name);
    b.addEventListener('click',()=>void share(id,name,b));
    return b;
  }
  shareCopy.addEventListener('click',async()=>{
    try{
      if(!navigator.clipboard?.writeText)throw Error('No clipboard');
      await navigator.clipboard.writeText(shareInput.value);
      shareStatus.textContent='Enlace copiado.';
    }catch{
      shareInput.focus();
      shareInput.select();
      try{shareInput.setSelectionRange(0,shareInput.value.length);}catch{}
      let copied=false;
      try{copied=document.execCommand('copy');}catch{}
      shareStatus.textContent=copied?'Enlace copiado.':'El enlace está seleccionado. Toca «Copiar».';
    }
  });
  for(const dialog of [detail,sheet]){
    dialog.querySelector('[data-close]').addEventListener('click',()=>dialog.close());
  }
  sheet.addEventListener('close',()=>{
    if(shareButton?.isConnected&&!shareButton.closest('[hidden]'))shareButton.focus({preventScroll:true});
    shareButton=null;
  });
  detail.addEventListener('close',()=>{
    ++detailRequest;
    const url=new URL(location.href);
    if(url.searchParams.has('producto')){
      url.searchParams.delete('producto');
      history.replaceState(history.state,'',url.href);
    }
  });
  function validCover(value){
    try{
      const url=new URL(value);
      return url.protocol==='https:'&&url.origin===new URL(SUPABASE_URL).origin&&!url.username&&!url.password&&
        !url.search&&!url.hash&&/^\/storage\/v1\/object\/public\/productos\/[\w-]{1,151}\.(?:jpe?g|png|webp)$/i.test(url.pathname)?url.href:null;
    }catch{return null;}
  }
  async function showDetail(id){
    const epoch=++detailRequest;
    const name=detail.querySelector('h2'), status=detail.querySelector('[role=status]'), body=detail.querySelector('[data-detail]');
    body.replaceChildren();
    name.textContent='Ficha del producto';
    if(!detail.open)detail.showModal();
    if(!idPattern.test(id)){
      status.textContent='El enlace del producto no es válido.';
      return;
    }
    status.textContent='Consultando producto…';
    try{
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue',{p_ids:[id.toLowerCase()]});
      if(!detail.open||epoch!==detailRequest)return;
      if(error||!Array.isArray(data))throw Error('Producto no disponible');
      const p=data.find(row=>row?.id===id.toLowerCase());
      const price=Number(p?.sale_price);
      if(!p||typeof p.name!=='string'||!Number.isFinite(price)||price<=0){
        status.textContent='Este producto ya no está disponible en el catálogo.';
        return;
      }
      name.textContent=p.name;
      status.textContent='';
      const imageUrl=validCover(p.image_url);
      if(imageUrl){
        const photo=node('button','','ap-product-detail-photo');
        photo.type='button';
        photo.setAttribute('aria-label','Ver fotos de '+p.name);
        const image=node('img');image.alt=p.name;image.decoding='async';image.fetchPriority='high';
        const unavailable=()=>image.replaceWith(node('span','Foto no disponible','muted'));
        photo.append(image);
        if(window.apProductGallery?.loadPreview)window.apProductGallery.loadPreview(image,imageUrl,unavailable);
        else{image.addEventListener('error',unavailable,{once:true});image.src=imageUrl;}
        photo.addEventListener('click',()=>{
          window.apPublicCatalog?.showPhotos?.({id:p.id,name:p.name,image_url:imageUrl});
        });
        body.append(photo);
      }
      if(p.category)body.append(node('p',String(p.category),'eyebrow'));
      body.append(node('p',p.description?String(p.description):'Sin descripción adicional.','ap-product-detail-description'));
      body.append(node('strong',format.format(price),'ap-product-detail-price'));
      const share=button(p);
      if(share)body.append(share);
    }catch{
      if(!detail.open||epoch!==detailRequest)return;
      status.textContent='No pudimos cargar la ficha. Revisa tu conexión e inténtalo de nuevo.';
      const retry=node('button','Reintentar','secondary-btn');
      retry.type='button';
      retry.addEventListener('click',()=>void showDetail(id));
      body.replaceChildren(retry);
    }
  }
  window.apProductShare={button};
  const id=new URLSearchParams(location.search).get('producto');
  if(id!==null)void showDetail(id);
})();
