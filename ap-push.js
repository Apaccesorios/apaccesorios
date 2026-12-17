/* Optional device-level notifications. Existing commerce screens work without it. */
(() => {
  'use strict';
  const deviceMarker = 'ap-push-device-owner';
  const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const capable = () => isSecureContext && 'serviceWorker' in navigator &&
    'Notification' in window && 'PushManager' in window;
  const keyBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4-s.length%4)%4)), c=>c.charCodeAt(0));
  const api = typeof supabaseClient === 'undefined' ? null : supabaseClient;
  if (!api) return;

  async function session() { return (await api.auth.getSession()).data?.session; }
  async function activeRegistration() {
    const r = await navigator.serviceWorker.getRegistration('./');
    if (!r?.active) throw Error('Cierra y vuelve a abrir la app para actualizarla.');
    return r;
  }
  async function unsubscribe() {
    if (!capable()) return;
    const reg = await navigator.serviceWorker.getRegistration('./');
    const sub = await reg?.pushManager?.getSubscription();
    const marker = JSON.parse(localStorage.getItem(deviceMarker) || 'null');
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
    try {
      if (localStorage.getItem(deviceMarker)) await Promise.race([
        unsubscribe(), new Promise(resolve=>setTimeout(resolve,1500))
      ]);
    } catch { /* Sign-out may proceed even offline. */ }
  };

  for (const panel of document.querySelectorAll('[data-ap-push]')) {
    const status = panel.querySelector('[data-ap-push-status]');
    const on = panel.querySelector('[data-ap-push-enable]');
    const off = panel.querySelector('[data-ap-push-disable]');
    const test = panel.querySelector('[data-ap-push-test]');
    let config, reg, canTest = false;
    const say = (text) => {status.textContent=text;};
    const buttons = enabled => {on.hidden=enabled; off.hidden=!enabled;test.hidden=!enabled||!canTest;};
    async function prepare() {
      on.disabled=true; off.disabled=false; test.hidden=true;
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
        if (!auth?.user) {say('Inicia sesión para administrar los avisos.');return;}
        reg=await activeRegistration();
        const sub=await reg.pushManager.getSubscription();
        const marker=JSON.parse(localStorage.getItem(deviceMarker)||'null');
        if (sub && (!marker || marker.uid!==auth.user.id)) {
          await sub.unsubscribe();
          localStorage.removeItem(deviceMarker);
        }
        const enabled=!!sub && marker?.uid===auth.user.id && marker.endpoint===sub.endpoint;
        buttons(enabled);
        const out=await api.functions.invoke('ap-push',{body:{mode:'config'}});
        if (out.error || !out.data?.publicKey) {
          say(enabled ? 'Puedes desactivar los avisos de este dispositivo.' : 'Los avisos aún no están disponibles.');
          return;
        }
        canTest = out.data.canTest === true;
        buttons(enabled);
        if (enabled) {say('Notificaciones activadas en este dispositivo.');return;}
        config=keyBytes(out.data.publicKey);
        on.disabled=false;
        say('Activa los avisos en este dispositivo.');
      } catch {say('No pude preparar los avisos. Cierra y vuelve a abrir la app.');}
    }
    const section = panel.closest('#adminSection, #customerSection');
    let checking = false;
    async function loadAccess() {
      if (!section || section.hidden) { panel.hidden=true; panel.open=false; return; }
      if (checking) return;
      checking=true;
      try {
        const user=(await session())?.user;
        if (!user || section.hidden) return;
        const out=await api.functions.invoke('ap-push',{body:{mode:'config'}});
        const current=(await session())?.user;
        if (!section.hidden && current?.id===user.id) {
          panel.hidden=!!out.error||!out.data?.publicKey;
        }
      } catch { panel.hidden=true; }
      finally {checking=false;}
    }
    if (section) {
      new MutationObserver(()=>void loadAccess()).observe(section,{attributes:true,attributeFilter:['hidden']});
      void loadAccess();
    }
    panel.addEventListener('toggle',()=>{if(panel.open) void prepare();});
    on.addEventListener('click',async()=>{
      if (!reg || !config) return;
      on.disabled=true;
      let sub;
      try {
        sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:config});
        const auth=await session();
        if (!auth?.user) throw Error('session ended');
        const s=sub.toJSON(), fields={p256dh:s.keys.p256dh,auth_key:s.keys.auth};
        // Persist first so even pending registration is cleaned up on sign-out.
        localStorage.setItem(deviceMarker,JSON.stringify({uid:auth.user.id,endpoint:sub.endpoint}));
        const existing=await api.from('ap_push_devices').select('id').eq('endpoint',sub.endpoint).maybeSingle();
        if (existing.error) throw existing.error;
        const saved=existing.data
          ? await api.from('ap_push_devices').update(fields).eq('endpoint',sub.endpoint)
          : await api.from('ap_push_devices').insert({...fields,endpoint:sub.endpoint});
        if (saved.error) throw saved.error;
        buttons(true); say('Notificaciones activadas en este dispositivo.');
      } catch {
        if (sub) await sub.unsubscribe().catch(()=>{});
        localStorage.removeItem(deviceMarker);
        if (Notification.permission==='denied') say('No diste permiso. Puedes cambiarlo desde los ajustes.');
        else say('No se pudieron activar los avisos. Intenta de nuevo.');
        on.disabled=false;
      }
    });
    off.addEventListener('click',async()=>{
      off.disabled=true;
      try {await unsubscribe(); buttons(false); await prepare(); say('Notificaciones desactivadas en este dispositivo.');}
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
