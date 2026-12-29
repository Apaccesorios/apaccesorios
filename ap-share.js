(() => {
  'use strict';
  const url='https://apaccesorios.github.io/apaccesorios/';
  const dialog=document.getElementById('apShareDialog');
  if(!dialog)return;
  const input=dialog.querySelector('#apShareUrl');
  const status=dialog.querySelector('[data-ap-share-status]');
  const copy=dialog.querySelector('[data-ap-share-copy]');
  const result={title:'AP Accesorios',url};
  let opener=null,copyEpoch=0;
  dialog.querySelector('[data-ap-share-whatsapp]').href='https://wa.me/?text='+encodeURIComponent('AP Accesorios '+url);
  dialog.querySelector('[data-ap-share-facebook]').href='https://www.facebook.com/sharer/sharer.php?u='+encodeURIComponent(url);
  async function share(event){
    const button=event.currentTarget;
    try{
      if(typeof navigator.share==='function'&&(!navigator.canShare||navigator.canShare(result))){
        await navigator.share(result);
        return;
      }
    }catch(error){if(error?.name==='AbortError')return;}
    if(dialog.open)return;
    opener=button;
    ++copyEpoch;window.apCopyFeedback?.clear(copy);status.textContent='';
    dialog.showModal();
    copy.focus();
  }
  document.querySelectorAll('[data-ap-share]').forEach(button=>button.addEventListener('click',share));
  dialog.querySelector('[data-ap-share-close]').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{if(dialog.open)return;++copyEpoch;window.apCopyFeedback?.clear(copy);if(opener?.isConnected&&!opener.closest('[hidden]'))opener.focus();opener=null;});
  copy.addEventListener('click',async()=>{
    const attempt=++copyEpoch;window.apCopyFeedback?.clear(copy);
    const current=()=>dialog.open&&attempt===copyEpoch;
    const success=()=>{if(current()){status.textContent='Enlace copiado.';window.apCopyFeedback?.show(copy);}};
    try{
      if(!navigator.clipboard?.writeText)throw Error('No clipboard');
      await navigator.clipboard.writeText(url);
      success();
    }catch{
      if(!current())return;
      input.focus();input.select();input.setSelectionRange(0,input.value.length);
      let copied=false;
      try{copied=document.execCommand('copy');}catch{}
      if(copied)success();else status.textContent='El enlace está seleccionado. Toca «Copiar» en tu dispositivo.';
    }
  });
})();
