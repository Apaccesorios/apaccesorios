(() => {
  'use strict';
  const eligible = o => o.payment_type === 'contado' && o.payment_mode === 'contra_entrega' && o.status === 'delivered';
  const amounts = new Map();
  const discounts = new Map();
  const format = new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2});
  const field = (tag,text,className='') => {
    const e=document.createElement(tag);
    e.textContent=text;
    if(className) e.className=className;
    return e;
  };
  async function loadDiscounts(orders) {
    discounts.clear();
    for(let i=0;i<orders.length;i+=100) {
      try {
        const {data,error}=await supabaseClient.rpc('ap_referrals_order_discounts',{p_sales:orders.slice(i,i+100).map(o=>o.id)});
        if(!error && Array.isArray(data)) for(const d of data) discounts.set(d.sale_id,Number(d.discount));
      } catch {}
    }
  }
  function renderDiscount(total,order) {
    const discount=discounts.get(order.id);
    if(discount>0) total.before(field('p','Bono de referidos: −'+format.format(discount)));
  }
  async function load(orders) {
    amounts.clear();
    const ids=orders.filter(eligible).map(o=>o.id);
    for(let i=0;i<ids.length;i+=100) {
      const batch=ids.slice(i,i+100);
      try {
        const {data,error}=await supabaseClient.rpc('ap_admin_cod_status',{p_sale_ids:batch});
        if(error || !Array.isArray(data)) continue;
        for(const id of batch) amounts.set(id,null);
        for(const r of data) amounts.set(r.sale_id,Number(r.amount));
      } catch {}
    }
  }
  function render(parent,order) {
    if(!eligible(order)) return;
    const expected=Number(order.total);
    if(!Number.isFinite(expected) || expected<=0) return;
    const info=field('p','','muted');
    info.setAttribute('role','status');
    const received=amounts.get(order.id);
    if(received!=null) {
      if(received===expected) info.textContent='Cobro verificado: '+format.format(received);
      else info.textContent='El monto del cobro no coincide con el total actual. Revisa el pedido.';
      parent.append(info);
      return;
    }
    if(!amounts.has(order.id)) {
      info.textContent='No se pudo consultar el cobro. Actualiza los pedidos para reintentar.';
      parent.append(info);
      return;
    }
    const form=document.createElement('form');
    form.className='metric';
    const label=field('label','Monto recibido por los productos (COP)');
    const input=document.createElement('input');
    input.inputMode='decimal';
    input.type='number';
    input.min='0.01';
    input.step='0.01';
    input.required=true;
    input.placeholder='Total del pedido: '+format.format(expected);
    input.setAttribute('aria-label','Monto recibido por los productos, en pesos');
    label.append(input);
    const button=field('button','Confirmar cobro contra entrega','secondary-btn');
    button.type='submit';
    const hint=field('p','Confirma solo si realmente recibiste el dinero. No incluyas el flete pagado a la transportadora.','muted');
    form.append(label,hint,button,info);
    parent.append(form);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const amount=input.valueAsNumber;
      if(amount!==expected) {
        info.textContent='El monto debe coincidir con el total: '+format.format(expected)+'.';
        return;
      }
      if(!window.confirm('¿Confirmas que recibiste '+format.format(amount)+' por los productos de este pedido?')) return;
      button.disabled=true;
      try {
        const {data,error}=await supabaseClient.rpc('ap_admin_cod_paid',{p_sale_id:order.id,p_amount:amount});
        if(error || Number(data)!==expected) throw Error('No confirmado');
        amounts.set(order.id,expected);
        info.textContent='Cobro verificado: '+format.format(expected);
        form.replaceWith(info);
      } catch {
        info.textContent='No se pudo confirmar el cobro. Actualiza el pedido y vuelve a intentarlo.';
      } finally {
        button.disabled=false;
      }
    });
  }
  window.apCod={load: orders=>Promise.all([load(orders),loadDiscounts(orders)]),render,renderDiscount};
})();
