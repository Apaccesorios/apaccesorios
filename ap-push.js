/* Per-device web push. Account data is never transferred between subscriptions. */
(() => {
  'use strict';
  const api=typeof supabaseClient==='undefined'?null:supabaseClient;
  if(!api)return;
  const markerKey='ap-push-device-owner';
  const consent=uid=>'ap-push-remember-v2:'+uid;
  const stopKey=uid=>'ap-push-off-v1:'+uid;
  const welcomeKey=uid=>'ap-push-welcome-v1:'+uid+':app';
  // A lost permission/local cache must never make an existing account look new.
  const newCustomer=user=>{
    const created=Date.parse(user?.created_at||'');
    const age=Date.now()-created;
    return Number.isFinite(created)&&age>=0&&age<24*60*60*1000;
  };
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
  const installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  const capable=()=>isSecureContext&&'serviceWorker' in navigator&&'Notification' in window&&'PushManager' in window;
  const local=new Map();
  function read(k){try{return localStorage.getItem(k)??local.get(k)??null;}catch{return local.get(k)??null;}}
  function write(k,v){
    if(v===null)local.delete(k);else local.set(k,v);
    try{if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);}catch{}
  }
  function marker(){try{return JSON.parse(read(markerKey)||'null');}catch{return null;}}
  function remember(uid,sub){write(markerKey,JSON.stringify({uid,endpoint:sub.endpoint}));write(consent(uid),'1');}
  function clearMarker(uid){if(!uid||marker()?.uid===uid)write(markerKey,null);}
  function keyBytes(s){
    return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
  }
  const welcome=document.querySelector('#apPushWelcome');
  const welcomeOn=welcome?.querySelector('[data-ap-welcome-enable]');
  const welcomeSkip=welcome?.querySelector('[data-ap-welcome-skip]');
  const welcomeText=welcome?.querySelector('#apPushWelcomeText');
  const welcomeStatus=welcome?.querySelector('[data-ap-welcome-status]');
  let scope=new AbortController(), signingOut=false, openActions=null;
  let rememberedSession=null;
  const views=[];
  function closeWelcome(){
    openActions=null;
    if(welcome?.open)welcome.close();
  }
  welcomeSkip?.addEventListener('click',closeWelcome);
  welcome?.addEventListener('cancel',e=>{e.preventDefault();closeWelcome();});
  welcomeOn?.addEventListener('click',()=>{if(openActions)void openActions.enable();});
  async function session(){
    const {data,error}=await api.auth.getSession();
    if(error)throw error;
    rememberedSession=data?.session||null;
    return rememberedSession;
  }
  function timeout(promise,ms){
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),ms);})])
      .finally(()=>clearTimeout(timer));
  }
  async function registration(){
    const found=await navigator.serviceWorker.getRegistration('./');
    if(found?.active)return found;
    const ready=await timeout(navigator.serviceWorker.ready,3800);
    if(!ready?.active)throw Error('worker unavailable');
    return ready;
  }
  async function ownerRow(uid,endpoint,signal){
    const res=await api.from('ap_push_devices').select('id').eq('user_id',uid).eq('endpoint',endpoint).abortSignal(signal).maybeSingle();
    if(res.error)throw res.error;
    return !!res.data;
  }
  async function saveDevice(uid,sub,signal){
    signal.throwIfAborted();
    if((await session())?.user?.id!==uid||signingOut)throw Error('session changed');
    signal.throwIfAborted();
    const keys=sub.toJSON().keys||{};
    if(!keys.p256dh||!keys.auth)throw Error('missing keys');
    const fields={p256dh:keys.p256dh,auth_key:keys.auth};
    const refresh=()=>api.from('ap_push_devices').update(fields)
      .eq('user_id',uid).eq('endpoint',sub.endpoint).abortSignal(signal);
    if(await ownerRow(uid,sub.endpoint,signal)){
      const changed=await refresh();
      if(changed.error)throw changed.error;
    }else{
      // user_id is supplied by the database. Never overwrite an endpoint owned by another user.
      const inserted=await api.from('ap_push_devices').insert({...fields,endpoint:sub.endpoint}).abortSignal(signal);
      if(inserted.error){
        if(inserted.error.code!=='23505'||!await ownerRow(uid,sub.endpoint,signal))throw inserted.error;
        const changed=await refresh();
        if(changed.error)throw changed.error;
      }
    }
    signal.throwIfAborted();
  }
  async function detach(uid,endpoint,signal){
    if(!uid||!endpoint)return false;
    const r=await api.from('ap_push_devices').delete().eq('endpoint',endpoint).eq('user_id',uid).abortSignal(signal).select('id');
    if(r.error||signal.aborted)throw Error('detach failed');
    return (r.data||[]).length>0;
  }
  async function invalidate(sub){
    if(!sub)return;
    const removed=await timeout(sub.unsubscribe(),3400);
    if(removed===false){
      const r=await navigator.serviceWorker.getRegistration('./');
      if((await r?.pushManager?.getSubscription())?.endpoint===sub.endpoint)throw Error('not detached');
    }
  }
  window.apPushBeforeSignOut=async()=>{
    signingOut=true;
    scope.abort();
    closeWelcome();
    if(!capable())return true;
    let sub, found=false;
    const guard=new AbortController();
    const handle=setTimeout(()=>guard.abort(),3800);
    try{
      const owner=marker(), current=rememberedSession||await timeout(session(),1800);
      const uid=current?.user?.id;
      const reg=await timeout(navigator.serviceWorker.getRegistration('./'),1600);
      sub=await timeout(reg?.pushManager?.getSubscription(),1600);
      found=true;
      const ep=sub?.endpoint||(owner?.uid===uid?owner?.endpoint:null);
      if(!ep)return true;
      const known=uid&&owner?.uid===uid&&owner.endpoint===ep;
      const detached=await detach(uid,ep,guard.signal);
      if(known||detached){
        if(sub&&uid)remember(uid,sub);
        return true;
      }
      // An unknown endpoint must never remain linked when changing accounts.
      await invalidate(sub);
      clearMarker();
      return true;
    }catch{
      if(!found)return false;
      if(!sub)return true;
      try{await invalidate(sub);clearMarker();return true;}catch{return false;}
    }finally{clearTimeout(handle);}
  };
  window.apPushAfterSignOut=()=>{
    signingOut=false;
    scope=new AbortController();
    for(const v of views)v.check(true);
  };

  for(const panel of document.querySelectorAll('[data-ap-push]')){
    const status=panel.querySelector('[data-ap-push-status]');
    const on=panel.querySelector('[data-ap-push-enable]');
    const off=panel.querySelector('[data-ap-push-disable]');
    const test=panel.querySelector('[data-ap-push-test]');
    const section=panel.closest('#adminSection, #customerSection')||
      (panel.dataset.apPushAccount==='customer'?document.getElementById('customerSection'):null);
    if(!section||!status||!on||!off||!test)continue;
    const admin=section.id==='adminSection', summary=panel.querySelector('summary');
    let uid=null, reg=null, key=null, currentSub=null, trusted=false, canTest=false, active=false;
    let epoch=0, checking=null, changing=false, retry=null, attempts=0, last=0;
    const visible=()=>!section.hidden&&!signingOut;
    const say=s=>{status.textContent=s;};
    function buttons(state,{blocked=false}={}){
      active=state==='active';
      on.hidden=active||blocked;
      off.hidden=!active;
      test.hidden=!active||!canTest;
      on.disabled=!key||changing;
      off.disabled=changing;
      on.textContent=capable()&&Notification.permission==='granted'?'Vincular notificaciones':'Activar notificaciones';
      if(admin&&summary)summary.textContent=active
        ? 'Notificaciones · activas en este dispositivo' : 'Notificaciones';
    }
    function showWelcome(user){
      // The administrator always has manual controls in Inicio. Do not interrupt
      // a returning customer even if iOS clears permission or local storage.
      if(admin||!newCustomer(user)||!welcome?.showModal||welcome.open||!uid||!visible()||
          currentSub||marker()?.uid===uid||read(consent(uid))==='1'||read(stopKey(uid))==='1'||
          Notification.permission!=='default'||read(welcomeKey(uid))==='1'||on.disabled)return;
      write(welcomeKey(uid),'1'); // Seeing it once is enough, even when an app tab closes.
      openActions={section,enable};
      welcomeText.textContent=admin
        ? 'Recibe avisos de pedidos, pagos y solicitudes de crédito.'
        : 'Recibe recordatorios de cuotas y novedades de tus comprobantes.';
      welcomeStatus.textContent='';
      welcomeOn.hidden=false;welcomeOn.disabled=false;
      welcomeSkip.textContent='Ahora no';
      welcome.showModal();
    }
    function nextTry(){
      if(retry||attempts>=3||!visible())return;
      retry=setTimeout(()=>{retry=null;check(true);},[1200,3800,11000][attempts++]);
    }
    const valid=(token,signal)=>token===epoch&&!signal.aborted&&visible();
    async function prepare(token,signal){
      if(!visible())return;
      panel.hidden=false;
      if(ios&&!installed()){
        buttons('inactive',{blocked:true});
        say('En Safari, toca Compartir → Añadir a pantalla de inicio. Abre AP ACCESORIOS desde su ícono y activa los avisos allí.');
        return;
      }
      if(!capable()){
        buttons('inactive',{blocked:true});
        say('Este navegador no admite notificaciones de la app.');
        return;
      }
      if(Notification.permission==='denied'){
        buttons('inactive',{blocked:true});closeWelcome();
        say('Los avisos están bloqueados. Revisa Ajustes → Notificaciones del dispositivo o el permiso de este sitio en tu navegador.');
        return;
      }
      try{
        const auth=await session();
        if(!auth?.user?.id||!valid(token,signal))return;
        if(uid!==auth.user.id){
          uid=auth.user.id;reg=null;key=null;currentSub=null;trusted=false;canTest=false;buttons('inactive');
        }
        if(openActions?.section===section&&(admin||!newCustomer(auth.user)||
            Notification.permission!=='default'||read(consent(uid))==='1'||marker()?.uid===uid))closeWelcome();
        if(!active)say('Comprobando los avisos de este dispositivo…');
        const [ready,config]=await Promise.all([
          registration(),
          timeout(api.functions.invoke('ap-push',{body:{mode:'config'}}),7500)
        ]);
        if(!valid(token,signal))return;
        if(!config.error&&config.data?.available===false){
          key=null;canTest=false;buttons('inactive',{blocked:true});
          if(openActions?.section===section)closeWelcome();
          say('Los avisos no están habilitados para esta cuenta.');
          attempts=0;last=Date.now();
          return;
        }
        if(config.error||!config.data?.publicKey)throw Error('push config unavailable');
        reg=ready;key=keyBytes(config.data.publicKey);canTest=config.data.canTest===true;
        let sub=await reg.pushManager.getSubscription();
        if(!valid(token,signal))return;
        const saved=marker();
        if(sub&&saved?.uid&&saved.uid!==uid){
          // The local endpoint is definitively tied to another account.
          await invalidate(sub);
          if(!valid(token,signal))return;
          clearMarker(saved.uid);sub=null;
        }
        currentSub=sub;
        trusted=!!(sub&&saved?.uid===uid&&(
          saved.endpoint===sub.endpoint||
          (Notification.permission==='granted'&&read(consent(uid))==='1'&&read(stopKey(uid))!=='1')
        ));
        if(sub&&!trusted){
          // A lost local marker is not grounds to unsubscribe a valid endpoint.
          trusted=await ownerRow(uid,sub.endpoint,signal);
          if(!valid(token,signal))return;
          if(trusted)remember(uid,sub);
        }
        if(read(stopKey(uid))==='1'){
          buttons('inactive');say('Notificaciones desactivadas en este dispositivo.');
          return;
        }
        const oldKey=sub?.options?.applicationServerKey;
        if(sub&&trusted&&Notification.permission==='granted'&&oldKey){
          const bytes=new Uint8Array(oldKey);
          if(bytes.length!==key.length||bytes.some((byte,index)=>byte!==key[index])){
            const oldEndpoint=sub.endpoint;
            await invalidate(sub);
            if(!valid(token,signal))return;
            await detach(uid,oldEndpoint,signal).catch(()=>{});
            sub=null;currentSub=null;trusted=false;
          }
        }
        if(!sub&&Notification.permission==='granted'&&
          (read(consent(uid))==='1'||(admin&&read('ap-push-admin-remember:'+uid)==='1'))){
          try{
            sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
          }catch{
            // Some browsers need a fresh gesture even with permission already granted.
            sub=null;
          }
          if(!valid(token,signal)){if(sub)await invalidate(sub).catch(()=>{});return;}
          if(sub){trusted=true;currentSub=sub;remember(uid,sub);}
        }
        if(sub&&trusted){
          await saveDevice(uid,sub,signal);
          if(!valid(token,signal))return;
          remember(uid,sub);buttons('active');closeWelcome();
          say('Este dispositivo está registrado para recibir avisos.');
        }else{
          buttons('inactive');
          if(Notification.permission==='granted')say('El permiso ya está activo. Si hace falta, toca Vincular para registrar este dispositivo.');
          else say('Activa los avisos si quieres recibirlos en este dispositivo.');
          showWelcome(auth.user);
        }
        attempts=0;
        last=Date.now();
      }catch{
        if(!valid(token,signal))return;
        if(active)say('Los avisos siguen vinculados. Reintentando la comprobación de conexión…');
        else {
          on.disabled=true;
          say('No se pudo comprobar la conexión de avisos. Reintentaremos sin pedirte permiso otra vez.');
        }
        nextTry();
      }
    }
    function check(force=false){
      if(!visible()||changing)return Promise.resolve();
      if(checking)return checking;
      if(!force&&Date.now()-last<30000)return Promise.resolve();
      const token=epoch,signal=scope.signal;
      const job=prepare(token,signal).finally(()=>{if(checking===job)checking=null;});
      checking=job;
      return job;
    }
    views.push({check});
    function hidePanel(){
      epoch++;checking=null;last=0;attempts=0;
      clearTimeout(retry);retry=null;
      if(openActions?.section===section)closeWelcome();
      panel.hidden=true;panel.open=false;
      uid=null;reg=null;key=null;active=false;canTest=false;trusted=false;currentSub=null;
    }
    if(section.hidden)hidePanel();else void check(true);
    new MutationObserver(()=>{if(section.hidden)hidePanel();else void check(true);})
      .observe(section,{attributes:true,attributeFilter:['hidden']});
    panel.addEventListener('toggle',()=>{if(panel.open)void check();});
    window.addEventListener('online',()=>{if(visible()){attempts=0;void check(true);}});
    window.addEventListener('pageshow',()=>{if(visible())void check();});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&visible())void check();});
    navigator.serviceWorker?.addEventListener('controllerchange',()=>{if(visible())void check(true);});
    navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='ap-push-subscription-change'&&visible())void check(true);});
    async function enable(){
      if(!visible()||!reg||!key||!uid||changing||on.disabled)return;
      const user=uid,signal=scope.signal,token=epoch;
      changing=true;on.disabled=true;
      if(openActions&&welcomeOn)welcomeOn.disabled=true;
      try{
        if(currentSub&&!trusted){await invalidate(currentSub);currentSub=null;clearMarker();}
        const sub=currentSub||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        if(!valid(token,signal)){
          if(!currentSub)await invalidate(sub).catch(()=>{});
          return;
        }
        trusted=true;currentSub=sub;
        remember(user,sub);write(stopKey(user),null);
        await saveDevice(user,sub,signal);
        if(!valid(token,signal))return;
        buttons('active');say('Este dispositivo está registrado para recibir avisos.');closeWelcome();
        attempts=0;last=Date.now();
      }catch{
        if(!valid(token,signal))return;
        if(Notification.permission==='denied'){
          buttons('inactive',{blocked:true});
          say('Los avisos están bloqueados. Revisa Ajustes → Notificaciones del dispositivo o el permiso de este sitio en tu navegador.');closeWelcome();
        }else{
          say(Notification.permission==='granted'
            ? 'El permiso sigue activo. Reintentaremos guardar el registro.'
            : 'El dispositivo no concedió permiso. Puedes seguir usando la app.');
          if(Notification.permission==='granted'){
            // The operating system already accepted the request; do not leave
            // the welcome sheet blocking the app while registration retries.
            if(openActions?.section===section)closeWelcome();
            nextTry();
          }
        }
      }finally{
        changing=false;
        if(valid(token,signal)){
          on.disabled=!key||Notification.permission==='denied';
          off.disabled=false;
          if(openActions&&welcomeOn){welcomeStatus.textContent=status.textContent;welcomeOn.disabled=on.disabled;}
        }
      }
    }
    on.addEventListener('click',()=>void enable());
    off.addEventListener('click',async()=>{
      if(!visible()||!uid||changing)return;
      const user=uid, signal=scope.signal, token=epoch;
      const sub=currentSub, ep=sub?.endpoint||marker()?.endpoint;
      changing=true;off.disabled=true;
      write(stopKey(user),'1');
      try {
        await invalidate(sub);
        if(!valid(token,signal))return;
        currentSub=null;trusted=false;clearMarker(user);
        if(ep)await detach(user,ep,signal).catch(()=>{});
        if(valid(token,signal)){buttons('inactive');say('Notificaciones desactivadas en este dispositivo.');}
      }catch{if(valid(token,signal))say('No se confirmó la desactivación. Intenta nuevamente.');}
      finally{
        changing=false;
        if(valid(token,signal)){off.disabled=false;on.disabled=!key;}
      }
    });
    test.addEventListener('click',async()=>{
      test.disabled=true;
      try{
        const sub=await reg?.pushManager?.getSubscription();
        if(!sub)throw Error('not subscribed');
        const r=await api.functions.invoke('ap-push',{body:{mode:'test',endpoint:sub.endpoint}});
        if(r.error||!r.data?.queued)throw Error('test unavailable');
        say('Prueba en camino. Sal a la pantalla de inicio y espera el aviso.');
      }catch{say('Prueba no disponible para esta cuenta o enviada hace menos de un minuto.');}
      finally{test.disabled=false;}
    });
  }
})();
