(() => {
  'use strict';
  // Only notification keys are kept. This never writes orders or preferences
  // on the server and does not mask an event that has not yet been displayed.
  const pattern=/^[a-z]+:[0-9a-f-]{36}$/i;
  const limit=500;
  window.apInboxClear=(storageName,initial=null)=>{
    let key=null,ids=new Set();
    function scope(next){
      key=next;ids=new Set();
      if(!key)return;
      try{
        const saved=JSON.parse(window[storageName].getItem(key)||'[]');
        if(Array.isArray(saved))ids=new Set(saved.filter(v=>typeof v==='string'&&pattern.test(v)).slice(-limit));
      }catch{}
    }
    scope(initial);
    return{
      scope,
      has:id=>ids.has(id),
      add(newIds){
        ids=new Set([...ids,...newIds.filter(v=>pattern.test(v))].slice(-limit));
        if(key)try{window[storageName].setItem(key,JSON.stringify([...ids]));}catch{}
      },
    };
  };
})();
