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
  const detailHeader=detail.querySelector('header'), detailName=detail.querySelector('h2');
  const detailBody=detail.querySelector('[data-detail]'), detailStatus=detail.querySelector('[role=status]');
  const detailInstall=detail.querySelector('[data-ap-install]'), detailClose=detail.querySelector('[data-close]');
  if(detailInstall)detailBody.after(detailInstall);
  // This action already returns to the previous screen, so the global
  // modal-back controller must not insert a second Volver underneath it.
  detailClose.dataset.apLocalBack='';
  detailClose.textContent='‹ Volver';
  let shareButton=null,detailShare=null,detailRequest=0,purchaseButton=null,purchaseBusy=false,quantityControl=null;
  const guestScreen=document.getElementById('apPublicCatalog'), login=document.getElementById('loginSection');
  const customer=document.getElementById('customerSection'), admin=document.getElementById('adminSection');
  function buyerMode(){
    if(customer&&!customer.hidden)return 'customer';
    if(guestScreen&&!guestScreen.hidden&&login&&!login.hidden)return 'guest';
    return '';
  }
  function syncPurchaseButton(){
    if(!purchaseButton?.isConnected)return;
    const mode=buyerMode(), hidden=!!(admin&&!admin.hidden);
    const unavailable=purchaseButton.dataset.unavailable==='true';
    purchaseButton.hidden=hidden;
    const valid=quantityControl?.sync(mode,hidden,purchaseBusy||unavailable)??true;
    purchaseButton.disabled=purchaseBusy||!mode||unavailable||!valid;
  }
  const roles=new MutationObserver(syncPurchaseButton);
  for(const section of [guestScreen,login,customer,admin])if(section)roles.observe(section,{attributes:true,attributeFilter:['hidden']});
  async function addFromDetail(product,epoch,button,status){
    const mode=buyerMode(),quantity=quantityControl?.value();
    if(!mode||purchaseBusy||epoch!==detailRequest||button.dataset.unavailable==='true'||!Number.isSafeInteger(quantity)||quantity<1)return;
    purchaseBusy=true;syncPurchaseButton();
    const current=()=>detail.open&&detailRequest===epoch&&buyerMode()===mode;
    status.textContent='Verificando precio y disponibilidad…';
    try{
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue_v2',{
        p_query:product.name.trim().slice(0,100),p_category:String(product.category||'').slice(0,100),p_limit:250
      });
      if(!current())return;
      if(error||!Array.isArray(data))throw Error('catalog');
      const fresh=data.find(item=>item?.id===product.id);
      if(!fresh||fresh.available!==true){
        status.textContent=fresh?.available===false?'Este producto está agotado.':'No pudimos verificar la disponibilidad de este producto.';
        if(fresh?.available===false){
          button.textContent='Agotado';button.dataset.unavailable='true';
          const availability=detail.querySelector('.ap-detail-availability');
          if(availability)availability.textContent='Agotado';
        }
        return;
      }
      const price=Number(fresh.sale_price);
      if(!Number.isFinite(price)||price<=0)throw Error('price');
      if(Number(product.sale_price)!==price){
        detail.querySelector('.ap-product-detail-price').textContent=format.format(price);
        product.sale_price=price;
        status.textContent='El precio cambió. Revísalo antes de agregar el producto.';
        return;
      }
      const result=mode==='guest'?window.apPublicCatalog?.addSharedProduct(fresh,quantity)
        :await agregarCompartidoAlCarritoCliente(fresh,current,quantity);
      if(!current())return;
      if(result==='added'){
        detail.close();
        if(mode==='guest')window.apPublicCatalog?.showCart();
        else abrirCarrito();
        return;
      }
      status.textContent=result==='limit'?'Tu carrito alcanzó el límite de productos diferentes.'
        :result==='quantity'?'Ya alcanzaste el máximo de unidades de este producto.'
        :'No pudimos agregarlo al carrito. Intenta nuevamente.';
    }catch{
      if(current())status.textContent='No pudimos verificar el producto. Intenta nuevamente.';
    }finally{
      if(detailRequest===epoch){purchaseBusy=false;syncPurchaseButton();}
    }
  }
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
    if(detail.open)return;
    ++detailRequest;purchaseBusy=false;purchaseButton=null;quantityControl=null;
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
  function makeThumbnail(url,label,assign){
    const thumb=node('button','','ap-detail-thumb');
    thumb.type='button';
    thumb.setAttribute('aria-label',label);
    const image=node('img');image.alt='';image.decoding='async';image.loading='lazy';image.draggable=false;
    thumb.append(image);
    const fallback=()=>image.replaceWith(node('span','Foto','muted'));
    if(window.apProductGallery?.loadPreview)window.apProductGallery.loadPreview(image,url,fallback);
    else{image.addEventListener('error',fallback,{once:true});image.src=url;}
    thumb.addEventListener('click',assign);
    return thumb;
  }
  function buildGallery(product,epoch){
    const region=node('div','','ap-detail-gallery');
    region.setAttribute('role','region');region.setAttribute('aria-label','Fotografías del producto');
    const photo=node('button','','ap-product-detail-photo');photo.type='button';
    photo.setAttribute('aria-label','Ver fotos de '+product.name);
    const strip=node('div','','ap-detail-thumbs');strip.setAttribute('aria-label','Elegir foto');
    const hint=node('p','Toca la foto para ampliar','ap-detail-photo-hint muted');hint.setAttribute('aria-live','polite');
    region.append(photo,strip,hint);
    const cover=validCover(product.image_url);
    let urls=cover?[cover]:[],index=0,shown=null,thumbs=[],down=null,lastSwipe=0;
    function paint(){
      const source=urls[index];
      photo.disabled=!source;
      if(source!==shown||!photo.childNodes.length){
        shown=source;photo.replaceChildren();
        if(source){
          const image=node('img');
          image.alt=product.name;image.decoding='async';image.fetchPriority='high';image.draggable=false;
          photo.append(image,node('span','Ampliar','ap-detail-zoom'));
          const fallback=()=>image.replaceWith(node('span','Foto no disponible','muted'));
          if(window.apProductGallery?.loadPreview)window.apProductGallery.loadPreview(image,source,fallback);
          else{image.addEventListener('error',fallback,{once:true});image.src=source;}
        }else photo.append(node('span','Foto no disponible','muted'));
      }
      thumbs.forEach((thumb,i)=>thumb.setAttribute('aria-current',String(i===index)));
      hint.textContent=!source?'No hay fotos para mostrar.':urls.length>1?(index+1)+' de '+urls.length+' · Desliza o toca para ampliar':'Toca la foto para ampliar';
      strip.hidden=urls.length<2;
    }
    function select(i){
      const next=Math.max(0,Math.min(i,urls.length-1));
      if(next===index)return;
      index=next;paint();
      // Ensure the selected thumbnail is in view without changing the page's scroll position.
      const thumb=thumbs[next];
      if(thumb){const offset=thumb.offsetLeft-strip.offsetLeft; if(offset<strip.scrollLeft)strip.scrollLeft=offset;
        else if(offset+thumb.offsetWidth>strip.scrollLeft+strip.clientWidth)strip.scrollLeft=offset+thumb.offsetWidth-strip.clientWidth;}
    }
    function sync(list){
      const current=urls[index];
      urls=[...new Set([cover,...list].filter(Boolean))].slice(0,8);
      index=Math.max(0,urls.indexOf(current));
      strip.replaceChildren();thumbs=[];
      if(urls.length>1)urls.forEach((url,i)=>{const thumb=makeThumbnail(url,'Mostrar foto '+(i+1),()=>select(i));thumbs.push(thumb);strip.append(thumb);});
      paint();
    }
    photo.addEventListener('click',()=>{
      if(Date.now()-lastSwipe<300||!urls[index])return;
      // Reuse the established full-resolution, pinch-and-swipe viewer. The selected
      // image opens immediately, and that viewer already revalidates the gallery.
      window.apPublicCatalog?.showPhotos?.({id:product.id,name:product.name,image_url:urls[index]});
    });
    photo.addEventListener('keydown',event=>{
      if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
        event.preventDefault();select(index+(event.key==='ArrowRight'?1:-1));
      }
    });
    photo.addEventListener('pointerdown',event=>{
      if(event.isPrimary&&event.button===0)down={id:event.pointerId,x:event.clientX,y:event.clientY};
    },{passive:true});
    photo.addEventListener('pointercancel',()=>{down=null;},{passive:true});
    photo.addEventListener('pointerleave',()=>{down=null;},{passive:true});
    photo.addEventListener('pointerup',event=>{
      const start=down;down=null;if(!start||start.id!==event.pointerId)return;
      const dx=event.clientX-start.x,dy=event.clientY-start.y;
      if(Math.abs(dx)>38&&Math.abs(dx)>Math.abs(dy)*1.4&&urls.length>1){
        lastSwipe=Date.now();select(index+(dx<0?1:-1));
      }
    },{passive:true});
    sync([]);
    // The cover stays immediately visible if gallery metadata cannot load.
    void (async()=>{
      try{
        const {data,error}=await supabaseClient.rpc('ap_public_catalogue_gallery',{p_id:product.id});
        if(!detail.open||epoch!==detailRequest||!region.isConnected||error||!Array.isArray(data))return;
        sync(data.map(validCover).filter(Boolean));
      }catch{}
    })();
    return region;
  }
  function makeQuantity(){
    const wrap=node('div','','ap-detail-quantity');
    const minus=node('button','−'),plus=node('button','+'),field=node('input');
    minus.type=plus.type='button';minus.setAttribute('aria-label','Quitar una unidad');plus.setAttribute('aria-label','Agregar una unidad');
    field.type='number';field.inputMode='numeric';field.min='1';field.step='1';field.value='1';
    field.setAttribute('aria-label','Cantidad de productos');
    wrap.append(minus,field,plus);
    let max=20;
    function value(){const current=field.valueAsNumber;return Number.isSafeInteger(current)&&current>=1&&current<=max?current:NaN;}
    function change(delta){
      const current=value();
      field.value=String(Math.min(max,Math.max(1,(Number.isFinite(current)?current:1)+delta)));
      syncPurchaseButton();
    }
    minus.addEventListener('click',()=>change(-1));plus.addEventListener('click',()=>change(1));
    field.addEventListener('input',syncPurchaseButton);
    field.addEventListener('change',syncPurchaseButton);
    return {
      wrap,value,
      sync(mode,hidden,locked){
        max=mode==='customer'&&typeof CART_QUANTITY_LIMIT!=='undefined'?CART_QUANTITY_LIMIT:20;
        field.max=String(max);wrap.hidden=hidden||!mode;
        const count=value(),valid=Number.isFinite(count);
        field.setAttribute('aria-invalid',String(!valid));
        field.disabled=!mode||locked;minus.disabled=field.disabled||!valid||count<=1;
        plus.disabled=field.disabled||!valid||count>=max;
        return valid;
      }
    };
  }
  async function showDetail(id){
    const epoch=++detailRequest;purchaseBusy=false;purchaseButton=null;quantityControl=null;
    const name=detailName,status=detailStatus,body=detailBody;
    // Return the single live-status region to its loading position before clearing
    // the previous product, so a later response cannot write to a detached node.
    detailHeader.prepend(name);name.classList.remove('ap-detail-name');
    body.before(status);body.replaceChildren();
    detailShare?.remove();detailShare=null;
    detail.classList.remove('ap-detail-loaded');
    name.textContent='Ficha del producto';
    status.textContent='Consultando producto…';
    if(!detail.open)detail.showModal();
    detail.scrollTop=0;
    if(!idPattern.test(id)){
      status.textContent='El enlace del producto no es válido.';
      return;
    }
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
      detail.classList.add('ap-detail-loaded');
      detailShare=button(p);
      if(detailShare){
        detailShare.textContent='Compartir';
        const ns='http://www.w3.org/2000/svg', icon=document.createElementNS(ns,'svg');
        icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('width','18');icon.setAttribute('height','18');
        icon.setAttribute('aria-hidden','true');icon.setAttribute('fill','none');icon.setAttribute('stroke','currentColor');
        icon.setAttribute('stroke-width','1.8');icon.setAttribute('stroke-linecap','round');icon.setAttribute('stroke-linejoin','round');
        const path=document.createElementNS(ns,'path');path.setAttribute('d','M13 5h6v6m0-6-9 9M15 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h4');
        icon.append(path);detailShare.append(icon);
        detailShare.classList.add('ap-detail-share');
        detailHeader.append(detailShare);
      }
      body.append(buildGallery(p,epoch));
      const info=node('section','','ap-detail-info');
      name.classList.add('ap-detail-name');info.append(name);
      info.append(node('strong',format.format(price),'ap-product-detail-price'));
      const availability=node('p',p.available===true?'Disponible':p.available===false?'Agotado':'Disponibilidad al agregar','ap-detail-availability muted');
      const meta=node('div','','ap-detail-meta');meta.append(availability);
      if(p.category)meta.append(node('p',String(p.category),'ap-detail-category muted'));
      info.append(meta);
      const add=node('button',p.available===false?'Agotado':'Agregar al carrito','primary-btn ap-detail-add');
      add.type='button';purchaseButton=add;
      if(p.available===false)add.dataset.unavailable='true';
      quantityControl=makeQuantity();
      const purchase=node('div','','ap-detail-purchase');
      purchase.append(quantityControl.wrap,add);
      add.addEventListener('click',()=>void addFromDetail(p,epoch,add,status));
      info.append(purchase,status);
      const description=node('section','','ap-detail-description');
      description.append(node('h4','Descripción'),node('p',p.description?String(p.description):'Sin descripción adicional.','ap-product-detail-description'));
      info.append(description);body.append(info);syncPurchaseButton();
    }catch{
      if(!detail.open||epoch!==detailRequest)return;
      detailHeader.prepend(name);name.classList.remove('ap-detail-name');
      body.before(status);detail.classList.remove('ap-detail-loaded');
      detailShare?.remove();detailShare=null;
      purchaseButton=null;quantityControl=null;
      name.textContent='Ficha del producto';
      status.textContent='No pudimos cargar la ficha. Revisa tu conexión e inténtalo de nuevo.';
      const retry=node('button','Reintentar','secondary-btn');
      retry.type='button';
      retry.addEventListener('click',()=>void showDetail(id));
      body.replaceChildren(retry);
    }
  }
  window.apProductShare={button,open:showDetail};
  const id=new URLSearchParams(location.search).get('producto');
  if(id!==null)void showDetail(id);
})();
