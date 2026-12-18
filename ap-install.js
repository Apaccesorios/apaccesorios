(() => {
  'use strict';
  const registration=document.getElementById('registerSection');
  const panel=registration?.querySelector('[data-ap-install]');
  if(!panel)return;
  const action=panel.querySelector('[data-ap-install-action]');
  const hint=panel.querySelector('[data-ap-install-hint]');
  const text=panel.querySelector('[data-ap-install-text]');
  const hide=panel.querySelector('[data-ap-install-hide]');
  const ua=navigator.userAgent||'';
  const apple=/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const android=/Android/i.test(ua)||navigator.userAgentData?.platform==='Android';
  if(!apple&&!android)return;
  const display=[matchMedia('(display-mode: standalone)'),matchMedia('(display-mode: fullscreen)'),matchMedia('(display-mode: minimal-ui)')];
  let pending=null, installed=false;
  function toggleHint(show){
    hint.hidden=!show;
    action.setAttribute('aria-expanded',String(show));
  }
  function refresh(){
    panel.hidden=installed||navigator.standalone===true||display.some(mode=>mode.matches);
    if(panel.hidden)toggleHint(false);
  }
  function guide(){
    text.textContent=apple
      ? 'En Safari, toca Compartir → Añadir a pantalla de inicio. Si aparece «Abrir como app web», actívalo y toca Añadir. Si abriste el enlace dentro de otra app y no ves esa opción, ábrelo en Safari.'
      : 'En Chrome, abre el menú ⋮ y toca Instalar aplicación o Agregar a la pantalla de inicio. Si abriste el enlace dentro de otra app, ábrelo en Chrome.';
    toggleHint(true);
  }
  window.addEventListener('beforeinstallprompt',event=>{
    if(!android)return;
    event.preventDefault();
    pending=event;
  });
  window.addEventListener('appinstalled',()=>{
    installed=true;
    pending=null;
    refresh();
  });
  display.forEach(mode=>{
    if(mode.addEventListener)mode.addEventListener('change',refresh);
    else mode.addListener?.(refresh);
  });
  action.addEventListener('click',async()=>{
    if(registration.hidden||panel.hidden)return;
    if(!pending){guide();return;}
    const prompt=pending;
    pending=null;
    toggleHint(false);
    action.disabled=true;
    try{
      await prompt.prompt();
      const choice=await prompt.userChoice;
      if(choice?.outcome==='accepted'){installed=true;refresh();}
    }catch{
      if(!registration.hidden&&!panel.hidden)guide();
    }finally{ action.disabled=false; }
  });
  hide.addEventListener('click',()=>{toggleHint(false);action.focus();});
  new MutationObserver(()=>{
    if(registration.hidden)toggleHint(false);
  }).observe(registration,{attributes:true,attributeFilter:['hidden']});
  refresh();
})();
