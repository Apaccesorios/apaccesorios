(() => {
  'use strict';
  const ua=navigator.userAgent||'';
  const apple=/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const android=/Android/i.test(ua)||navigator.userAgentData?.platform==='Android';
  if(!apple&&!android)return;
  const display=[matchMedia('(display-mode: standalone)'),matchMedia('(display-mode: fullscreen)'),matchMedia('(display-mode: minimal-ui)')];
  let pending=null, installed=false;
  window.addEventListener('beforeinstallprompt',event=>{
    if(!android)return;
    event.preventDefault();
    pending=event;
  });
  window.addEventListener('appinstalled',()=>{
    installed=true;
    pending=null;
    render.forEach(refresh=>refresh());
  });
  display.forEach(mode=>{
    if(mode.addEventListener)mode.addEventListener('change',()=>render.forEach(refresh=>refresh()));
    else mode.addListener?.(()=>render.forEach(refresh=>refresh()));
  });
  const render=[];
  for (const panel of document.querySelectorAll('[data-ap-install]')) {
  const registration=panel.closest('section');
  const action=panel.querySelector('[data-ap-install-action]');
  const hint=panel.querySelector('[data-ap-install-hint]');
  const text=panel.querySelector('[data-ap-install-text]');
  const hide=panel.querySelector('[data-ap-install-hide]');
  if(!registration||!action||!hint||!text||!hide)continue;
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
  render.push(refresh);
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
      if(choice?.outcome==='accepted'){installed=true;render.forEach(refresh=>refresh());}
    }catch{
      if(!registration.hidden&&!panel.hidden)guide();
    }finally{ action.disabled=false; }
  });
  hide.addEventListener('click',()=>{toggleHint(false);action.focus();});
  new MutationObserver(()=>{
    if(registration.hidden)toggleHint(false);
  }).observe(registration,{attributes:true,attributeFilter:['hidden']});
  refresh();
  }
})();
