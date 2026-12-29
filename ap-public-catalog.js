(() => {
  'use strict';
  if(typeof supabaseClient==='undefined')return;
  const el=id=>document.getElementById(id), btn=(label,run,kind='secondary-btn')=>{
    const b=node('button',label,kind);b.type='button';b.addEventListener('click',run);return b;
  };
  function node(tag,text='',className=''){const e=document.createElement(tag);if(text)e.textContent=text;if(className)e.className=className;return e;}
  const catalog=el('apPublicCatalog'), cart=el('apPublicCart'), gallery=el('apPublicGallery'), opener=el('apPublicCatalogOpen');
  const login=el('loginSection'), authPanel=el('apPublicAuthPanel');
  if(!catalog||!cart||!gallery||!opener||!login||!authPanel)return;
  const showing=()=>!catalog.hidden&&!login.hidden;
  const cartBadge=el('apPublicCartBadge'), refreshBtn=el('apPublicCheckoutRefresh');
  const result=el('apPublicResults'), message=el('apPublicMessage'), query=el('apPublicQuery'), category=el('apPublicCategory');
  const categoryStatus=el('apPublicCategoryStatus');
  const sort=el('apPublicSort'), resetFilters=el('apPublicResetFilters');
  const hasFilters=()=>!!(query.value.trim()||category.value);
  const changedOrder=()=>!!sort?.value&&sort.value!=='name_asc';
  const syncReset=()=>{if(resetFilters)resetFilters.hidden=!hasFilters()&&!changedOrder();};
  const count=el('apPublicCartCount'), submit=el('apGuestBeginCheckout'), more=el('apPublicMore');
  const status=el('apPublicCartStatus'), items=new Map(), products=new Map(), size=30;
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, storeKey='ap-public-cart-v1';
  const snapshotKey='ap-public-catalogue-preview-v1', snapshotAge=5*60*1000;
  function readSnapshot(){
    try{
      const raw=localStorage.getItem(snapshotKey);
      if(!raw||raw.length>100000)return [];
      const snapshot=JSON.parse(raw), age=Date.now()-snapshot.time;
      if(!Number.isFinite(age)||age<0||age>snapshotAge||!Array.isArray(snapshot.rows))return [];
      return snapshot.rows.slice(0,size).map(normalize).filter(Boolean);
    }catch{return [];}
  }
  function writeSnapshot(rows){
    try{localStorage.setItem(snapshotKey,JSON.stringify({time:Date.now(),rows:rows.slice(0,size)}));}catch{}
  }
  const price=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0,maximumFractionDigits:2});
  const showPrice=amount=>price.format(amount);
  let request=0, offset=0, debounce=null, galleryEpoch=0, enabled=false, settled=false;
  function validPhoto(value){
    try{
      const u=new URL(value);
      return u.protocol==='https:'&&u.origin===new URL(SUPABASE_URL).origin&&!u.username&&!u.password&&!u.search&&!u.hash
      &&/^\/storage\/v1\/object\/public\/productos\/[a-z0-9_-]{1,151}\.(?:jpe?g|png|webp)$/i.test(u.pathname)?u.href:null;
    }catch{return null;}
  }
  function normalize(p){
    if(!p||!uuid.test(p.id)||typeof p.name!=='string'||!p.name.trim()||!Number.isFinite(Number(p.sale_price))||Number(p.sale_price)<=0)return null;
    return {id:p.id,name:p.name.slice(0,180),description:String(p.description??'').slice(0,1200),category:String(p.category??'').slice(0,100),sale_price:Number(p.sale_price),available:typeof p.available==='boolean'?p.available:undefined,image_url:validPhoto(p.image_url)};
  }
  function getCart(){return [...items].flatMap(([id,quantity])=>{const p=products.get(id);return p?[{product_id:id,quantity,name:apCatalogDisplayName(p),sale_price:p.sale_price}]:[];});}
  function persist(){
    try{localStorage.setItem(storeKey,JSON.stringify([...items]));}catch{}
    const n=[...items.values()].reduce((a,q)=>a+q,0);
    count.setAttribute('aria-label','Abrir carrito, '+n+(n===1?' producto':' productos'));
    cartBadge.textContent=String(n);
  }
  function edit(id,delta){
    if(delta>0&&!items.has(id)&&items.size===30){
      (cart.open?status:message).textContent='El carrito admite hasta 30 productos distintos.';return false;
    }
    const previous=items.get(id)||0;
    if(delta>0&&previous+delta>20){
      (cart.open?status:message).textContent='Llegaste al máximo de unidades por producto.';return false;
    }
    const hadFocus=cart.open&&document.activeElement?.closest('[data-product-id]')?.dataset.productId===id;
    const n=Math.min(20,previous+delta);
    if(n<=0)items.delete(id);else items.set(id,n);
    persist();
    if(cart.open){
      renderCart();
      const list=el('apPublicCartRows'),row=list.querySelector('[data-product-id="'+id+'"]');
      row?.querySelector(delta>0?'[data-more]':'[data-less]')?.focus();
      if(n!==previous&&previous>0&&n<=0){
        apCartMotion.play(list,'removed');
        if(hadFocus)(list.querySelector('button')||cart.querySelector('[data-ap-public-close]'))?.focus({preventScroll:true});
      }
      else if(n!==previous&&n>0)apCartMotion.play(row?.querySelector('[data-ap-cart-quantity]'),'quantity');
    }
    else message.textContent=products.get(id)?.name+' agregado al carrito.';
    return true;
  }
  const clearUI=typeof montarLimpiezaCarrito==='function'?montarLimpiezaCarrito(el('apPublicCartTools'),{
    canClear:()=>items.size>0,
    clear:()=>{clearCart();return true;},
    focusAfter:()=>cart.querySelector('[data-ap-public-close]')
  }):null;
  cart.addEventListener('close',()=>{if(!cart.open)apCartMotion.stopWithin(cart);clearUI?.reset();});
  function renderCart(){
    clearUI?.update();
    const list=el('apPublicCartRows');apCartMotion.stopWithin(list);list.replaceChildren();
    const lines=getCart();
    for(const p of lines){
      const row=node('li','','ap-public-cart-row');row.dataset.productId=p.product_id;
      const detail=node('div'),amount=node('div',showPrice(p.sale_price)+' × '),quantity=node('span',String(p.quantity));
      quantity.dataset.apCartQuantity='';quantity.style.display='inline-block';amount.append(quantity);detail.append(node('strong',p.name),amount);
      const controls=node('div','','ap-public-actions');
      const minus=btn('−',()=>edit(p.product_id,-1)), plus=btn('+',()=>edit(p.product_id,1));
      minus.dataset.less='';plus.dataset.more='';plus.disabled=p.quantity>=20;
      minus.setAttribute('aria-label','Quitar una unidad de '+p.name);
      plus.setAttribute('aria-label','Agregar una unidad de '+p.name);
      controls.append(minus,plus);row.append(detail,controls);list.append(row);
    }
    el('apPublicSubtotal').textContent='Subtotal de productos: '+showPrice(lines.reduce((a,p)=>a+p.sale_price*p.quantity,0));
    status.textContent=lines.length?'El precio y la disponibilidad se confirman al hacer el pedido.':items.size&&!settled?'Verificando productos guardados…':'Tu carrito está vacío.';
    submit.disabled=!lines.length||!settled||!enabled;
    refreshBtn.hidden=!lines.length||enabled;
    if(lines.length&&!enabled)status.textContent='La compra sin cuenta no está disponible en esta versión. Actualiza la app para reintentar sin perder tu carrito.';
  }
  function clearCart(){items.clear();settled=true;persist();renderCart();}
  function showCart(){if(!showing()||cart.open)return;renderCart();cart.showModal();apCartMotion.play(el('apPublicCartPanel'),'open');if(!settled)void refreshCart();}
  function addSharedProduct(value,quantity=1){
    if(!showing())return 'view';
    const product=normalize(value);
    if(!product||product.available!==true)return 'stock';
    if(!Number.isSafeInteger(quantity)||quantity<1||quantity>20-(items.get(product.id)||0))return 'quantity';
    if(!items.has(product.id)&&items.size>=30)return 'limit';
    products.set(product.id,product);
    return edit(product.id,quantity)?'added':'limit';
  }
  async function restore(){
    let raw=[];
    try{const saved=JSON.parse(localStorage.getItem(storeKey)||'[]');if(Array.isArray(saved))raw=saved.slice(0,30);}catch{}
    for(const line of raw){
      if(Array.isArray(line)&&uuid.test(String(line[0]))&&Number.isInteger(line[1])&&line[1]>0&&line[1]<=20)items.set(line[0],line[1]);
    }
    persist();
    await refreshCart();
  }
  let cartRefresh=null;
  function refreshCart(){
    if(cartRefresh)return cartRefresh;
    cartRefresh=refreshCartNow().finally(()=>{cartRefresh=null;});
    return cartRefresh;
  }
  async function refreshCartNow(){
    if(!items.size){settled=true;if(cart.open)renderCart();return;}
    try{
      const ids=[...items.keys()];
      const snapshot=new Map(ids.map(id=>[id,products.get(id)]));
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue',{p_ids:ids});
      if(error||!Array.isArray(data))throw Error('catalog');
      const present=new Set(data.map(normalize).filter(p=>p&&snapshot.has(p.id)).map(p=>{
        if(products.get(p.id)===snapshot.get(p.id))products.set(p.id,p);
        return p.id;
      }));
      for(const id of ids)if(!present.has(id)&&products.get(id)===snapshot.get(id))items.delete(id);
      settled=true;persist();if(cart.open)renderCart();
    }catch{if(cart.open){renderCart();status.textContent='No pudimos verificar tu carrito guardado. Vuelve a abrirlo para reintentar.';}}
  }
  function picture(img,source,index){
    img.alt='';img.loading=index<2?'eager':'lazy';img.fetchPriority=index<2?'high':'low';img.decoding='async';img.width=240;img.height=240;
    img.draggable=false;
    const fallback=()=>img.replaceWith(node('span','Foto no disponible','ap-public-photo-unavailable'));
    if(window.apProductGallery?.loadPreview)window.apProductGallery.loadPreview(img,source,fallback);
    else{img.addEventListener('error',fallback,{once:true});img.src=source;}
  }
  async function photos(p){
    if(gallery.open)return;
    const token=++galleryEpoch;
    el('apPublicGalleryTitle').textContent=apCatalogDisplayName(p);gallery.showModal();
    const stage=el('apPublicGalleryImage'), caption=el('apPublicGalleryCount'), previous=el('apPublicPrevPhoto'), next=el('apPublicNextPhoto');
    let list=p.image_url?[p.image_url]:[], i=0;
    const advance=delta=>{if(list.length>1){i=(i+delta+list.length)%list.length;paint();}};
    const paint=()=>{
      stage.replaceChildren();
      if(list.length){
        const source=list[i], frame=node('div','','ap-public-photo-frame');
        const original=node('img');original.alt=apCatalogDisplayName(p);original.decoding='async';original.draggable=false;original.fetchPriority='high';
        const previewUrl=window.apProductGallery?.preview(source);
        let preview=null;
        if(previewUrl){
          preview=node('img');preview.alt='';preview.setAttribute('aria-hidden','true');
          window.apProductGallery.loadPreview(preview,source,()=>preview.remove());
          frame.append(preview);
        }
        const loading=node('p','Cargando foto…','ap-public-photo-loading');
        loading.setAttribute('role','status');
        if(preview)preview.addEventListener('load',()=>{loading.hidden=true;},{once:true});
        const zoom=image=>{
          if(typeof configurarGestosFotoProducto==='function')configurarGestosFotoProducto(frame,image,advance);
        };
        original.hidden=true;
        original.addEventListener('load',()=>{
          original.hidden=false;preview?.remove();loading.remove();zoom(original);
        },{once:true});
        original.addEventListener('error',()=>{
          if(preview?.isConnected){
            const usePreview=()=>{if(preview.naturalWidth){loading.remove();zoom(preview);}};
            if(preview.naturalWidth)usePreview();
            else preview.addEventListener('load',usePreview,{once:true});
          }
          loading.hidden=false;loading.textContent='No se pudo cargar la foto original.';
        },{once:true});
        frame.append(original,loading);stage.append(frame);original.src=source;
      }else stage.append(node('p','No hay fotos para mostrar.'));
      previous.hidden=next.hidden=list.length<2;
      caption.textContent=list.length?(i+1)+' de '+list.length:'';
    };
    previous.onclick=()=>advance(-1);next.onclick=()=>advance(1);
    paint();
    try{
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue_gallery',{p_id:p.id});
      if(token!==galleryEpoch||!gallery.open||error||!Array.isArray(data))return;
      const validated=[...new Set(data.map(validPhoto).filter(Boolean))].slice(0,8);
      if(validated.length){
        const current=list[i];list=validated;i=Math.max(0,list.indexOf(current));
        if(list[i]!==current)paint();
        else{
          previous.hidden=next.hidden=list.length<2;
          caption.textContent=(i+1)+' de '+list.length;
        }
      }
    }catch{}
  }
  function row(p,index,previewOnly=false){
    const card=node('article','','ap-public-product ap-catalog-card');card.dataset.apBackProduct=p.id;
    const photo=btn(p.image_url?'':'Sin foto',()=>void photos(p),'ap-public-photo');
    photo.setAttribute('aria-label','Ver fotos de '+apCatalogDisplayName(p));photo.disabled=!p.image_url;
    if(p.image_url){const img=node('img');picture(img,p.image_url,index);photo.append(img);}
    const image=node('div','','ap-catalog-image');image.append(photo);
    const info=node('div','','ap-catalog-info');info.append(apCatalogTitle(p));
    info.append(node('p',showPrice(p.sale_price),'ap-catalog-price'));
    const buy=node('div','','ap-catalog-actions ap-catalog-buy');
    const share=apCatalogShare(p);if(share)buy.append(share);
    const add=btn('',()=>{
      if(!showing()||add.disabled||products.get(p.id)?.available===false)return;
      if(edit(p.id,1))apCatalogConfirmAdded(add,'apPublicCartBadge');
    },'primary-btn');
    add.disabled=previewOnly||p.available===false;
    apCatalogAdd(add,p.available!==false,'Agregar');
    if(previewOnly)add.dataset.apPublicPreview='';
    buy.append(add);card.append(image,info,buy);
    return card;
  }
  let lastRequestedCategory=category.value;
  async function load(reset,fromCategory=false){
    if(!catalogueVisible())return;
    const animateCategory=reset&&fromCategory&&category.value!==lastRequestedCategory;
    lastRequestedCategory=category.value;
    if(reset)window.apCategoryMotion?.stop(result);
    syncReset();
    const token=++request;
    offset=reset?0:offset;
    const filters={p_query:query.value.trim(),p_category:category.value,p_offset:offset,
      p_sort:sort?.value||'name_asc'};
    const isHome=reset&&!filters.p_query&&!filters.p_category&&filters.p_sort==='name_asc';
    const snapshot=isHome?readSnapshot():[];
    if(reset){
      const fragment=document.createDocumentFragment();
      snapshot.forEach((p,index)=>fragment.append(row(p,index,true)));
      result.replaceChildren(fragment);
      more.hidden=true;
    }
    more.disabled=true;
    message.textContent=snapshot.length?'Actualizando precios y disponibilidad…':'Cargando productos…';
    try{
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue_v2',filters);
      if(token!==request||!showing())return;
      if(error||!Array.isArray(data))throw Error('catalog');
      const rows=data.map(normalize).filter(Boolean);
      rows.forEach(p=>products.set(p.id,p));
      if(snapshot.length&&JSON.stringify(snapshot)===JSON.stringify(rows)){
        const buttons=result.querySelectorAll('[data-ap-public-preview]');
        buttons.forEach((button,i)=>{button.disabled=rows[i].available===false;delete button.dataset.apPublicPreview;});
      }else{
        const fragment=document.createDocumentFragment();
        rows.forEach((p,index)=>fragment.append(row(p,offset+index)));
        if(reset)result.replaceChildren(fragment);else result.append(fragment);
      }
      if(animateCategory)window.apCategoryMotion?.reveal(result);
      if(isHome)writeSnapshot(rows);
      document.dispatchEvent(new Event('ap:catalogue-ready'));
      offset+=data.length;more.hidden=data.length<size;
      const visible=result.childElementCount;
      message.textContent=visible===1?'Mostrando 1 producto.':visible?'Mostrando '+visible+' productos.':
        hasFilters()?'No encontramos productos con esos filtros.':'Todavía no hay productos para mostrar.';
    }catch{
      if(token!==request||!showing())return;
      if(reset)more.hidden=true;
      const detail=snapshot.length?'Vista guardada. No pudimos actualizar precios ni disponibilidad. ':'No pudimos cargar el catálogo. ';
      message.replaceChildren(document.createTextNode(detail),btn('Reintentar',()=>{void fillCategories();void load(reset);}));
    }finally{if(token===request)more.disabled=false;}
  }
  let categoryPending=false,categoriesReady=false;
  async function fillCategories(){
    if(categoriesReady||categoryPending)return;
    categoryPending=true;category.disabled=true;
    if(categoryStatus){
      categoryStatus.hidden=false;
      categoryStatus.textContent='Cargando categorías…';
    }
    try{
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue_categories');
      if(!Array.isArray(data)||error)throw Error('categories');
      for(const row of data){if(typeof row?.category==='string')category.add(new Option(row.category,row.category));}
      categoriesReady=true;category.disabled=false;
      if(categoryStatus){categoryStatus.hidden=true;categoryStatus.replaceChildren();}
    }catch{
      categoryStatus?.replaceChildren(
        document.createTextNode('No pudimos cargar las categorías. '),
        btn('Reintentar categorías',()=>void fillCategories())
      );
    }finally{categoryPending=false;}
  }
  const showcase=el('apPremiumGuest');
  const catalogueVisible=()=>showing()&&(!showcase||showcase.hidden);
  let active=false,catalogueActive=false;
  function syncHome(){
    if(showing()){
      if(!active){active=true;void fillCategories();if(!settled)void refreshCart();}
      const next=catalogueVisible();
      if(next&&!catalogueActive){catalogueActive=true;void load(true);void fillCategories();}
      else if(!next&&catalogueActive){catalogueActive=false;++request;clearTimeout(debounce);}
    }else if(active){
      active=false;catalogueActive=false;++request;clearTimeout(debounce);
      if(cart.open)cart.close();
      if(gallery.open)gallery.close();
    }
  }
  const sectionObserver=new MutationObserver(syncHome);
  sectionObserver.observe(login,{attributes:true,attributeFilter:['hidden']});
  sectionObserver.observe(catalog,{attributes:true,attributeFilter:['hidden']});
  if(showcase)sectionObserver.observe(showcase,{attributes:true,attributeFilter:['hidden']});
  const dock=catalog.querySelector('.ap-public-bottom');
  if(dock&&typeof ResizeObserver==='function'){
    new ResizeObserver(()=>{
      const height=dock.offsetHeight;
      if(height)catalog.style.setProperty('--ap-public-dock-height',height+'px');
    }).observe(dock,{box:'border-box'});
  }
  function goToCatalogTop(){
    window.scrollTo(0,0);
    const showcase=el('apPremiumGuest');
    const title=showcase&&!showcase.hidden?showcase.querySelector('h2'):el('apPublicTitle');
    if(title){title.tabIndex=-1;title.focus({preventScroll:true});}
  }
  el('apPublicCatalogTab')?.addEventListener('click',()=>{window.apBack?.before();window.apPremium?.guestCatalog();goToCatalogTop();});
  el('apPremiumGuestHome')?.addEventListener('click',()=>{window.apBack?.before();window.apPremium?.guestHome();goToCatalogTop();});
  opener.addEventListener('click',()=>{
    window.apBack?.before();authPanel.hidden=true;catalog.hidden=false;window.apPremium?.guestHome();syncHome();goToCatalogTop();
  });
  for(const dialog of [cart,gallery])dialog.querySelector('[data-ap-public-close]').addEventListener('click',()=>dialog.close());
  refreshBtn.addEventListener('click',()=>window.location.reload());
  const galleryOutside=event=>{
    if(event.target!==gallery)return false;
    const rect=gallery.getBoundingClientRect();
    return event.clientX<rect.left||event.clientX>=rect.right||event.clientY<rect.top||event.clientY>=rect.bottom;
  };
  let startedOutside=false;
  gallery.addEventListener('pointerdown',event=>{startedOutside=event.isPrimary&&galleryOutside(event);});
  gallery.addEventListener('pointercancel',()=>{startedOutside=false;});
  gallery.addEventListener('click',event=>{
    if(startedOutside&&galleryOutside(event))gallery.close();
    startedOutside=false;
  });
  gallery.addEventListener('close',()=>{startedOutside=false;++galleryEpoch;el('apPublicGalleryImage').replaceChildren();});
  count.addEventListener('click',showCart);
  submit.addEventListener('click',()=>{
    const lines=getCart();if(!enabled||!lines.length||!settled)return;
    cart.close();document.dispatchEvent(new CustomEvent('ap:guest-checkout',{detail:{items:lines,opener:count}}));
  });
  more.addEventListener('click',()=>void load(false));
  query.addEventListener('input',()=>{
    // Invalidate old search responses immediately; don't wait for the debounce.
    ++request;window.apCategoryMotion?.stop(result);syncReset();clearTimeout(debounce);debounce=setTimeout(()=>void load(true),250);
  });
  category.addEventListener('change',()=>{clearTimeout(debounce);void load(true,true);});
  sort?.addEventListener('change',()=>{clearTimeout(debounce);void load(true);});
  resetFilters?.addEventListener('click',()=>{
    clearTimeout(debounce);
    query.value='';category.value='';
    if(sort)sort.value='name_asc';
    void load(true);
    message.focus({preventScroll:true});
  });
  const guestHistory=el('apPublicGuestHistory');
  guestHistory?.addEventListener('click',()=>{
    if(typeof window.apGuestCheckout?.openOrders==='function')window.apGuestCheckout.openOrders();
    else message.textContent='No pudimos abrir tus pedidos. Recarga la app en esta pestaña para reintentar.';
  });
  el('apPublicCredit').addEventListener('click',()=>{
    el('showRegisterBtn')?.click();window.scrollTo(0,0);
  });
  el('apPublicLogin').addEventListener('click',()=>{
    window.apBack?.before();catalog.hidden=true;authPanel.hidden=false;syncHome();window.scrollTo(0,0);
    el('email')?.focus({preventScroll:true});
  });
  window.apPublicCatalog={getCart,clearCart,showCart,showing,addSharedProduct,showPhotos:photos,enableCheckout(){enabled=true;renderCart();}};
  void restore();syncHome();
})();
