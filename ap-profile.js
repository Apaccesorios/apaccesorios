(() => {
  'use strict';
  if (typeof supabaseClient === 'undefined') return;
  const api = supabaseClient;
  const get = id => document.getElementById(id);
  const section = get('customerSection'), launch = get('apProfileOpen'), dialog = get('apProfileDialog');
  const contact = get('apProfileContact'), email = get('apProfileEmail');
  const contactForm=get('apProfileContactForm'), emailForm=get('apProfileEmailForm');
  const close = get('apProfileClose'), contactSave = get('apProfileSave'), emailSave = get('apProfileEmailSend');
  const retry=get('apProfileRetry');
  const contactStatus = get('apProfileContactStatus'), emailStatus = get('apProfileEmailStatus');
  const fields = {phone: get('apProfilePhone'), address: get('apProfileAddress'), city: get('apProfileCity'), barrio: get('apProfileBarrio')};
  const currentEmail = get('apProfileCurrentEmail'), newEmail = get('apProfileNewEmail');
  if (!section || !launch || !dialog) return;
  let generation=0, uid=null, busy=false;
  const valid = g => g===generation && dialog.open && !section.hidden;
  const say = (node,text) => { node.textContent=text; };
  function reset() {
    ++generation; uid=null; busy=false;
    contactForm.reset(); emailForm.reset(); say(currentEmail,''); say(contactStatus,''); say(emailStatus,'');
    contact.disabled=true; email.disabled=true; close.disabled=false; if(retry)retry.hidden=true;
  }
  function locked(value) {
    busy=value; close.disabled=value; contactSave.disabled=value; emailSave.disabled=value || !currentEmail.textContent;
  }
  async function sameUser(g) {
    const {data,error}=await api.auth.getUser();
    return !error && valid(g) && uid && data?.user?.id===uid ? data.user : null;
  }
  function describeEmail(user) {
    say(currentEmail,user?.email || '');
    say(emailStatus,user?.new_email
      ? 'Hay un cambio pendiente. Revisa los enlaces de confirmación de tus correos.'
      : user?.email ? '' : 'Esta cuenta no tiene un correo de ingreso disponible para cambiar.');
  }
  async function loadProfile() {
    if (section.hidden || !dialog.open || busy) return;
    reset(); const g=generation;
    say(contactStatus,'Cargando tus datos…');
    try {
      const auth=await api.auth.getUser();
      const user=auth.data?.user;
      if (!valid(g)) return;
      if (auth.error || !user) throw Error('auth');
      uid=user.id;
      describeEmail(user);
      email.disabled=!user.email; emailSave.disabled=!user.email;
      const reply=await api.from('customers').select('phone,address,city,barrio').eq('user_id',uid).maybeSingle();
      if (!valid(g)) return;
      if (reply.error || !reply.data) throw Error('contact');
      for (const [key,input] of Object.entries(fields)) input.value=reply.data[key] || '';
      contact.disabled=false; contactSave.disabled=false; say(contactStatus,'');
    } catch {
      if (valid(g)) {
        say(contactStatus,'No se pudieron cargar tus datos. Revisa la conexión y vuelve a intentar.');
        if(retry)retry.hidden=false;
      }
    }
  }
  launch.addEventListener('click',()=>{
    if(dialog.open||section.hidden)return;
    dialog.showModal();
    void loadProfile();
  });
  retry?.addEventListener('click',()=>void loadProfile());
  close.addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('close', () => { if (!dialog.open) reset(); });
  new MutationObserver(() => {
    if (!section.hidden) return;
    if (dialog.open) dialog.close();
    reset();
  }).observe(section,{attributes:true,attributeFilter:['hidden']});

  contactForm.addEventListener('submit',async event=>{
    event.preventDefault(); if (busy || contact.disabled) return;
    const g=generation;
    const payload=Object.fromEntries(Object.entries(fields).map(([key,node])=>['p_'+key,node.value.trim()]));
    const digits=payload.p_phone.replace(/[^0-9]/g,'');
    if (!/^\+?[0-9 ()-]{7,26}$/.test(payload.p_phone) || digits.length<7 || digits.length>15) {
      say(contactStatus,'Escribe un teléfono válido de 7 a 15 dígitos.'); fields.phone.focus(); return;
    }
    if (!payload.p_address || !payload.p_barrio || !payload.p_city) { say(contactStatus,'Completa la dirección, el barrio y la ciudad.'); return; }
    locked(true); say(contactStatus,'Guardando…');
    try {
      if (!await sameUser(g)) throw Error('auth');
      const reply=await api.rpc('ap_profile_update_contact',payload);
      if (reply.error) throw reply.error;
      if (valid(g)) say(contactStatus,'Datos guardados para tus próximos pedidos. Los pedidos anteriores no cambiaron.');
    } catch {
      if (valid(g)) say(contactStatus,'No pudimos guardar los cambios. Revisa los datos e inténtalo otra vez.');
    } finally { if (valid(g)) locked(false); }
  });

  emailForm.addEventListener('submit',async event=>{
    event.preventDefault(); if (busy || email.disabled) return;
    const g=generation, target=newEmail.value.trim().toLowerCase();
    locked(true); say(emailStatus,'Preparando el enlace de confirmación…');
    try {
      // Verify the hosted Auth configuration before asking it to start this
      // action. Fail closed if confirmations are disabled or cannot be checked.
      const cfg=await fetch(new URL('/auth/v1/settings',SUPABASE_URL),{headers:{apikey:SUPABASE_KEY},cache:'no-store'});
      if (!cfg.ok || (await cfg.json()).mailer_autoconfirm!==false) {
        if (valid(g)) say(emailStatus,'No pudimos verificar que la confirmación por correo esté habilitada. No se solicitó el cambio.');
        return;
      }
      const user=await sameUser(g);
      if (!user?.email) throw Error('auth');
      if (target===user.email.toLowerCase()) { say(emailStatus,'Ese ya es tu correo de ingreso.'); return; }
      const result=await api.auth.updateUser({email:target},{emailRedirectTo:location.origin+location.pathname});
      if (result.error) throw result.error;
      if (valid(g)) {
        // No direct write to customers.email. Auth owns the change and login.
        newEmail.value='';
        say(emailStatus,'Solicitud enviada. Abre el enlace del correo nuevo y, si recibes otro en el correo actual, también confírmalo. Hasta completar el cambio, sigue entrando con el correo actual.');
      }
    } catch (e) {
      if (!valid(g)) return;
      if (e?.status===429) say(emailStatus,'Espera un momento antes de volver a solicitar otro enlace.');
      else say(emailStatus,'No pudimos iniciar la confirmación. Revisa el correo, comprueba que no esté asociado a otra cuenta e inténtalo de nuevo.');
    } finally { if (valid(g)) locked(false); }
  });
})();
