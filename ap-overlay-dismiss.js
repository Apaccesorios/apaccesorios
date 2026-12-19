(() => {
  'use strict';
  let pointer=null,touch=null;
  const panels={
    apPublicCart:'#apPublicCartPanel',
    customerCartModal:'#customerCartPanel',
    apeoplePhotoViewer:'.ap-viewer-panel',
  };
  const legacy=node=>node?.id==='customerCartModal'&&!node.hidden;
  const active=node=>legacy(node)||(node?.tagName==='DIALOG'&&node.open);
  const actualModalSelector=typeof CSS!=='undefined'&&CSS.supports?.('selector(:modal)');
  function topFrom(target){
    if(active(target)&&(legacy(target)||!actualModalSelector||target.matches(':modal')))return target;
    // Some browsers retarget native backdrop events to the document itself.
    if(actualModalSelector&&(target===document.body||target===document.documentElement)){
      const focused=document.activeElement?.closest('dialog:modal');
      if(focused)return focused;
      const visible=document.querySelectorAll('dialog:modal');
      if(visible.length===1)return visible[0];
    }
    return null;
  }
  function outside(node,x,y){
    if(!active(node))return false;
    const area=panels[node.id]&&node.querySelector(panels[node.id]) || node;
    const r=area.getBoundingClientRect();
    return x<r.left||x>=r.right||y<r.top||y>=r.bottom;
  }
  const moved=(start,x,y)=>Math.hypot(start.x-x,start.y-y)>10;
  function close(node){
    if(!active(node))return;
    if(legacy(node)){
      if(typeof enviandoPedido!=='undefined'&&enviandoPedido)return;
      if(typeof cerrarCarrito==='function'){
        cerrarCarrito();
        document.getElementById('customerCartFab')?.focus({preventScroll:true});
      }
      return;
    }
    // Preserve the protection of the transfer proof upload even when this
    // form doesn't have its own Escape/cancel guard yet.
    if(node.querySelector('.ap-transfer-proof button[type="submit"]:disabled, [aria-busy="true"][data-ap-modal-busy]'))return;
    if(typeof node.requestClose==='function')node.requestClose();
    else if(node.dispatchEvent(new Event('cancel',{cancelable:true})))node.close();
  }

  document.addEventListener('pointerdown',event=>{
    const node=topFrom(event.target);
    pointer=event.pointerType!=='touch'&&event.isPrimary&&event.button===0&&node&&outside(node,event.clientX,event.clientY)
      ? {node,id:event.pointerId,x:event.clientX,y:event.clientY} : null;
  },true);
  document.addEventListener('pointermove',event=>{
    if(pointer?.id===event.pointerId&&moved(pointer,event.clientX,event.clientY))pointer=null;
  },true);
  document.addEventListener('pointercancel',()=>{pointer=null;},true);
  document.addEventListener('click',event=>{
    const node=topFrom(event.target);
    if(!node||!outside(node,event.clientX,event.clientY))return;
    // Prevent old backdrop click handlers from closing on an inside-to-outside drag.
    event.stopPropagation();
    if(pointer?.node===node&&!moved(pointer,event.clientX,event.clientY))close(node);
    pointer=null;
  },true);

  document.addEventListener('touchstart',event=>{
    const p=event.touches[0],node=topFrom(event.target);
    touch=event.touches.length===1&&node&&outside(node,p.clientX,p.clientY)
      ? {node,id:p.identifier,x:p.clientX,y:p.clientY} : null;
  },{capture:true,passive:true});
  document.addEventListener('touchmove',event=>{
    const p=event.touches[0];
    if(touch&&(event.touches.length!==1||p.identifier!==touch.id||moved(touch,p.clientX,p.clientY)))touch=null;
  },{capture:true,passive:true});
  document.addEventListener('touchcancel',()=>{touch=null;},true);
  document.addEventListener('touchend',event=>{
    const p=event.changedTouches[0],start=touch;touch=null;
    if(!start||event.touches.length||p?.identifier!==start.id||moved(start,p.clientX,p.clientY))return;
    if(topFrom(event.target)!==start.node||!outside(start.node,p.clientX,p.clientY))return;
    if(event.cancelable)event.preventDefault();
    event.stopPropagation();
    close(start.node);
  },{capture:true,passive:false});
})();
