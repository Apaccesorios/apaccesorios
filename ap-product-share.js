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
  let shareButton=null, detailRequest=0, purchaseButton=null, purchaseBusy=false;
  const guestScreen=document.getElementById('apPublicCatalog'), login=document.getElementById('loginSection');
  const customer=document.getElementById('customerSection'), admin=document.getElementById('adminSection');
  function buyerMode(){
    if(customer&&!customer.hidden)return 'customer';
    if(guestScreen&&!guestScreen.hidden&&login&&!login.hidden)return 'guest';
    return '';
  }
  function syncPurchaseButton(){
    if(!purchaseButton?.isConnected)return;
    purchaseButton.hidden=!!(admin&&!admin.hidden);
    purchaseButton.disabled=purchaseBusy||!buyerMode()||purchaseButton.dataset.unavailable==='true';
  }
  const roles=new MutationObserver(syncPurchaseButton);
  for(const section of [guestScreen,login,customer,admin])if(section)roles.observe(section,{attributes:true,attributeFilter:['hidden']});
  async function addFromDetail(product,epoch,button,status){
    const mode=buyerMode();
    if(!mode||purchaseBusy||epoch!==detailRequest)return;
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
        if(fresh?.available===false){button.textContent='Agotado';button.dataset.unavailable='true';}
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
      const result=mode==='guest'?window.apPublicCatalog?.addSharedProduct(fresh)
        :await agregarCompartidoAlCarritoCliente(fresh,current);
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
    ++detailRequest;purchaseBusy=false;purchaseButton=null;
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
    const epoch=++detailRequest;purchaseBusy=false;purchaseButton=null;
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
      const add=node('button','Agregar al carrito','primary-btn');
      add.type='button';purchaseButton=add;
      add.addEventListener('click',()=>void addFromDetail(p,epoch,add,status));
      body.append(add);syncPurchaseButton();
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
  window.apProductShare={button,open:showDetail};
  const id=new URLSearchParams(location.search).get('producto');
  if(id!==null)void showDetail(id);
})();
