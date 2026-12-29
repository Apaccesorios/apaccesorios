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
  const shareClose=sheet.querySelector('[data-close]');shareClose.dataset.apLocalBack='';shareClose.textContent='‹ Volver';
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
      const availability=detail.querySelector('.ap-detail-availability');
      if(availability)availability.textContent='Disponible';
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
  // Prepare the image before the user taps Share; native sharing requires a
  // fresh, direct user gesture and the recipient app is chosen by the user.
  const cardPreview=sheet.querySelector('[data-card-preview]'),cardImage=sheet.querySelector('[data-card-image]');
  const cardStatus=sheet.querySelector('[data-card-status]'),cardHelp=sheet.querySelector('[data-card-help]');
  const cardShare=sheet.querySelector('[data-share-card]'),cardDownload=sheet.querySelector('[data-download-card]');
  const copyInfo=sheet.querySelector('[data-copy-info]');
  let shareEpoch=0,shareFile=null,shareObjectUrl='',shareCaption='',shareTitle='',shareNativeBusy=false;
  const currentShare=epoch=>sheet.open&&shareEpoch===epoch;
  // Brief visual confirmation only after an actual copy. Original text stays
  // in flow/accessible, and the button remains immediately actionable.
  const copyFeedback=new WeakMap();
  function clearCopyFeedback(button){
    const prior=copyFeedback.get(button);
    if(!prior)return;
    clearTimeout(prior.timer);prior.mark.remove();
    button.classList.remove('ap-copy-confirmed');
    if(prior.label===null)button.removeAttribute('aria-label');
    else button.setAttribute('aria-label',prior.label);
    copyFeedback.delete(button);
  }
  function showCopyFeedback(button){
    if(!button?.isConnected||button.disabled)return;
    clearCopyFeedback(button);
    const label=button.getAttribute('aria-label');
    if(label===null)button.setAttribute('aria-label',button.textContent.trim());
    const mark=node('span','✓ Copiado','ap-copy-confirmation');mark.setAttribute('aria-hidden','true');
    button.append(mark);button.classList.add('ap-copy-confirmed');
    const state={label,mark,timer:setTimeout(()=>clearCopyFeedback(button),1250)};
    copyFeedback.set(button,state);
  }
  window.apCopyFeedback={show:showCopyFeedback,clear:clearCopyFeedback};
  let copyAttempt=0,infoAttempt=0;
  function releaseCard(){
    ++copyAttempt;++infoAttempt;clearCopyFeedback(shareCopy);clearCopyFeedback(copyInfo);
    if(shareObjectUrl)URL.revokeObjectURL(shareObjectUrl);
    shareObjectUrl='';shareFile=null;shareCaption='';shareTitle='';shareNativeBusy=false;
    cardImage.removeAttribute('src');cardPreview.hidden=true;cardDownload.hidden=true;cardDownload.removeAttribute('href');
    cardShare.hidden=false;cardShare.disabled=true;cardDownload.classList.remove('primary-btn');cardDownload.classList.add('secondary-btn');copyInfo.disabled=true;cardHelp.hidden=true;cardStatus.textContent='';
  }
  function loadCardPhoto(src,ms=6500){
    return new Promise(resolve=>{
      if(!src){resolve(null);return;}
      const img=new Image();img.crossOrigin='anonymous';img.decoding='async';
      let done=false;
      const finish=result=>{if(done)return;done=true;clearTimeout(timer);img.onload=img.onerror=null;resolve(result);};
      const timer=setTimeout(()=>{finish(null);img.removeAttribute('src');},ms);
      img.onload=()=>finish(img.naturalWidth&&img.naturalHeight?img:null);img.onerror=()=>finish(null);img.src=src;
    });
  }
  function wrapCard(ctx,value,width,limit){
    const lines=[];
    for(const paragraph of String(value).replace(/\r\n/g,'\n').split('\n')){
      if(lines.length>=limit)break;
      if(!paragraph.trim()){if(lines.length)lines.push('');continue;}
      let line='';
      for(const word of paragraph.trim().split(/\s+/)){
        if(lines.length>=limit)break;
        if(ctx.measureText((line?line+' ':'')+word).width<=width){line+=(line?' ':'')+word;continue;}
        if(line){lines.push(line);line='';}
        for(const ch of Array.from(word)){
          if(ctx.measureText(line+ch).width>width&&line){lines.push(line);line='';if(lines.length>=limit)break;}
          line+=ch;
        }
      }
      if(lines.length<limit&&line)lines.push(line);
    }
    return lines;
  }
  function drawContained(ctx,img,x,y,w,h){
    const ratio=Math.min(w/img.naturalWidth,h/img.naturalHeight),iw=img.naturalWidth*ratio,ih=img.naturalHeight*ratio;
    ctx.drawImage(img,x+(w-iw)/2,y+(h-ih)/2,iw,ih);
  }
  // Load only when generating a share image. The Inter Latin subsets are
  // self-hosted and licensed under fonts/Inter-OFL.txt; no startup requests.
  let cardFontPromise;
  async function prepareCardFont(){
    const fallback='-apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
    if(typeof FontFace!=='function'||!document.fonts)return fallback;
    if(!cardFontPromise){
      cardFontPromise=Promise.all([400,700].map(async weight=>{
        const url=new URL('fonts/inter-'+weight+'-latn.woff?v=1',document.baseURI);
        const face=new FontFace('AP Share Inter','url('+JSON.stringify(url.href)+') format("woff")',{weight:String(weight)});
        await face.load();document.fonts.add(face);
      })).then(()=>true).catch(()=>{cardFontPromise=null;return false;});
    }
    let timer;
    try{
      const ready=await Promise.race([cardFontPromise,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),2200);})]);
      return ready?'"AP Share Inter", '+fallback:fallback;
    }finally{clearTimeout(timer);}
  }
  function roundedPath(ctx,x,y,w,h,r){
    r=Math.max(0,Math.min(r,w/2,h/2));ctx.beginPath();
    if(ctx.roundRect){ctx.roundRect(x,y,w,h,r);return;}
    ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);
    ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();
  }
  function roundedFill(ctx,x,y,w,h,r,fill,stroke){
    roundedPath(ctx,x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke();}
  }
  function cardDisplayTitle(product){
    const raw=String(product.name).trim();
    // Match the approved sample only when the published description confirms
    // its specific reference; otherwise keep the catalog's display label.
    if(/^9\s*A\.?M\.?\s*[·–-]\s*Presentación rosada$/i.test(raw)&&/\b9\s*AM\s+Pour\s+Femme\b/i.test(String(product.description||'')))return '9 AM Pour Femme';
    return typeof apCatalogDisplayName==='function'?apCatalogDisplayName(product):raw;
  }
  async function createShareCard(product){
    const cover=validCover(product.image_url);
    const [logo,initialPhoto,family]=await Promise.all([loadCardPhoto(new URL('ap-icon-512.png?v=3',document.baseURI).href,2500),loadCardPhoto(cover),prepareCardFont()]);
    // An optimized, same-product public preview is an acceptable fallback,
    // but never substitute another product or transmit an external/private URL.
    const preview=cover?window.apProductGallery?.preview?.(cover):null;
    const photo=initialPhoto||await loadCardPhoto(preview&&preview!==cover?preview:null,3000);
    const canvas=document.createElement('canvas');canvas.width=960;
    let ctx=canvas.getContext('2d');if(!ctx)throw Error('canvas');
    const font=(weight,size)=>weight+' '+size+'px '+family;
    const W=960,photoX=36,photoY=136,photoW=888,infoX=35,infoW=890,tx=64,tw=832;
    const photoH=photo?Math.round(Math.min(1060,Math.max(420,photoW*photo.naturalHeight/photo.naturalWidth))):270;
    const infoY=photoY+photoH-24;
    // Measure every line before setting the canvas height. A long title or
    // description expands the card, not the price or the original photograph.
    const title=cardDisplayTitle(product).slice(0,500),description=String(product.description||'Sin descripción adicional.').trim().slice(0,6000)||'Sin descripción adicional.';
    const titleSize=60,titleLH=72,descSize=30,descLH=44;
    ctx.font=font(700,titleSize);let titleLines=wrapCard(ctx,title,tw,12);
    if(titleLines.length>=12)titleLines=[...titleLines.slice(0,11),'…'];
    const price=format.format(Number(product.sale_price));
    let priceSize=41;
    ctx.font=font(700,priceSize);
    while(ctx.measureText(price).width>358&&priceSize>28){priceSize--;ctx.font=font(700,priceSize);}
    const pillW=Math.min(430,Math.max(276,Math.ceil(ctx.measureText(price).width)+60));
    const pillX=infoX+infoW-30-pillW;
    const category=String(product.category||'PRODUCTO').trim().toLocaleUpperCase('es').slice(0,100)||'PRODUCTO';
    ctx.font=font(700,22);let catLines=wrapCard(ctx,category,pillX-tx-24,3);
    if(catLines.length>=3)catLines=[...catLines.slice(0,2),'…'];
    const titleY=infoY+Math.max(108,catLines.length*30+35);
    const descY=titleY+titleLines.length*titleLH+2;
    ctx.font=font(400,descSize);
    // Bound image dimensions on phones. The untouched full description always
    // remains in the shared text and the exact product link.
    const maxLines=Math.max(1,Math.min(76,Math.floor((4090-descY-220)/descLH)));
    let descLines=wrapCard(ctx,description,tw,maxLines);
    if(descLines.length>=maxLines)descLines=[...descLines.slice(0,Math.max(0,maxLines-1)),'… Consulta la descripción completa en el enlace.'];
    const bottom=Math.max(infoY+319,descY+descLines.length*descLH+28);
    const footerY=bottom+37;
    canvas.height=footerY+142;ctx=canvas.getContext('2d');
    if(!ctx)throw Error('canvas');
    ctx.textBaseline='top';
    const bg=ctx.createLinearGradient(0,0,0,canvas.height);bg.addColorStop(0,'#fef9ec');bg.addColorStop(1,'#e8d9b9');
    ctx.fillStyle=bg;ctx.fillRect(0,0,W,canvas.height);
    roundedFill(ctx,29,19,902,98,49,'#0e0e10');
    if(logo)drawContained(ctx,logo,46,32,71,71);
    else{ctx.fillStyle='#ebbd64';ctx.font=font(700,40);ctx.fillText('AP',46,45);}
    ctx.fillStyle='#fff5df';ctx.font=font(700,36);ctx.fillText('AP ACCESORIOS',132,43);
    ctx.fillStyle='#e8bd65';ctx.font=font(400,17);ctx.fillText('TU TIENDA DE CONFIANZA',133,85);
    // A complete, unaltered product image, including unusual aspect ratios.
    ctx.save();roundedPath(ctx,photoX,photoY,photoW,photoH,60);ctx.clip();
    ctx.fillStyle='#f6eedb';ctx.fillRect(photoX,photoY,photoW,photoH);
    if(photo)drawContained(ctx,photo,photoX,photoY,photoW,photoH);
    else{ctx.font=font(400,32);ctx.fillStyle='#755e30';ctx.textAlign='center';ctx.fillText('Foto no disponible',480,photoY+photoH/2-18);ctx.textAlign='left';}
    ctx.restore();roundedPath(ctx,photoX,photoY,photoW,photoH,60);ctx.strokeStyle='#b59758';ctx.lineWidth=2;ctx.stroke();
    ctx.save();ctx.shadowColor='rgba(45,32,14,.23)';ctx.shadowBlur=22;ctx.shadowOffsetY=10;
    roundedFill(ctx,infoX,infoY,infoW,bottom-infoY,48,'#fff8e9');ctx.restore();
    roundedPath(ctx,infoX,infoY,infoW,bottom-infoY,48);ctx.strokeStyle='#c8ad73';ctx.lineWidth=2;ctx.stroke();
    ctx.fillStyle='#745821';ctx.font=font(700,22);catLines.forEach((line,i)=>ctx.fillText(line,tx,infoY+30+i*30,pillX-tx-24));
    roundedFill(ctx,pillX,infoY+19,pillW,72,36,'#0e0e10');
    ctx.fillStyle='#e8bd65';ctx.font=font(700,priceSize);ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(price,pillX+pillW/2,infoY+56,pillW-30);
    ctx.textAlign='left';ctx.textBaseline='top';
    ctx.fillStyle='#211d15';ctx.font=font(700,titleSize);titleLines.forEach((line,i)=>ctx.fillText(line,tx,titleY+i*titleLH,tw));
    ctx.fillStyle='#4a4133';ctx.font=font(400,descSize);descLines.forEach((line,i)=>ctx.fillText(line,tx,descY+i*descLH,tw));
    ctx.fillStyle='#c9b789';ctx.fillRect(44,footerY,872,2);
    ctx.fillStyle='#795d24';ctx.font=font(700,24);ctx.fillText('COMPRA EN NUESTRA APP',44,footerY+17);
    // Vector arrow works even when the fallback font lacks the glyph.
    ctx.strokeStyle='#795d24';ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(899,footerY+43);ctx.lineTo(913,footerY+29);ctx.moveTo(899,footerY+29);ctx.lineTo(913,footerY+29);ctx.lineTo(913,footerY+43);ctx.stroke();
    ctx.font=font(400,28);ctx.fillStyle='#211d15';ctx.fillText('apaccesorios.github.io/apaccesorios',44,footerY+52,872);
    ctx.font=font(400,20);ctx.fillStyle='#6d604a';ctx.fillText('Precio sujeto a actualización y disponibilidad.',44,footerY+94,872);
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('image')),'image/jpeg',.92));
    if(!blob.size)throw Error('image');canvas.width=canvas.height=1;
    return {file:new File([blob],'AP-'+product.id.slice(0,8)+'.jpg',{type:'image/jpeg'}),hasPhoto:!!photo};
  }
  function supportsFiles(file){
    try{return typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&navigator.canShare({files:[file]});}
    catch{return false;}
  }
  function updateShareActions(){
    const native=!!shareFile&&supportsFiles(shareFile);
    cardShare.disabled=!shareFile||!native||shareNativeBusy;
    cardShare.hidden=!!shareFile&&!native;
    cardDownload.hidden=!shareFile;
    cardDownload.classList.toggle('primary-btn',!native);cardDownload.classList.toggle('secondary-btn',native);
    cardHelp.hidden=!shareFile;
    cardHelp.textContent=native?'Comparte la ficha con la foto. Si el chat no conserva el texto o el enlace, usa Copiar información.':'Este navegador no comparte imágenes directamente. Guarda la ficha y adjúntala al chat; puedes copiar la información y el enlace.';
  }
  async function share(id,name,opener){
    if(sheet.open)return;
    releaseCard();const epoch=++shareEpoch,url=urlFor(id);
    shareButton=opener;shareInput.value=url;shareStatus.textContent='';
    shareWhatsapp.href='https://wa.me/?text='+encodeURIComponent(url);
    sheet.showModal();cardStatus.textContent='Preparando ficha con el precio actualizado…';
    sheet.querySelector('[data-close]').focus({preventScroll:true});
    try{
      // Fetch only the published row; never use admin cost, stock, or notes.
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue',{p_ids:[id.toLowerCase()]});
      if(!currentShare(epoch))return;
      if(error||!Array.isArray(data))throw Error('catalog');
      const p=data.find(row=>row?.id===id.toLowerCase());
      if(!p||p.active===false||typeof p.name!=='string'||!p.name.trim()||!Number.isFinite(Number(p.sale_price))||Number(p.sale_price)<=0){
        cardStatus.textContent='Este producto ya no está publicado o no tiene precio disponible.';return;
      }
      const label=cardDisplayTitle(p);
      shareTitle=label+' · AP Accesorios';
      shareCaption=label+'\nPrecio: '+format.format(p.sale_price)+' COP\n'+(String(p.description||'').trim()||'Sin descripción adicional.');
      shareWhatsapp.href='https://wa.me/?text='+encodeURIComponent(shareCaption+'\n\n'+url);
      copyInfo.disabled=false;
      const result=await createShareCard(p);
      if(!currentShare(epoch))return;
      shareFile=result.file;shareObjectUrl=URL.createObjectURL(shareFile);
      cardImage.src=shareObjectUrl;cardPreview.hidden=false;cardDownload.href=shareObjectUrl;cardDownload.download=shareFile.name;
      cardStatus.textContent=result.hasPhoto?'Ficha lista para compartir.':'Ficha lista, pero no fue posible cargar la foto.';
      updateShareActions();
    }catch{if(currentShare(epoch))cardStatus.textContent='No pudimos preparar la imagen. Puedes compartir el enlace o la información disponible.';}
  }
  cardShare.addEventListener('click',async()=>{
    const epoch=shareEpoch,file=shareFile;
    if(!currentShare(epoch)||!file||!supportsFiles(file)||shareNativeBusy)return;
    const full={files:[file],title:shareTitle,text:shareCaption,url:shareInput.value};
    const textAndFile={files:[file],text:shareCaption+'\n\n'+shareInput.value};
    let data={files:[file]};
    try{if(navigator.canShare(full))data=full;else if(navigator.canShare(textAndFile))data=textAndFile;}catch{}
    shareNativeBusy=true;updateShareActions();
    try{await navigator.share(data);if(currentShare(epoch))shareStatus.textContent='Ficha entregada al menú de compartir.';}
    catch(err){if(currentShare(epoch)&&err?.name!=='AbortError')shareStatus.textContent='No fue posible compartir la imagen directamente. Usa Guardar imagen y adjúntala al chat.';}
    finally{if(currentShare(epoch)){shareNativeBusy=false;updateShareActions();}}
  });
  copyInfo.addEventListener('click',async()=>{
    const epoch=shareEpoch,text=shareCaption+'\n\n'+shareInput.value;
    if(!shareCaption||!currentShare(epoch))return;
    clearCopyFeedback(copyInfo);const attempt=++infoAttempt;
    const current=()=>currentShare(epoch)&&attempt===infoAttempt;
    const success=()=>{if(current()){shareStatus.textContent='Información y enlace copiados.';showCopyFeedback(copyInfo);}};
    try{await navigator.clipboard.writeText(text);success();}
    catch{
      if(!current())return;
      const field=node('textarea');field.value=text;field.setAttribute('readonly','');field.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0';sheet.append(field);field.focus();field.select();
      let ok=false;try{ok=document.execCommand('copy');}catch{}field.remove();copyInfo.focus();
      if(ok)success();else shareStatus.textContent='No se pudo copiar la información. Puedes usar WhatsApp para enviarla como texto.';
    }
  });
  function button(product){
    if(product?.active===false||!idPattern.test(product?.id)||typeof product.name!=='string')return null;
    const id=product.id, name=cardDisplayTitle(product).slice(0,180);
    if(!name)return null;
    const b=node('button','Compartir producto','secondary-btn ap-product-share');
    b.type='button';
    b.setAttribute('aria-label','Compartir producto: '+name);
    b.addEventListener('click',()=>void share(id,name,b));
    return b;
  }
  shareCopy.addEventListener('click',async()=>{
    const epoch=shareEpoch,attempt=++copyAttempt;clearCopyFeedback(shareCopy);
    const current=()=>currentShare(epoch)&&attempt===copyAttempt;
    const success=()=>{if(current()){shareStatus.textContent='Enlace copiado.';showCopyFeedback(shareCopy);}};
    try{
      if(!navigator.clipboard?.writeText)throw Error('No clipboard');
      await navigator.clipboard.writeText(shareInput.value);success();
    }catch{
      if(!current())return;
      shareInput.focus();
      shareInput.select();
      try{shareInput.setSelectionRange(0,shareInput.value.length);}catch{}
      let copied=false;
      try{copied=document.execCommand('copy');}catch{}
      if(copied)success();else shareStatus.textContent='El enlace está seleccionado. Toca «Copiar».';
    }
  });
  for(const dialog of [detail,sheet]){
    dialog.querySelector('[data-close]').addEventListener('click',()=>dialog.close());
  }
  sheet.addEventListener('close',()=>{
    if(sheet.open)return;
    ++shareEpoch;releaseCard();
    if(shareButton?.isConnected&&!shareButton.closest('[hidden]'))shareButton.focus({preventScroll:true});
    shareButton=null;
  });
  detail.addEventListener('close',()=>{
    if(detail.open)return;
    cancelOpeningMotion();
    ++detailRequest;purchaseBusy=false;purchaseButton=null;quantityControl=null;
    const url=new URL(location.href);
    if(url.searchParams.has('producto')){
      url.searchParams.delete('producto');
      history.replaceState(history.state,'',url.href);
    }
  });
  // Capture geometry only for a genuine catalogue/title or novelty-tile open.
  // Opening the image viewer, sharing, and direct links stay exactly as before.
  let clickedPhoto=null,openingMotion=null;
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  function visibleRect(element,container){
    if(!element?.isConnected||element.closest('[hidden]'))return null;
    const r=element.getBoundingClientRect(), bounds=container.getBoundingClientRect();
    return r.width>0&&r.height>0&&r.left>=Math.max(0,bounds.left)-2&&
      r.top>=Math.max(0,bounds.top)-2&&r.right<=Math.min(innerWidth,bounds.right)+2&&
      r.bottom<=Math.min(innerHeight,bounds.bottom)+2?r:null;
  }
  document.addEventListener('click',event=>{
    if(!event.isTrusted||detail.open||reducedMotion.matches)return;
    const opener=event.target instanceof Element?event.target.closest('.ap-catalog-name,.ap-premium-tile'):null;
    const card=opener?.closest('.ap-catalog-card,.ap-premium-tile');
    const region=card?.querySelector('.ap-catalog-image,.ap-premium-tile-photo');
    if(!region)return;
    for(const image of region.querySelectorAll('img')){
      const rect=visibleRect(image,region);
      if(!rect||!image.complete||!image.naturalWidth||!image.currentSrc)continue;
      const origin={rect,src:image.currentSrc,id:card.dataset.apBackProduct||'',at:performance.now()};
      clickedPhoto=origin;
      // The existing click handler calls open synchronously. Do not retain a
      // source for links, retries, programmatic opens, or a different product.
      setTimeout(()=>{if(clickedPhoto===origin)clickedPhoto=null;},0);
      break;
    }
  },true);
  function cancelOpeningMotion(){openingMotion?.();}
  function animateOpeningPhoto(origin,product,epoch){
    const cover=validCover(product.image_url),photo=detail.querySelector('.ap-product-detail-photo');
    const target=photo?.querySelector('img');
    if(!origin||!cover||!target||reducedMotion.matches||!target.animate)return;
    const preview=window.apProductGallery?.preview?.(cover);
    if(origin.src!==cover&&origin.src!==preview)return;
    const deadline=origin.at+650;
    if(performance.now()>=deadline)return;
    let layer=null,copy=null,flight=null,reveal=null,timer=0,started=false,disposed=false;
    const current=()=>!disposed&&detail.open&&detailRequest===epoch&&target.isConnected&&
      !reducedMotion.matches&&performance.now()<deadline;
    const dispose=()=>{
      if(disposed)return;disposed=true;
      clearTimeout(timer);
      target.removeEventListener('load',ready);
      target.removeEventListener('error',dispose);
      copy?.removeEventListener('load',begin);
      copy?.removeEventListener('error',dispose);
      detail.removeEventListener('pointerdown',dispose,true);
      detail.removeEventListener('keydown',dispose,true);
      detail.removeEventListener('scroll',dispose);
      window.removeEventListener('resize',dispose);
      reducedMotion.removeEventListener?.('change',dispose);
      flight?.cancel();reveal?.cancel();layer?.remove();
      if(openingMotion===dispose)openingMotion=null;
    };
    openingMotion=dispose;
    // The dialog opens immediately, even during a slow network request.
    // Only animate a loaded, matching photograph while the user's gesture is recent.
    timer=setTimeout(dispose,Math.max(0,deadline-performance.now()));
    detail.addEventListener('pointerdown',dispose,true);
    detail.addEventListener('keydown',dispose,true);
    detail.addEventListener('scroll',dispose,{passive:true});
    window.addEventListener('resize',dispose,{passive:true});
    reducedMotion.addEventListener?.('change',dispose);
    function begin(){
      if(started)return;
      if(!current()||!target.complete||!target.naturalWidth||target.currentSrc!==origin.src){dispose();return;}
      if(!copy.complete||!copy.naturalWidth)return;
      const to=photo.getBoundingClientRect(),from=origin.rect;
      // Skip geometry that is no longer on-screen or not really enlarging.
      if(to.width<=from.width||to.height<=0||to.left<0||to.right>innerWidth+1||
        to.top<0||to.bottom>innerHeight+1){dispose();return;}
      started=true;clearTimeout(timer);
      const rectFrame=(r,opacity)=>({left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',opacity});
      Object.assign(layer.style,rectFrame(to,1));
      detail.append(layer);
      try{
        const duration=280,easing='cubic-bezier(.2,.75,.25,1)';
        flight=layer.animate([rectFrame(from,1),{...rectFrame(to,1),offset:.8},rectFrame(to,0)],{duration,easing,fill:'both'});
        reveal=target.animate([{opacity:0},{opacity:0,offset:.7},{opacity:1}],{duration,easing});
        flight.finished.then(dispose,dispose);
      }catch{dispose();}
    }
    function ready(){
      if(!current()){dispose();return;}
      if(!target.complete||!target.naturalWidth)return;
      if(target.currentSrc!==origin.src){dispose();return;}
      // A pointer-inert, inaccessible copy of the same loaded public image
      // floats in the dialog's top layer. No real controls move or become blocked.
      if(copy)return;
      layer=node('div','','ap-detail-opening-layer');layer.setAttribute('aria-hidden','true');
      copy=node('img');copy.alt='';copy.draggable=false;copy.decoding='async';
      copy.addEventListener('load',begin,{once:true});copy.addEventListener('error',dispose,{once:true});
      layer.append(copy);copy.src=origin.src;
      if(copy.complete&&copy.naturalWidth)begin();
    }
    target.addEventListener('load',ready,{once:true});
    target.addEventListener('error',dispose,{once:true});
    ready();
  }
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
    photo.setAttribute('aria-label','Ver fotos de '+cardDisplayTitle(product));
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
          image.alt=cardDisplayTitle(product);image.decoding='async';image.fetchPriority='high';image.draggable=false;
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
    const captured=clickedPhoto;clickedPhoto=null;cancelOpeningMotion();
    const origin=captured&&(!captured.id||captured.id===id)?captured:null;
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
      // One exact, current server lookup includes the public boolean. Do not
      // infer availability from cached cards; checkout still revalidates.
      let response=await supabaseClient.rpc('ap_public_catalogue_detail',{p_id:id.toLowerCase()});
      if(!detail.open||epoch!==detailRequest)return;
      const legacy=response.error?.code==='PGRST202'||response.error?.code==='42883';
      if(legacy)response=await supabaseClient.rpc('ap_public_catalogue',{p_ids:[id.toLowerCase()]});
      if(!detail.open||epoch!==detailRequest)return;
      const {data,error}=response;
      if(error||!Array.isArray(data))throw Error('Producto no disponible');
      const row=data.find(item=>item?.id===id.toLowerCase());
      const p=row?{...row,available:!legacy&&typeof row.available==='boolean'?row.available:null}:null;
      const price=Number(p?.sale_price);
      if(!p||typeof p.name!=='string'||!Number.isFinite(price)||price<=0){
        status.textContent='Este producto ya no está disponible en el catálogo.';
        return;
      }
      name.textContent=cardDisplayTitle(p);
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
      const availability=node('p',p.available===true?'Disponible':p.available===false?'Agotado':'Confirma disponibilidad al agregar','ap-detail-availability muted');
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
      animateOpeningPhoto(origin,p,epoch);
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
