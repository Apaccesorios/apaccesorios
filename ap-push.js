/* Optional device-level notifications. Existing commerce screens work without it. */
(() => {
  'use strict';
  const deviceMarker = 'ap-push-device-owner';
  const legacyAdminConsent = uid => 'ap-push-admin-remember:'+uid;
  const deviceConsent = uid => 'ap-push-remember-v2:'+uid;
  let scope = new AbortController();
  let signingOut = false;
  function readMarker() {
    try { return JSON.parse(localStorage.getItem(deviceMarker)||'null'); } catch { return null; }
  }
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const capable = () => isSecureContext && 'serviceWorker' in navigator &&
    'Notification' in window && 'PushManager' in window;
  const keyBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4-s.length%4)%4)), c=>c.charCodeAt(0));
  const api = typeof supabaseClient === 'undefined' ? null : supabaseClient;
  if (!api) return;
  const welcome=document.querySelector('#apPushWelcome');
  const welcomeOn=welcome?.querySelector('[data-ap-welcome-enable]');
  const welcomeSkip=welcome?.querySelector('[data-ap-welcome-skip]');
  const welcomeText=welcome?.querySelector('#apPushWelcomeText');
  const welcomeStatus=welcome?.querySelector('[data-ap-welcome-status]');
  let openActions=null;
  const seenOnce=new Set();
  const seen=(key)=>{try{return seenOnce.has(key)||localStorage.getItem(key)==='1';}catch{return seenOnce.has(key);}};
  function record(key) {seenOnce.add(key);try{localStorage.setItem(key,'1');}catch{}}
  function closeWelcome(remember) {
    if (remember && openActions) record(openActions.key);
    openActions=null;
    if (welcome?.open) welcome.close();
  }
  welcomeSkip?.addEventListener('click',()=>closeWelcome(true));
  welcome?.addEventListener('cancel',event=>{event.preventDefault();closeWelcome(true);});
  welcomeOn?.addEventListener('click',()=>{if (openActions?.enable) void openActions.enable();});

  async function session() { return (await api.auth.getSession()).data?.session; }
  function forget(uid) {
    for (const key of [deviceConsent(uid), legacyAdminConsent(uid)]) {
      seenOnce.delete(key);
      try { localStorage.removeItem(key); } catch {}
    }
  }
  async function saveDevice(sub, uid, signal, updateExisting=false) {
    signal.throwIfAborted();
    if ((await session())?.user?.id !== uid) throw Error('session changed');
    signal.throwIfAborted();
    const s=sub.toJSON(), fields={p256dh:s.keys.p256dh,auth_key:s.keys.auth};
    const existing=await api.from('ap_push_devices').select('id').eq('endpoint',sub.endpoint).eq('user_id',uid).abortSignal(signal).maybeSingle();
    if (existing.error) throw existing.error;
    if (existing.data && !updateExisting) return;
    signal.throwIfAborted();
    const saved=existing.data
      ? await api.from('ap_push_devices').update(fields).eq('endpoint',sub.endpoint).eq('user_id',uid).abortSignal(signal)
      : await api.from('ap_push_devices').insert({...fields,endpoint:sub.endpoint}).abortSignal(signal);
    if (saved.error) throw saved.error;
    signal.throwIfAborted();
  }

  async function activeRegistration() {
    const r = await navigator.serviceWorker.getRegistration('./');
    if (!r?.active) throw Error('Cierra y vuelve a abrir la app para actualizarla.');
    return r;
  }
  async function unsubscribe() {
    if (!capable()) return;
    const reg = await navigator.serviceWorker.getRegistration('./');
    const sub = await reg?.pushManager?.getSubscription();
    const marker = readMarker();
    const endpoint = sub?.endpoint || marker?.endpoint;
    // Turn off at the provider immediately; Supabase cleanup is secondary.
    if (sub) await sub.unsubscribe();
    if (endpoint) {
      const {error} = await api.from('ap_push_devices').delete().eq('endpoint',endpoint);
      if (error) throw error;
    }
    localStorage.removeItem(deviceMarker);
  }
  window.apPushBeforeSignOut = async () => {
    signingOut=true;
    scope.abort();
    closeWelcome(false);
    let sub;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),1400);
    try {
      const marker=readMarker();
      const uid=(await session())?.user?.id;
      if (!capable()) return;
      const reg=await navigator.serviceWorker.getRegistration('./');
      sub=await reg?.pushManager?.getSubscription();
      if (!marker || !uid || marker.uid!==uid || sub?.endpoint!==marker.endpoint) {
        if (sub) await sub.unsubscribe();
        localStorage.removeItem(deviceMarker);
        return;
      }
      // Keep the browser permission and subscription for this account, but
      // detach its server registration and queued jobs before logging out.
      record(deviceConsent(uid));
      const removed=await api.from('ap_push_devices').delete().eq('endpoint',sub.endpoint)
        .eq('user_id',uid).abortSignal(controller.signal);
      if (removed.error || controller.signal.aborted) throw Error('detach failed');
      // The marker remains tied to this account. Another account cannot adopt it.
    } catch {
      // If detachment cannot be verified, invalidate the endpoint itself.
      if (sub) {
        try { await sub.unsubscribe(); } catch {}
      }
      try { localStorage.removeItem(deviceMarker); } catch {}
    } finally {
      clearTimeout(timeout);
      scope=new AbortController();
      signingOut=false;
    }
  };

  for (const panel of document.querySelectorAll('[data-ap-push]')) {
    const status = panel.querySelector('[data-ap-push-status]');
    const on = panel.querySelector('[data-ap-push-enable]');
    const off = panel.querySelector('[data-ap-push-disable]');
    const test = panel.querySelector('[data-ap-push-test]');
    const section = panel.closest('#adminSection, #customerSection');
    const admin = section?.id==='adminSection';
    const summary = panel.querySelector('summary');
    let config, reg, preparedUid, canTest = false, adminExpanded = false;
    const say = (text) => {status.textContent=text;};
    const buttons = enabled => {
      on.hidden=enabled; off.hidden=!enabled;test.hidden=!enabled||!canTest;
      if(admin && summary) summary.textContent=enabled
        ? 'Notificaciones · activas en este dispositivo' : 'Notificaciones · revisa este dispositivo';
    };
    let preparing = null;
    function prepare(prefetched) {
      if (!preparing) {
        preparing=prepareDevice(prefetched).finally(()=>{preparing=null;});
      }
      return preparing;
    }
    async function prepareDevice(prefetched) {
      if (signingOut) return;
      const signal=scope.signal;
      preparedUid=null;
      on.disabled=true; off.disabled=false; test.hidden=true; buttons(false);
      if (isIOS() && !installed()) {
        say('En iPhone: abre Compartir → Agregar a inicio. Luego abre AP ACCESORIOS desde su icono.');
        return;
      }
      if (!capable()) {say('Este navegador no admite notificaciones de la app.');return;}
      if (Notification.permission==='denied') {
        say('Las notificaciones están bloqueadas. Puedes permitirlas desde los ajustes del dispositivo.');
        return;
      }
      try {
        const auth = await session();
        if (signal.aborted) return;
        if (!auth?.user) {say('Inicia sesión para administrar los avisos.');return;}
        reg=await activeRegistration();
        let sub=await reg.pushManager.getSubscription();
        const marker=readMarker();
        if (signal.aborted || section?.hidden) return;
        if (sub && (!marker || marker.uid!==auth.user.id || marker.endpoint!==sub.endpoint)) {
          // An unrecognized endpoint might still belong to another account.
          if (!await sub.unsubscribe()) throw Error('could not invalidate old subscription');
          sub=null;
          localStorage.removeItem(deviceMarker);
        }
        const out=prefetched || await api.functions.invoke('ap-push',{body:{mode:'config'}});
        if (out.error || !out.data?.publicKey) {
          say('No pude comprobar el registro de avisos. Cierra y vuelve a abrir la app.');
          return;
        }
        canTest = out.data.canTest === true;
        config=keyBytes(out.data.publicKey);
        preparedUid=auth.user.id;
        if (signal.aborted || section?.hidden) return;
        if (!sub && Notification.permission==='granted' &&
            (seen(deviceConsent(auth.user.id)) || (admin && seen(legacyAdminConsent(auth.user.id))))) {
          // Best-effort if the browser removed the subscription separately.
          try {
            sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:config});
            if ((await session())?.user?.id!==auth.user.id || section.hidden || signal.aborted) {
              await sub.unsubscribe(); return;
            }
            localStorage.setItem(deviceMarker,JSON.stringify({uid:auth.user.id,endpoint:sub.endpoint}));
          } catch { sub=null; }
        }
        if (sub) {
          if ((await session())?.user?.id!==auth.user.id || section?.hidden || signal.aborted) return;
          await saveDevice(sub,auth.user.id,signal);
          record(deviceConsent(auth.user.id));
          buttons(true);
          say('Este dispositivo está registrado para recibir avisos.');
          return;
        }
        on.disabled=false;
        say(Notification.permission==='granted'
          ? 'El permiso del celular sigue activo. Toca Activar para volver a vincular este dispositivo.'
          : 'Activa los avisos en este dispositivo.');
      } catch {
        if (signal.aborted) return;
        on.disabled=!reg||!config;
        say('No pude verificar que este dispositivo reciba avisos. Intenta activarlos de nuevo.');
      }
    }
    let checking = false;
    async function loadAccess() {
      if (!section || section.hidden) { panel.hidden=true; panel.open=false; adminExpanded=false; if(openActions?.section===section) closeWelcome(false); return; }
      if (checking || signingOut) return;
      checking=true;
      try {
        const user=(await session())?.user;
        if (!user || section.hidden) return;
        const out=await api.functions.invoke('ap-push',{body:{mode:'config'}});
        const current=(await session())?.user;
        if (!section.hidden && current?.id===user.id) {
          panel.hidden=!admin && (!!out.error||!out.data?.publicKey);
          if (!panel.hidden) await prepare(out);
          if (admin) {
            if (section.hidden || (await session())?.user?.id!==user.id) return;
            if (off.hidden && !adminExpanded) {
              adminExpanded=true;
              panel.open=true;
            }
          }
          if (!panel.hidden && welcome?.showModal && !welcome.open) {
            const k='ap-push-welcome-v1:'+user.id+':'+(isIOS() && !installed()?'safari':'app');
            if (!seen(k)) {
              const now=(await session())?.user;
              if (section.hidden || now?.id!==user.id || welcome.open) return;
              if (!off.hidden) {record(k);return;}
              openActions={key:k,section,enable:enableDevice};
              welcomeText.textContent=section.id==='adminSection'
                ? 'Recibe avisos de pedidos, pagos por revisar y solicitudes de crédito.'
                : 'Recibe recordatorios de cuotas y novedades sobre tus comprobantes de pago.';
              welcomeStatus.textContent=on.disabled ? status.textContent : '';
              welcomeOn.hidden=on.disabled;
              welcomeOn.disabled=on.disabled;
              welcomeSkip.textContent=on.disabled?'Continuar':'Ahora no';
              welcome.showModal();
            }
          }
        }
      } catch { panel.hidden=true; }
      finally {checking=false;}
    }
    if (section) {
      new MutationObserver(()=>void loadAccess()).observe(section,{attributes:true,attributeFilter:['hidden']});
      void loadAccess();
    }
    panel.addEventListener('toggle',()=>{if(panel.open) void prepare();});
    async function enableDevice(){
      if (!reg || !config || signingOut) return;
      const signal=scope.signal, uid=preparedUid;
      if (!uid || section?.hidden) return;
      on.disabled=true;
      if (openActions && welcomeOn) welcomeOn.disabled=true;
      let sub;
      try {
        sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:config});
        const auth=await session();
        if (auth?.user?.id!==uid || section?.hidden || signal.aborted) throw Error('session ended');
        // Persist first so even pending registration is cleaned up on sign-out.
        localStorage.setItem(deviceMarker,JSON.stringify({uid:auth.user.id,endpoint:sub.endpoint}));
        await saveDevice(sub,uid,signal,true);
        record(deviceConsent(uid));
        buttons(true); say('Este dispositivo está registrado para recibir avisos.');
        if (openActions) closeWelcome(true);
      } catch {
        if (sub) await sub.unsubscribe().catch(()=>{});
        localStorage.removeItem(deviceMarker);
        if (Notification.permission==='denied') say('No diste permiso. Puedes cambiarlo desde los ajustes.');
        else say('No se pudieron activar los avisos. Intenta de nuevo.');
        on.disabled=Notification.permission==='denied';
        if (openActions && welcomeOn) {
          welcomeStatus.textContent=status.textContent;
          welcomeOn.disabled=on.disabled;
          welcomeOn.hidden=on.disabled;
        }
      }
    }
    on.addEventListener('click',()=>void enableDevice());
    off.addEventListener('click',async()=>{
      off.disabled=true;
      try {
        const user=(await session())?.user;
        if (user) forget(user.id);
        await unsubscribe(); buttons(false); await prepare(); say('Notificaciones desactivadas en este dispositivo.');
      }
      catch {say('No se pudo completar la desactivación. Intenta de nuevo.');}
      finally {off.disabled=false;}
    });
    test.addEventListener('click',async()=>{
      test.disabled=true;
      try {
        const sub=await reg?.pushManager.getSubscription();
        if (!sub) throw Error('not subscribed');
        const out=await api.functions.invoke('ap-push',{body:{mode:'test',endpoint:sub.endpoint}});
        if (out.error || !out.data?.queued) throw Error('test unavailable');
        say('Prueba en camino. Sal a la pantalla de inicio y espera el aviso.');
      } catch {say('Prueba no disponible para esta cuenta o enviada hace menos de un minuto.');}
      finally {test.disabled=false;}
    });
  }
})();
