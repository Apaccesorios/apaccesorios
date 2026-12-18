/* Only the public Turnstile site key belongs in client configuration. */
(() => {
  'use strict';
  const config = window.apCaptchaConfig || {};
  const siteKey = typeof config.siteKey === 'string' ? config.siteKey.trim() : '';
  const message = 'No se pudo completar la verificación de seguridad. Vuelve a intentarlo.';
  let loadPromise, active = false;
  function load() {
    if (window.turnstile?.render) return Promise.resolve(window.turnstile);
    if (!loadPromise) {
      loadPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        let deadline;
        const finish = (error) => {
          clearTimeout(deadline);
          script.onload = script.onerror = null;
          if (error) { script.remove(); reject(error); }
          else resolve(window.turnstile);
        };
        deadline = setTimeout(() => finish(new Error(message)), 12000);
        script.onload = () => finish(window.turnstile?.render ? null : new Error(message));
        script.onerror = () => finish(new Error(message));
        document.head.append(script);
      }).catch(error => { loadPromise = null; throw error; });
    }
    return loadPromise;
  }
  async function token(anchor) {
    if (!siteKey || !anchor?.isConnected || anchor.closest('[hidden]') || active) throw new Error(message);
    active = true;
    let widget, api, host;
    try {
      api = await load();
      if (!anchor.isConnected || anchor.closest('[hidden]')) throw new Error(message);
      host = document.createElement('div');
      host.className = 'ap-auth-challenge';
      const submit = anchor.querySelector('button[type="submit"]');
      if (submit && anchor.contains(submit)) submit.before(host);
      else anchor.append(host);
      return await new Promise((resolve, reject) => {
        let settled = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (typeof result === 'string' && result) resolve(result);
          else reject(new Error(message));
        };
        const timer = setTimeout(() => finish(null), 90000);
        try {
          widget = api.render(host, {
            sitekey: siteKey, action: 'guest_checkout', theme: 'auto', size: 'flexible', appearance: 'interaction-only',
            callback: finish, 'error-callback': () => finish(null),
            'expired-callback': () => finish(null), 'timeout-callback': () => finish(null)
          });
        } catch { finish(null); }
      });
    } finally {
      if (widget != null) { try { api?.remove(widget); } catch { /* always clear local UI */ } }
      host?.remove();
      active = false;
    }
  }
  window.apGuestCheckoutConfig = Object.freeze({
    enabled: config.guestCheckout === true && config.allowedOrigin === location.origin && Boolean(siteKey),
    allowTransfer: config.guestTransfer === true,
    async getGuestReceipt(anchor, api) {
      const challenge = await token(anchor);
      const { data, error } = await api.functions.invoke('ap-guest-challenge',{body:{token:challenge}});
      if (error || typeof data?.receipt !== 'string' || !/^[a-f0-9]{64}$/.test(data.receipt)) throw new Error(message);
      return data.receipt;
    }
  });
})();
