(() => {
  'use strict';
  const ua=navigator.userAgent||'';
  const apple=/iPhone|iPad|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const android=/Android/i.test(ua)||navigator.userAgentData?.platform==='Android';
  if(!apple&&!android)return;
  const chromeOnApple=apple&&/\bCriOS\//i.test(ua);

  const login=document.getElementById('loginSection');
  const catalogue=document.getElementById('apPublicCatalog');
  const guest=()=>!!login&&!!catalogue&&!login.hidden&&!catalogue.hidden;
  const display=['standalone','fullscreen','minimal-ui'].map(mode=>matchMedia('(display-mode: '+mode+')'));
  const render=[];
  let pending=null, installed=false;
  const refreshAll=()=>render.forEach(refresh=>refresh());

  window.addEventListener('beforeinstallprompt',event=>{
    if(!android)return;
    event.preventDefault();
    pending=event;
  });
  window.addEventListener('appinstalled',()=>{
    installed=true;
    pending=null;
    refreshAll();
  });
  display.forEach(mode=>{
    if(mode.addEventListener)mode.addEventListener('change',refreshAll);
    else mode.addListener?.(refreshAll);
  });

  for(const panel of document.querySelectorAll('[data-ap-install]')){
    const container=panel.closest('dialog, section');
    const action=panel.querySelector('[data-ap-install-action]');
    const hint=panel.querySelector('[data-ap-install-hint]');
    const text=panel.querySelector('[data-ap-install-text]');
    const hide=panel.querySelector('[data-ap-install-hide]');
    if(!container||!action||!hint||!text||!hide)continue;
    const dialog=container.tagName==='DIALOG';
    const canOffer=()=>!installed&&navigator.standalone!==true&&!display.some(mode=>mode.matches)&&
      (!panel.hasAttribute('data-ap-install-guest')||guest())&&
      (dialog?container.open:!container.hidden);

    const doneLabel=hide.textContent;
    let confirmButton=null;
    if(android){
      const buttons=document.createElement('div');
      buttons.className='ap-install-choice';
      confirmButton=document.createElement('button');
      confirmButton.type='button';
      confirmButton.className='primary-btn';
      confirmButton.textContent='Confirmar';
      confirmButton.hidden=true;
      hide.before(buttons);
      buttons.append(hide,confirmButton);
    }

    function toggleHint(show){
      if(!show&&confirmButton){
        confirmButton.hidden=true;
        hide.textContent=doneLabel;
      }
      hint.hidden=!show;
      action.setAttribute('aria-expanded',String(show));
    }
    function refresh(){
      panel.hidden=!canOffer();
      if(panel.hidden)toggleHint(false);
    }
    function guide(){
      if(confirmButton)confirmButton.hidden=true;
      hide.textContent=doneLabel;
      if(apple){
        const chrome='Chrome: toca Compartir junto a la barra de direcciones → Agregar a la pantalla principal → Agregar.';
        const safari='Safari: toca Compartir → Agregar a Inicio. Activa «Abrir como app web» si aparece y toca Agregar.';
        const note='Si estás dentro de WhatsApp o Instagram, abre este mismo enlace en Chrome o Safari.';
        text.textContent=[...(chromeOnApple?[chrome,safari]:[safari,chrome]),note].join('\n');
      }else{
        text.textContent='En Chrome, toca ⋮ → Agregar a la pantalla de inicio → Instalar. Si abriste el enlace dentro de otra app, abre este mismo enlace en Chrome.';
      }
      toggleHint(true);
    }
    render.push(refresh);
    action.addEventListener('click',()=>{
      if(!canOffer()||panel.hidden)return;
      if(!confirmButton){guide();return;}
      text.textContent='¿Quieres agregar AP Accesorios a tu pantalla de inicio?';
      hide.textContent='Cancelar';
      confirmButton.hidden=false;
      toggleHint(true);
      hide.focus({preventScroll:true});
    });
    confirmButton?.addEventListener('click',async()=>{
      if(!canOffer()||panel.hidden||hint.hidden||confirmButton.hidden)return;
      if(!pending){guide();hide.focus({preventScroll:true});return;}
      const prompt=pending;
      pending=null;
      toggleHint(false);
      action.disabled=true;
      try{
        await prompt.prompt();
        const choice=await prompt.userChoice;
        if(choice?.outcome==='accepted'){installed=true;refreshAll();}
      }catch{
        if(canOffer())guide();
      }finally{
        action.disabled=false;
        if(canOffer()&&!panel.hidden)(hint.hidden?action:hide).focus({preventScroll:true});
      }
    });
    hide.addEventListener('click',()=>{toggleHint(false);action.focus();});
    new MutationObserver(refresh).observe(container,{attributes:true,attributeFilter:[dialog?'open':'hidden']});
    refresh();
  }

  const authObserver=new MutationObserver(refreshAll);
  if(login)authObserver.observe(login,{attributes:true,attributeFilter:['hidden']});
  if(catalogue)authObserver.observe(catalogue,{attributes:true,attributeFilter:['hidden']});
})();
