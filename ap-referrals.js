(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const shareNew = get('apReferralsShareNew');
  const dialog = get('apReferralsDialog');
  const rows = get('apReferralsRows');
  const status = get('apReferralsStatus');
  const count = get('apReferralsCount');
  const meter = get('apReferralsMeter');
  const balanceDetail=document.createElement('p');
  const balanceAction=document.createElement('button');
  const balanceActions=document.createElement('div');
  balanceDetail.className='muted ap-referrals-balance-detail';
  balanceAction.type='button';
  balanceAction.className='secondary-btn';
  balanceActions.className='ap-referrals-balance-actions';
  balanceDetail.hidden=balanceActions.hidden=true;
  balanceActions.append(balanceAction);
  meter.after(balanceDetail,balanceActions);
  meter.setAttribute('aria-label','Bonos acumulados, incluidos los reservados, de un máximo de 10');

  const form = get('apReferralsCreate');
  const label = get('apReferralsLabel');
  const next = get('apReferralsNext');
  const prev = get('apReferralsPrev');
  const invitationOptIn = get('apReferralSignupConsent');
  const urlMatch = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
  const invite = new URL(location.href).searchParams.get('referido');
  if (urlMatch.test(invite ?? '')) get('apReferralSignupNotice').hidden = false;
  window.apReferralSignupToken = () =>
    urlMatch.test(invite ?? '') && invitationOptIn.checked ? invite : undefined;

  const labels = {
    guest_in_progress: 'Compra de invitado en proceso',
    guest_cash_pending: 'Compra de invitado entregada · Falta verificar el cobro',
    guest_payment_pending: 'Compra de invitado entregada · Falta verificar la transferencia',
    guest_below_minimum: 'Compra de invitado menor a $100.000 en productos',
    guest_credited: 'Compra de invitado · Generó un bono del 10%',
    guest_cap_reached: 'Compra de invitado · Límite de 10 bonos alcanzado',
    guest_identity_review: 'Compra de invitado pagada · Identidad pendiente de verificar; bono no aplicado',
    guest_cancelled: 'Compra de invitado cancelada',
    guest_declined: 'Compra de invitado no válida para bono',
    not_registered: 'Aún no se registra',
    account_unavailable: 'Cuenta no disponible',
    unconfirmed: 'Registrado · Falta confirmar el correo',
    no_order: 'Cuenta confirmada · Sin primera compra',
    awaiting_reward: 'Cuenta confirmada · Aún no generó bono',
    not_qualified: 'Primera compra verificada · No generó bono',
    purchase_verified: 'Primera compra verificada · Bono en revisión',
    order_in_progress: 'Primera compra en proceso',
    payment_pending: 'Compra entregada · Pago pendiente de verificar',
    cash_not_verified: 'Compra entregada · Cobro pendiente de confirmar',
    reward_review: 'Compra entregada y pagada · En revisión',
    credited: 'Generó un bono del 10%',
    cap_reached: 'No generó bono · Límite alcanzado',
    below_minimum: 'No generó bono · Primera compra menor a $100.000'
  };
  const history=document.createElement('details');
  history.className='ap-referrals-history';
  const historyStatus=node('p',''), historyRows=node('ul',''), historyActions=node('div','');
  historyStatus.className='muted';historyStatus.setAttribute('role','status');historyRows.setAttribute('aria-label','Bonos usados');
  historyActions.className='ap-referrals-actions';
  const historyPrev=action('Bonos más recientes',()=>loadHistory(Math.max(0,historyOffset-10)));
  const historyNext=action('Bonos anteriores',()=>loadHistory(historyOffset+10));
  const historyRetry=action('Reintentar historial',()=>loadHistory(historyOffset));
  historyActions.append(historyPrev,historyNext,historyRetry);
  history.append(node('summary','Historial de bonos usados'),historyStatus,historyRows,historyActions);
  get('apReferralsSummary').append(history);
  let historyOffset=0,historyEpoch=0;
  const historyMoney=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2});
  const historyDate=new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeZone:'UTC'});
  function resetHistory(){
    historyEpoch++;historyOffset=0;history.open=false;historyStatus.textContent='';
    historyRows.replaceChildren();historyPrev.hidden=historyNext.hidden=historyRetry.hidden=true;
  }
  async function loadHistory(start){
    if(!dialog.open||admin||!history.open)return;
    historyOffset=start;const token=++historyEpoch;
    const current=()=>token===historyEpoch&&dialog.open&&history.open&&!admin;
    historyStatus.textContent='Consultando los bonos que ya usaste…';
    historyRows.replaceChildren();historyPrev.hidden=historyNext.hidden=historyRetry.hidden=true;
    try{
      const data=await rpc('ap_referrals_used_history',{p_offset:start});if(!current())return;
      if(!Array.isArray(data)||data.length>11)throw Error('Historial inválido');
      const cards=data.slice(0,10).map(item=>{
        const value=Number(item?.savings_cop),day=item?.used_on;
        if(!Number.isFinite(value)||value<=0||!/^\d{4}-\d{2}-\d{2}$/.test(day??''))throw Error('Bono inválido');
        const card=node('li',''),date=node('time',historyDate.format(new Date(day+'T00:00:00Z')));date.dateTime=day;
        card.append(node('strong','Ahorraste '+historyMoney.format(value)),date);return card;
      });
      historyRows.replaceChildren(...cards);
      historyStatus.textContent=cards.length?'Aquí solo aparecen bonos ya utilizados en pedidos entregados.':start?'No hay más bonos en esta página.':'Todavía no has usado ningún bono.';
      historyPrev.hidden=start===0;historyNext.hidden=data.length<=10;
    }catch{
      if(!current())return;
      historyStatus.textContent='No pudimos cargar tu historial de bonos usados.';
      historyRetry.hidden=false;historyPrev.hidden=start===0;
    }
  }
  historyPrev.hidden=historyNext.hidden=historyRetry.hidden=true;
  history.addEventListener('toggle',()=>{if(history.open)void loadHistory(historyOffset);else historyEpoch++;});

  const pageSize = 25;
  let newInvite = null;
  let admin = false;
  let offset = 0;
  let epoch = 0;

  function node(tag, value) {
    const el = document.createElement(tag);
    el.textContent = value;
    return el;
  }
  function action(title, fn) {
    const button = node('button', title);
    button.type = 'button';
    button.className = 'secondary-btn';
    button.addEventListener('click', () => run(button, fn));
    return button;
  }
  function shareUrl(id) {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('referido', id);
    return String(url);
  }
  async function share(id) {
    const url = shareUrl(id);
    if (navigator.share) {
      try {
        await navigator.share({ title: 'AP ACCESORIOS', text: 'Te invito a AP ACCESORIOS.', url });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(url);
        status.textContent = 'Enlace copiado.';
        return;
      } catch {}
    }
    const input = get('apReferralsCopy');
    input.hidden = false;
    input.value = url;
    input.select();
    status.textContent = 'Puedes copiar el enlace seleccionado.';
  }
  async function rpc(name, args) {
    const { data, error } = await supabaseClient.rpc(name, args);
    if (error) throw error;
    return data;
  }
  async function run(button, fn) {
    const previousEpoch = epoch;
    button.disabled = true;
    try {
      await fn();
    } catch {
      if (epoch === previousEpoch && dialog.open) status.textContent = 'No se pudo completar la acción. Vuelve a intentarlo.';
    } finally {
      button.disabled = false;
    }
  }
  const bonus=(n,s,p)=>n+' '+(n===1?s:p);
  function clearBalance(waiting=false){
    count.textContent=waiting?'Consultando tus bonos…':'';
    meter.hidden=true;meter.value=0;
    balanceDetail.hidden=balanceActions.hidden=true;
    balanceDetail.textContent='';balanceAction.onclick=null;
  }
  async function loadBalance(token){
    const current=()=>token===epoch&&dialog.open&&!admin;
    try{
      const data=await rpc('ap_referrals_checkout_balance');
      if(!current())return;
      const {coupons,reserved}=data??{};
      if(!Number.isInteger(coupons)||coupons<0||coupons>10||
         !Number.isInteger(reserved)||reserved<0||reserved>coupons)throw Error('Saldo inválido');
      const available=coupons-reserved;
      count.textContent=available?bonus(available,'bono disponible','bonos disponibles'):'No tienes bonos disponibles';
      meter.value=coupons;meter.hidden=false;
      balanceDetail.textContent=bonus(coupons,'bono acumulado','bonos acumulados')+' de 10 · '+
        bonus(reserved,'reservado en pedidos','reservados en pedidos')+'. '+
        (available?'Usa un bono para obtener 10% en los productos de un pedido elegible.':
          reserved?'Los bonos reservados están vinculados a pedidos en curso.':'Comparte una invitación para empezar a ganar bonos.');
      balanceDetail.hidden=balanceActions.hidden=false;
      const view=available?'catalog':reserved?'orders':null;
      balanceAction.textContent=available?'Ir al catálogo':reserved?'Ver mis pedidos':'Crear una invitación';
      balanceAction.onclick=()=>{
        if(!view){label.focus();return;}
        const destination=document.querySelector('[data-customer-view="'+view+'"]');
        if(!destination)return;
        dialog.close();destination.click();destination.focus();
      };
    }catch{
      if(!current())return;
      count.textContent='No pudimos verificar cuántos bonos puedes usar.';
      balanceDetail.textContent='Toca Actualizar para volver a consultar tu saldo.';
      balanceDetail.hidden=false;
    }
  }
  async function load() {
    const token = ++epoch;
    const isAdmin = admin;
    const start = offset;
    rows.replaceChildren();
    next.disabled = prev.disabled = true;
    status.textContent = 'Cargando referidos…';
    clearBalance(!isAdmin);
    if(!isAdmin){void loadBalance(token);if(history.open)void loadHistory(historyOffset);}
    try {
      const data = await rpc('ap_referrals_list', { p_admin: isAdmin, p_offset: start });
      if (token !== epoch || !dialog.open) return;
      let guestItems=[];
      if(data.items.length){
        try{
          const pending=await rpc('ap_guest_referral_status',{p_invites:data.items.map(i=>i.id)});
          if(Array.isArray(pending))guestItems=pending;
        }catch{/* Keep registered referrals available while the extension recovers. */}
      }
      if (token !== epoch || !dialog.open) return;
      const guestById = new Map(guestItems.map(g => [g.invite_id,g]));
      for (const item of data.items) {
        const guest = guestById.get(item.id);
        if (guest) item.state = guest.state;
        const card = node('li', '');
        card.append(node('strong', item.label), node('p', labels[item.state] || 'Estado no disponible'));
        if (isAdmin) {
          const identity = [item.inviter_name, item.invitee_name].filter(Boolean).join(' → ');
          if (identity) card.append(node('small', identity));
          if (guest?.order_id) card.append(node('p','Pedido de invitado #' + guest.order_id.slice(0,8)));
          if (item.state === 'guest_identity_review') {
            const checks = node('fieldset','');
            checks.append(node('legend','Verificación de compra como invitado'));
            const attest = [
              ['p_corroborated','Corroboré de forma independiente quién hizo y pagó la compra; no me basé solamente en el teléfono o en quien recibió el pedido.'],
              ['p_distinct','Confirmé que la persona compradora no es quien compartió la invitación.'],
              ['p_first_unrewarded','Revisé que es su primera compra y no ha recibido otro bono por otra cuenta o un pedido invitado.']
            ];
            const approve = action('Aprobar bono del 10%', async () => {
              const params = {p_invite:item.id};
              for (const [key] of attest) params[key] = checks.querySelector('input[name="'+key+'"]').checked;
              if (!attest.every(([key]) => params[key])) return;
              if (!confirm('¿Aplicar un solo bono del 10% tras completar las verificaciones?')) return;
              await rpc('ap_guest_referral_approve', params);
              if (epoch === token && dialog.open) await load();
            });
            approve.disabled = true;
            for (const [key,copy] of attest) {
              const label = node('label','');
              label.style.display = 'block';
              const input = node('input','');
              input.type = 'checkbox'; input.name = key;
              input.style.width = 'auto';
              input.addEventListener('change', () => {
                approve.disabled = !Array.from(checks.querySelectorAll('input')).every(i => i.checked);
              });
              label.append(input, document.createTextNode(' ' + copy));
              checks.append(label);
            }
            checks.append(approve);
            card.append(checks);
            card.append(action('Descartar solicitud de bono', async () => {
              if (!confirm('¿Descartar este referido de invitado? El pedido no se modificará.')) return;
              await rpc('ap_guest_referral_decline', { p_invite: item.id });
              if (epoch === token && dialog.open) await load();
            }));
          }
          if (item.state === 'reward_review') {
            card.append(action('Revisar primera compra', async () => {
              await rpc('ap_referrals_review', { p_invite: item.id });
              if (epoch === token && dialog.open) await load();
            }));
          }
        } else if (item.state === 'not_registered') {
          const actions = node('div', '');
          actions.className = 'ap-referrals-actions';
          actions.append(action('Compartir enlace', () => share(item.id)),
            action('Eliminar invitación', async () => {
              await rpc('ap_referrals_delete_unused', { p_invite: item.id });
              if(newInvite===item.id){newInvite=null;if(shareNew)shareNew.hidden=true;}
              if (epoch === token && dialog.open) await load();
            }));
          card.append(actions);
        }
        rows.append(card);
      }
      prev.disabled = start === 0;
      next.disabled = data.items.length < pageSize;
      status.textContent = data.items.length ? '' : 'No hay invitaciones en esta página.';
    } catch {
      if (token !== epoch || !dialog.open) return;
      prev.disabled = start === 0;
      status.textContent = 'No pudimos cargar referidos. Toca Actualizar para reintentar.';
    }
  }
  function open(isAdmin) {
    admin = isAdmin;
    offset = 0;
    resetHistory();
    form.hidden = isAdmin;
    get('apReferralsSummary').hidden = isAdmin;
    get('apReferralsAdminHint').hidden = !isAdmin;
    if (!dialog.open) dialog.showModal();
    load();
  }
  get('apReferralsCustomer').addEventListener('click', () => open(false));
  get('apReferralsAdmin').addEventListener('click', () => open(true));
  get('apReferralsClose').addEventListener('click', () => dialog.close());
  get('apReferralsRefresh').addEventListener('click', load);
  shareNew?.addEventListener('click',()=>{if(!admin&&dialog.open&&newInvite)void run(shareNew,()=>share(newInvite));});
  prev.addEventListener('click', () => { offset = Math.max(0, offset - pageSize); load(); });
  next.addEventListener('click', () => { offset += pageSize; load(); });
  for (const id of ['customerLogoutBtn','logoutBtn']) {
    get(id)?.addEventListener('click', () => { if (dialog.open) dialog.close(); });
  }
  dialog.addEventListener('close', () => {
    epoch++;
    newInvite=null;if(shareNew)shareNew.hidden=true;
    rows.replaceChildren();
    form.reset();
    clearBalance();
    resetHistory();
    status.textContent = '';
    get('apReferralsCopy').value = '';
    get('apReferralsCopy').hidden = true;
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (admin || !label.value.trim()) return;
    run(get('apReferralsSubmit'), async () => {
      const token = epoch;
      const created=await rpc('ap_referrals_create', { p_label: label.value.trim() });
      if (token !== epoch || !dialog.open) return;
      form.reset();
      offset = 0;
      if(urlMatch.test(created??'')){
        newInvite=created;
        if(shareNew)shareNew.hidden=false;
      }
      await load();
      if(dialog.open && !admin && newInvite===created)status.textContent='Invitación creada. Comparte el enlace con la persona que invitaste.';
    });
  });
})();
