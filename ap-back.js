(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const back=el('apAppBack');if(!back)return;
  const visible=n=>!!n&&n.isConnected&&!n.closest('[hidden]');
  const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const guest=()=>visible(el('loginSection'))||visible(el('registerSection'))||visible(el('resetPasswordSection'));
  const tab=(prefix,prop,selector='[aria-pressed="true"]')=>document.querySelector('['+prefix+']'+selector)?.dataset[prop]||null;
  const adminMap=()=>typeof adminViews==='undefined'?{}:adminViews;
  let stack=[],pending=null,role='',restoring=false,rev=0,scrollRev=0,activated=null;
  const modals=[];
  function currentRole(){
    return visible(el('adminSection'))?'admin':visible(el('customerSection'))?'customer':guest()?'guest':'';
  }
  function snapshot(){
    const role=currentRole();
    if(!role)return null;
    let view='',inner='',product=null,order=null,profile=null,edit=null;
    if(role==='admin'){
      view=Object.keys(adminMap()).find(key=>visible(adminMap()[key]))||'home';
      if(view==='customers'&&visible(el('adminCustomerDetail'))){
        const detail=el('adminCustomerDetail');profile=detail.dataset.apBackCustomer||null;
        inner=detail.querySelector('[data-customer-tab][aria-selected=true]')?.dataset.customerTab||'information';
      }else if(view==='apeople')inner=tab('data-admin-apeople-view','adminApeopleView')||'feed';
      else if(view==='register'){const value=el('productId')?.value;edit=idPattern.test(value)?value:null;}
    }else if(role==='customer'){
      view=tab('data-customer-view','customerView','[aria-current=page]')||'catalog';
      if(view==='apeople'){
        inner=typeof apeopleVistaActual!=='undefined'?apeopleVistaActual:'community';
        product=typeof apeopleProductoFiltro!=='undefined'?apeopleProductoFiltro:null;
        order=typeof apeoplePedidoFiltro!=='undefined'?apeoplePedidoFiltro:null;
      }
    }else if(visible(el('registerSection')))view=visible(el('apCreditIntro'))?'credit':'register';
    else if(visible(el('resetPasswordSection')))view='reset';
    else view=visible(el('apPublicCatalog'))?(visible(el('apPremiumGuest'))?'home':'catalog'):'login';
    const target=activated&&Date.now()-activated.at<1100?activated.node:null;
    const anchor=visible(target)?target.closest('[data-ap-back-product],[data-ap-customer-order]'):null;
    return {role,view,inner,product,order,profile,edit,y:Math.max(0,window.scrollY),
      anchor:anchor?.dataset.apBackProduct||anchor?.dataset.apCustomerOrder||null,
      anchorType:anchor?.hasAttribute('data-ap-customer-order')?'data-ap-customer-order':'data-ap-back-product',
      anchorTop:anchor?.getBoundingClientRect().top||0};
  }
  function key(state){return state&&[state.role,state.view,state.inner,state.product,state.order,state.profile,state.edit].join('|');}
  function syncRole(){
    const now=currentRole();
    if(now!==role){role=now;stack=[];++rev;++scrollRev;}
    back.hidden=!stack.length;
  }
  function before(){
    if(restoring||pending)return;
    const from=snapshot();if(!from)return;
    pending=from;
    queueMicrotask(()=>{
      pending=null;const to=snapshot();
      syncRole();
      if(!restoring&&from.role===to?.role&&key(from)!==key(to)){
        stack.push(from);if(stack.length>32)stack.shift();back.hidden=false;
      }
    });
  }
  function cancelScroll(){++scrollRev;}
  document.addEventListener('pointerdown',cancelScroll,true);
  document.addEventListener('wheel',cancelScroll,{capture:true,passive:true});
  document.addEventListener('click',event=>{activated={node:event.target instanceof Element?event.target:null,at:Date.now()};},true);
  function clear(){stack=[];pending=null;++rev;++scrollRev;back.hidden=true;}
  function restoreScroll(state,token){
    const allowed=()=>token===scrollRev&&currentRole()===state.role&&key(snapshot())===key(state);
    const go=(attempt=0)=>{
      if(!allowed())return;
      if(state.role==='admin'&&state.view==='products'&&idPattern.test(state.anchor))adminInventoryEnsure?.(state.anchor);
      const call=document.querySelectorAll('['+state.anchorType+']');
      const anchor=idPattern.test(state.anchor)?[...call].find(node=>node.getAttribute(state.anchorType)===state.anchor&&visible(node)):null;
      if(anchor){
        const top=anchor.getBoundingClientRect().top;
        window.scrollTo(0,Math.max(0,window.scrollY+top-state.anchorTop));
        const focus=anchor.querySelector('button:not([disabled])')||anchor;
        if(focus===anchor)anchor.tabIndex=-1;
        focus.focus({preventScroll:true});return;
      }
      if(!state.anchor&&attempt>0&&document.documentElement.scrollHeight-innerHeight>=state.y){
        window.scrollTo(0,state.y);return;
      }
      window.scrollTo(0,state.y);
      if(attempt<12)setTimeout(()=>go(attempt+1),105);
    };requestAnimationFrame(()=>go());
  }
  async function restore(state){
    const token=++rev,scroll=++scrollRev;restoring=true;
    try{
      if(state.role==='admin'){
        if(state.view==='register'&&idPattern.test(state.edit)){
          const row=typeof adminProducts!=='undefined'?adminProducts.find(x=>x.id===state.edit):null;
          if(row)editarProducto(row);else mostrarVistaAdmin('products');
        }else{
          const loaded=mostrarVistaAdmin(state.view);
          if(state.view==='apeople'&&state.inner&&state.inner!=='feed')mostrarVistaAPeopleAdmin(state.inner);
          if(state.view==='customers'&&idPattern.test(state.profile)){
            await loaded;
            if(token!==rev||currentRole()!==state.role||!visible(adminMap().customers))return;
            abrirFichaCliente(state.profile);
            el('adminCustomerDetail')?.querySelector('[data-customer-tab="'+state.inner+'"]')?.click();
          }
        }
      }else if(state.role==='customer'){
        mostrarVistaCliente(state.view,state.view==='apeople'?{vista:state.inner,productoId:state.product,pedidoId:state.order}:{});
      }else if(state.view==='catalog'||state.view==='home'||state.view==='login'){
        showLogin('',state.view!=='login');
        if(state.view==='catalog')window.apPremium?.guestCatalog();
      }else if(state.view==='reset')showResetPassword();
      else if(state.view==='credit'||state.view==='register'){
        showRegister();
        if(state.view==='register'){el('apCreditIntro').hidden=true;el('registerForm').hidden=false;}
      }
      restoreScroll(state,scroll);
    }finally{restoring=false;syncRole();}
  }
  back.addEventListener('click',()=>{
    if(restoring)return;
    const now=currentRole();while(stack.length&&stack.at(-1).role!==now)stack.pop();
    const previous=stack.pop();back.hidden=!stack.length;
    if(previous)void restore(previous);
  });
  const svg=()=>{
    const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
    s.setAttribute('viewBox','0 0 24 24');s.setAttribute('width','18');s.setAttribute('height','18');s.setAttribute('aria-hidden','true');
    p.setAttribute('d','m11 5-7 7 7 7M4 12h16');p.setAttribute('fill','none');p.setAttribute('stroke','currentColor');p.setAttribute('stroke-width','1.8');p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round');s.append(p);return s;
  };
  function returnDialog(dialog){
    if(!visible(dialog))return;
    if(dialog.id==='apGuestCheckout'){window.apGuestCheckout?.goBack();return;}
    if(dialog.id==='customerCartModal'){
      if(typeof enviandoPedido!=='undefined'&&enviandoPedido)return;
      if(visible(el('checkoutPaymentStep'))){editarEntregaCheckout();return;}
      if(visible(el('checkoutArea'))){volverAlCarrito();return;}
      cerrarCarrito();return;
    }
    if(typeof dialog.requestClose==='function'){dialog.requestClose();return;}
    if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
  }
  function addDialogBack(dialog){
    if(dialog.querySelector(':scope > .ap-local-back-row')||dialog.querySelector('[data-ap-local-back]'))return;
    const row=document.createElement('div');row.className='ap-local-back-row';
    const b=document.createElement('button');b.type='button';b.className='secondary-btn ap-back-control';
    b.dataset.apLocalBack='';b.append(svg(),document.createTextNode('Volver'));
    b.addEventListener('click',()=>returnDialog(dialog));
    // The full-screen product viewer must keep a single grid child, its panel.
    // Put the back action in the visual header rather than creating another row.
    const photoHeader=dialog.matches('.apeople-photo-viewer,#apPublicGallery')
      ? dialog.querySelector('.apeople-viewer-header, header') : null;
    if(photoHeader){b.classList.add('ap-viewer-back');photoHeader.prepend(b);return;}
    row.append(b);
    const header=dialog.querySelector('header');
    const host=dialog.id==='customerCartModal'?el('customerCartPanel'):dialog;
    if(header)header.after(row);else host?.prepend(row);
  }
  let scheduled=false;
  function scan(){
    scheduled=false;syncRole();
    for(const node of document.querySelectorAll('dialog[open],#customerCartModal:not([hidden])')){
      if(visible(node))addDialogBack(node);
    }
  }
  new MutationObserver(()=>{
    if(!scheduled){scheduled=true;requestAnimationFrame(scan);}
  }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden']});
  window.apBack={before,clear};scan();
})();
