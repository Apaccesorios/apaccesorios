/* Track the interaction that caused focus, not WebKit's programmatic restoration. */
(() => {
  'use strict';
  const root=document.documentElement;
  const pointer=()=>{root.dataset.apInput='pointer';};
  for(const type of ['pointerdown','touchstart','mousedown']){
    document.addEventListener(type,pointer,{capture:true,passive:true});
  }
  document.addEventListener('keydown',event=>{
    if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
    if(['Tab','Escape','Enter',' ','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(event.key)){
      root.dataset.apInput='keyboard';
    }
  },true);
})();
