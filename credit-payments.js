'use strict';

window.apCreditPayments = (() => {
  const $ = id => document.getElementById(id);
  const customerBox = $('customerPaymentPanel');
  const adminBox = $('adminPaymentList');
  const allowedTypes = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  const states = {pending:'Pendientes',verified:'Verificados',rejected:'Rechazados'};
  const isCancelled = status => status==='cancelled'||status==='canceled';
  const exactMoney = value => {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return 'No disponible';
    return new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',
      minimumFractionDigits:Number.isInteger(amount)?0:2,maximumFractionDigits:2}).format(amount);
  };
  const asDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '')
    ? new Intl.DateTimeFormat('es-CO',{dateStyle:'long',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'))
    : 'Sin fecha';
  const bogotaToday = () => {
    const p = new Intl.DateTimeFormat('en',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts();
    const n = part => p.find(i=>i.type===part)?.value;
    return n('year')+'-'+n('month')+'-'+n('day');
  };
  const asTimestamp = t => t ? new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(new Date(t)) : '';
  let userEpoch = 0;
  let trackedCustomer = null;
  let stream = null;
  let timer = null;
  let refreshDebounce = null;
  let customerLoading = false;
  let formBusy = false;
  let renderKey = '';
  let adminTab = 'pending';
  let adminTicket = 0;

  const customerOn = () => customerSection && !customerSection.hidden;
  const customerView = () => customerOn() && customerCreditsView && !customerCreditsView.hidden;
  const adminOn = () => adminSection && !adminSection.hidden && !$('adminPaymentsView')?.hidden;

  function stop() {
    userEpoch++;
    trackedCustomer = null;
    customerLoading = false;
    formBusy = false;
    renderKey = '';
    clearInterval(timer);
    clearTimeout(refreshDebounce);
    timer = refreshDebounce = null;
    if(stream){
      if(typeof supabaseClient.removeChannel==='function')void supabaseClient.removeChannel(stream);
      else stream.unsubscribe?.();
    }
    stream = null;
    if (customerBox) { customerBox.hidden = true; customerBox.replaceChildren(); }
    adminTicket++;
    adminTab = 'pending';
    if (adminBox) adminBox.replaceChildren();
    if ($('adminPaymentFeedback')) $('adminPaymentFeedback').textContent = '';
  }

  async function getCustomer() {
    const {data,error} = await apReadAuthUser();
    if (error) throw error;
    const user = data?.user;
    if (!user) return null;
    const result = await apReadCustomerId(user.id);
    if(result.error?.code==='PGRST116')return null;
    if (result.error) throw result.error;
    return result.data ? {id:result.data.id,userId:user.id} : null;
  }

  function refreshAfterAccount() {
    if (!customerOn()) return;
    void cargarResumenCupoCliente();
    if (customerView() && !formBusy) {
      void cargarCreditosCliente();
      void customer(false);
    }
  }

  async function startCustomer() {
    const epoch = userEpoch;
    try {
      const current = trackedCustomer || await getCustomer();
      if (epoch!==userEpoch || !customerOn() || !current) return;
      trackedCustomer = current;
      if (stream || timer) return;
      const event = () => {
        clearTimeout(refreshDebounce);
        refreshDebounce = setTimeout(() => { if(epoch===userEpoch) refreshAfterAccount(); },180);
      };
      if (typeof supabaseClient.channel==='function') {
        stream = supabaseClient.channel('ap-credit-'+current.id)
          .on('postgres_changes',{event:'UPDATE',schema:'public',table:'credit_accounts',filter:'customer_id=eq.'+current.id},event)
          .on('postgres_changes',{event:'UPDATE',schema:'public',table:'payment_submissions',filter:'customer_id=eq.'+current.id},event)
          .subscribe(status => { if(status==='SUBSCRIBED' && epoch===userEpoch) event(); });
      }
      // Fallback for browsers that suspend the socket or lose network.
      timer = setInterval(() => {
        if (epoch===userEpoch && !document.hidden && customerOn()) {
          void cargarResumenCupoCliente();
          if(customerView() && !formBusy) void customer(false);
        }
      },25000);
    } catch { /* focus and the existing refresh also reload the current balance */ }
  }

  function methodDetails(m) {
    if (!m) return '<p class="muted">Selecciona un medio para ver los datos de la transferencia.</p>';
    return `<dl class="ap-pay-details"><div><dt>Entidad</dt><dd>${escapeHTML(m.entity || m.name)}</dd></div>
      ${m.account_type ? '<div><dt>Tipo</dt><dd>'+escapeHTML(m.account_type)+'</dd></div>' : ''}
      <div><dt>Número</dt><dd><strong>${escapeHTML(m.account_number || 'No disponible')}</strong></dd></div>
      <div><dt>Titular</dt><dd>${escapeHTML(m.account_holder || 'No disponible')}</dd></div></dl>
      ${m.instructions ? '<p class="muted ap-pay-text">'+escapeHTML(m.instructions)+'</p>' : ''}`;
  }

  async function customer(force = true) {
    if (!customerBox || !customerView() || customerLoading || formBusy) return;
    customerLoading = true;
    const epoch = userEpoch;
    if (force && !renderKey) {
      customerBox.hidden = false;
      customerBox.textContent = 'Consultando tus cuotas…';
    }
    try {
      const current = trackedCustomer || await getCustomer();
      if (epoch!==userEpoch || !customerView()) return;
      if (!current) { customerBox.hidden = true; return; }
      trackedCustomer = current;
      const [account,credits,proofs] = await Promise.all([
        supabaseClient.from('credit_accounts').select('account_status,used_balance').eq('customer_id',current.id).maybeSingle(),
        supabaseClient.from('credits').select('created_at,status,installments(id,installment_number,due_date,amount,paid_amount,status)').eq('customer_id',current.id),
        supabaseClient.from('payment_submissions').select('id,amount,status,admin_observations,created_at').eq('customer_id',current.id).order('created_at',{ascending:false}).limit(8)
      ]);
      for (const r of [account,credits,proofs]) if (r.error) throw r.error;
      if (epoch!==userEpoch || !customerView() || formBusy) return;
      if (!account.data) { customerBox.hidden = true; return; }
      const open = (credits.data || []).filter(c=>!isCancelled(c.status))
        .flatMap(c => (c.installments || []).filter(i=>!isCancelled(i.status)).map(i=>({
          ...i, created:c.created_at, remaining:Math.round((Number(i.amount)-Number(i.paid_amount))*100)/100
        }))).filter(i=>i.remaining>0).sort((a,b)=>
        String(a.due_date).localeCompare(String(b.due_date)) ||
        a.installment_number-b.installment_number || String(a.created).localeCompare(String(b.created)) ||
        String(a.id).localeCompare(String(b.id)));
      const next = open[0];
      const payments = proofs.data || [];
      const pending = payments.find(p=>p.status==='pending');
      const debt = Math.round(open.reduce((sum,i)=>sum+i.remaining,0)*100)/100;
      const usedBalance = Number(account.data.used_balance);
      const maximum = Math.min(debt, usedBalance);
      const verifyBalance = !next && (!Number.isFinite(usedBalance) || usedBalance>0);
      const payable = next && !pending && account.data.account_status==='active' && next.remaining<=maximum;
      let methods=[];
      if (payable) {
        const r = await supabaseClient.rpc('cliente_medios_pago_disponibles');
        if (r.error) throw r.error;
        methods = (r.data || []).filter(m=>m.account_number && m.account_holder);
      }
      if (epoch!==userEpoch || !customerView() || formBusy) return;
      const key = JSON.stringify([next,pending,payable,debt,usedBalance,maximum,methods,payments,bogotaToday()]);
      if (renderKey===key && !customerBox.hidden) return;
      renderKey = key;
      customerBox.hidden = false;
      const relative = next?.due_date < bogotaToday() ? 'Venció el' : 'Vence el';
      customerBox.innerHTML = `
        <p class="eyebrow">PAGOS DE CRÉDITO</p>
        <h3>${next ? (relative==='Venció el' ? 'Cuota pendiente' : 'Próxima cuota') : (verifyBalance?'No pudimos verificar una cuota vigente':'Estás al día con tus cuotas')}</h3>
        ${next ? `<div class="ap-pay-due"><strong>${exactMoney(next.remaining)}</strong><span>${relative} ${escapeHTML(asDate(next.due_date))}</span></div>` : ''}
        <p class="ap-pay-balance">Saldo utilizado: <strong>${Number.isFinite(usedBalance) ? exactMoney(usedBalance) : 'No disponible'}</strong></p>
        ${verifyBalance ? '<p class="ap-pay-callout">No transfieras por ahora. Pide a AP Accesorios que revise tu saldo y tus cuotas.</p>' : ''}
        ${pending ? `<p class="ap-pay-callout" role="status">Tu comprobante está en revisión${Number.isFinite(Number(pending.amount)) && Number(pending.amount)>0 ? ' por '+exactMoney(pending.amount) : ''}. No hagas otra transferencia mientras revisamos ese pago. El saldo y el cupo cambian cuando se apruebe.</p>` : ''}
        ${next && !pending && !payable ? '<p class="muted">Por ahora no puedes enviar un comprobante desde esta cuenta. Consulta con la tienda.</p>' : ''}
        ${payable && !methods.length ? '<p class="muted">No hay medios disponibles para transferir en este momento.</p>' : ''}
        ${payable && methods.length ? `<details class="ap-pay-fold">
          <summary>Pagar cuota</summary>
          <p>Puedes pagar la cuota, adelantar parte de las siguientes o pagar toda tu deuda. Al verificar el pago, el excedente se aplica primero a las cuotas más próximas, sin cambiar sus fechas.</p>
          <form id="apQuotaProof">
            <label for="apQuotaAmount">Monto a pagar</label>
            <input id="apQuotaAmount" name="amount" type="number" inputmode="decimal" step="0.01"
              min="${next.remaining}" max="${maximum}" value="${next.remaining}" aria-describedby="apQuotaAmountLimits" required>
            <p id="apQuotaAmountLimits" class="muted">Mínimo: ${exactMoney(next.remaining)}. Máximo: ${exactMoney(maximum)}.</p>
            ${maximum===debt && maximum>next.remaining ? '<button type="button" id="apPayFullDebt" class="secondary-btn">Pagar toda la deuda</button>' : ''}
            <p>Transfiere el monto indicado y sube la foto del comprobante.</p>
            <label for="apQuotaMethod">Medio de pago</label>
            <select id="apQuotaMethod" name="method" required>
              <option value="">Selecciona un medio</option>${methods.map(m=>`<option value="${escapeHTML(m.id)}">${escapeHTML(m.name)}</option>`).join('')}
            </select>
            <div id="apQuotaBank">${methodDetails(null)}</div>
            <label for="apQuotaReference">Referencia de la transferencia (opcional)</label>
            <input id="apQuotaReference" name="reference" maxlength="100" autocomplete="off">
            <label for="apQuotaFile">Foto del comprobante</label>
            <input id="apQuotaFile" name="proof" type="file" accept="image/jpeg,image/png,image/webp" required>
            <p class="muted">JPG, PNG o WEBP, máximo 5 MB.</p>
            <button type="submit" class="primary-btn">Enviar comprobante</button>
            <p data-pay-form-status role="status"></p>
          </form>
        </details>` : ''}
        ${payments.length ? `<details class="ap-pay-fold">
          <summary>Mis comprobantes</summary>
          ${payments.map(p=>`<div class="ap-pay-history"><strong>${exactMoney(p.amount)}</strong>
            <span>${p.status==='verified'?'Verificado':p.status==='rejected'?'Rechazado':'En revisión'}</span>
            <small>${escapeHTML(asTimestamp(p.created_at))}</small>
            ${p.admin_observations ? `<p class="ap-pay-text">${escapeHTML(p.admin_observations)}</p>` : ''}</div>`).join('')}
        </details>` : ''}`;
      const form = $('apQuotaProof');
      if (!form) return;
      const amountInput = $('apQuotaAmount');
      $('apPayFullDebt')?.addEventListener('click', () => { amountInput.value=String(maximum); });
      $('apQuotaMethod').addEventListener('change',event => {
        $('apQuotaBank').innerHTML = methodDetails(methods.find(m=>m.id===event.target.value));
      });
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (formBusy || epoch!==userEpoch || !customerView()) return;
        const msg = form.querySelector('[data-pay-form-status]');
        const button = form.querySelector('button[type="submit"]');
        const file = form.elements.proof.files?.[0];
        const method = methods.find(m=>m.id===form.elements.method.value);
        const amount = amountInput.valueAsNumber;
        if (!amountInput.validity.valid || !Number.isFinite(amount) || amount<next.remaining || amount>maximum) {
          msg.textContent = 'Ingresa un monto entre la cuota pendiente y el saldo máximo.';
          return;
        }
        if (!method || !file || !allowedTypes[file.type] || !file.size || file.size>5*1024*1024) {
          msg.textContent = 'Selecciona un medio y una imagen válida de hasta 5 MB.';
          return;
        }
        formBusy = button.disabled = true;
        msg.textContent = 'Enviando tu comprobante…';
        let submitted = false;
        try {
          const path = current.userId+'/cuotas/'+crypto.randomUUID()+'.'+allowedTypes[file.type];
          const upload = await supabaseClient.storage.from('documentos_credito')
            .upload(path,file,{upsert:false,contentType:file.type,cacheControl:'0'});
          if (upload.error) throw upload.error;
          if (epoch!==userEpoch || !customerOn()) return;
          const r = await supabaseClient.rpc('ap_cliente_registrar_cuota',{
            p_method:method.id,p_reference:form.elements.reference.value.trim(),
            p_path:path,p_expected_amount:amount,p_installment:next.id
          });
          if (r.error || !r.data) throw r.error || new Error('No se confirmó el envío.');
          submitted = true;
          if(epoch===userEpoch) notify('Comprobante enviado. Está pendiente de revisión.');
        } catch (err) {
          if (epoch===userEpoch) msg.textContent = err?.code==='P0001'
            ? err.message : 'No se confirmó el envío. Revisa Mis comprobantes antes de intentarlo otra vez.';
        } finally {
          if (epoch===userEpoch) {
            formBusy = button.disabled = false;
            if (submitted) { renderKey = ''; void customer(false); }
          }
        }
      });
    } catch {
      if (epoch===userEpoch && customerView() && !renderKey) {
        customerBox.hidden = false;
        customerBox.innerHTML = '<p>No se pudieron consultar los pagos.</p><button class="secondary-btn" type="button">Reintentar</button>';
        customerBox.querySelector('button').onclick = () => { void customer(); };
      }
    } finally { if(epoch===userEpoch) customerLoading=false; }
  }

  async function admin() {
    if (!adminBox || !adminOn()) return;
    const ticket = ++adminTicket;
    const feedback = $('adminPaymentFeedback');
    document.querySelectorAll('[data-ap-payment-tab]').forEach(b=>{
      b.setAttribute('aria-pressed',String(b.dataset.apPaymentTab===adminTab));
    });
    adminBox.textContent = 'Consultando comprobantes…';
    try {
      const r = await supabaseClient.from('payment_submissions')
        .select('id,amount,payment_method,reference,proof_path,status,admin_observations,created_at,reviewed_at,customers(full_name)')
        .eq('status',adminTab).order('created_at',{ascending:adminTab==='pending'}).limit(50);
      if (r.error) throw r.error;
      if (ticket!==adminTicket || !adminOn()) return;
      const rows = r.data || [];
      if (!rows.length) { adminBox.textContent = 'No hay comprobantes '+states[adminTab].toLowerCase()+'.'; return; }
      adminBox.innerHTML = rows.map((p,i) => `<article class="customer-detail-section ap-pay-admin-card" data-payment-row="${i}">
        <h3>${escapeHTML(p.customers?.full_name || 'Cliente')}</h3>
        <div class="ap-pay-due"><strong>${exactMoney(p.amount)}</strong><span>${escapeHTML(p.payment_method || '')}</span></div>
        <p class="muted">${escapeHTML(asTimestamp(p.created_at))}</p>
        ${p.reference?`<p class="ap-pay-text">Referencia: ${escapeHTML(p.reference)}</p>`:''}
        ${p.admin_observations?`<p class="ap-pay-text">${escapeHTML(p.admin_observations)}</p>`:''}
        ${p.proof_path?'<button type="button" class="secondary-btn" data-proof>Ver comprobante</button>':''}
        <div class="ap-pay-proof" hidden></div>
        <p class="muted" data-proof-status role="status"></p>
        ${p.status==='pending'?`<form class="ap-pay-admin-form">
          <label>Observación<textarea name="note" maxlength="500" rows="2" placeholder="Obligatoria si rechazas el comprobante"></textarea></label>
          <label class="ap-pay-confirm"><input type="checkbox" name="confirm"><span>Confirmo que recibí el valor de la cuota</span></label>
          <div class="ap-pay-actions">
            <button type="submit" class="primary-btn" value="approve" disabled>Aprobar pago</button>
            <button type="submit" class="secondary-btn" value="reject">Rechazar comprobante</button>
          </div>
          <p data-admin-form-status role="status"></p>
        </form>`:''}
      </article>`).join('');
      adminBox.querySelectorAll('[data-payment-row]').forEach(card=>{
        const p = rows[Number(card.dataset.paymentRow)];
        const proofButton = card.querySelector('[data-proof]');
        proofButton?.addEventListener('click',async()=>{
          const msg = card.querySelector('[data-proof-status]');
          const imageArea = card.querySelector('.ap-pay-proof');
          if (!imageArea.hidden) { imageArea.hidden=true; imageArea.replaceChildren(); proofButton.textContent='Ver comprobante'; return; }
          proofButton.disabled = true;
          msg.textContent = 'Abriendo comprobante…';
          try {
            const result = await supabaseClient.storage.from('documentos_credito').createSignedUrl(p.proof_path,60);
            if (result.error || !result.data?.signedUrl) throw result.error || new Error('Sin comprobante');
            if (!adminOn() || ticket!==adminTicket) return;
            const src = new URL(result.data.signedUrl);
            if (src.protocol!=='https:' || src.origin!==new URL(SUPABASE_URL).origin) throw new Error('Origen no válido');
            const a = document.createElement('a');
            a.href = src.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent='Abrir imagen completa';
            const img = document.createElement('img');
            img.src = src.href; img.alt = 'Comprobante de la cuota'; img.referrerPolicy = 'no-referrer';
            img.addEventListener('error',()=>{ msg.textContent='No se pudo cargar la foto. Vuelve a abrirla.'; });
            imageArea.replaceChildren(img,a);
            imageArea.hidden = false;
            proofButton.textContent = 'Cerrar comprobante';
            msg.textContent = '';
          } catch { msg.textContent = 'No se pudo abrir el comprobante. Inténtalo de nuevo.'; }
          finally { proofButton.disabled=false; }
        });
        const form = card.querySelector('.ap-pay-admin-form');
        if (!form) return;
        const approve = form.querySelector('[value=approve]');
        const reject = form.querySelector('[value=reject]');
        const confirm = form.elements.confirm;
        confirm.onchange = ()=>{ approve.disabled=!confirm.checked; };
        form.onsubmit = async event=>{
          event.preventDefault();
          if (!adminOn() || ticket!==adminTicket || !event.submitter || reject.disabled) return;
          const accepted = event.submitter.value==='approve';
          const note = form.elements.note.value.trim();
          const msg = form.querySelector('[data-admin-form-status]');
          if (accepted && !confirm.checked) return;
          if (!accepted && note.length<3) { msg.textContent='Escribe el motivo del rechazo.'; return; }
          approve.disabled = reject.disabled = confirm.disabled = true;
          msg.textContent = accepted?'Verificando y actualizando el cupo…':'Registrando el rechazo…';
          try {
            const result = await supabaseClient.rpc(accepted?'ap_admin_verificar_cuota':'admin_rechazar_comprobante_pago',
              accepted?{p_id:p.id,p_note:note||null}:{p_submission_id:p.id,p_observaciones:note});
            if (result.error || !result.data?.success) throw result.error || new Error('No confirmado');
            if (ticket!==adminTicket || !adminOn()) return;
            feedback.textContent = accepted
              ? 'Pago aprobado. Cupo disponible del cliente: '+exactMoney(result.data.available_balance)+'.'
              : 'Comprobante rechazado. El cupo del cliente no cambió.';
            notify(accepted?'Pago aprobado y cupo actualizado.':'Comprobante rechazado.');
            void admin();
          } catch (err) {
            msg.textContent = err?.code==='P0001'?err.message:'No se confirmó la decisión. Actualiza la lista antes de reintentar.';
          } finally {
            confirm.disabled = reject.disabled = false;
            approve.disabled = !confirm.checked;
          }
        };
      });
    } catch {
      if (ticket===adminTicket && adminOn()) adminBox.textContent = 'No se pudieron consultar los comprobantes. Toca Actualizar.';
    }
  }

  $('apRefreshPayments')?.addEventListener('click',()=>{ void admin(); });
  document.querySelectorAll('[data-ap-payment-tab]').forEach(b=>b.addEventListener('click',()=>{
    adminTab=b.dataset.apPaymentTab;
    $('adminPaymentFeedback').textContent='';
    void admin();
  }));
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden && customerOn()) refreshAfterAccount(); });
  window.addEventListener('online',refreshAfterAccount);
  if(customerOn()) void startCustomer();
  return {startCustomer,stop,customer,admin};
})();
