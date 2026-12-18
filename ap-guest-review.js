(() => {
  'use strict';
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const alias='Compra de invitado';
  const login=document.getElementById('loginSection');
  const catalogue=document.getElementById('apPublicCatalog');
  const make=(tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e;};
  const button=(title,action,cls='secondary-btn')=>{
    const b=make('button',title);b.type='button';b.className=cls;b.addEventListener('click',action);return b;
  };
  const needSession=()=>!!login&&!!catalogue&&!login.hidden&&!catalogue.hidden;
  let current=null;
  function open({api,saleId,opener}={}) {
    if(!needSession()||!api||typeof api.rpc!=='function'||!uuid.test(saleId??'')||current?.open)return false;
    const d=make('dialog');current=d;
    d.id='apGuestReview';d.className='ap-public-dialog';
    d.setAttribute('aria-labelledby','apGuestReviewTitle');
    const header=make('header'),title=make('h2','Tu opinión en APeople');title.id='apGuestReviewTitle';
    const close=button('Cerrar',()=>{if(!busy)d.close();});
    header.append(title,close);
    const status=make('p');status.className='muted';status.setAttribute('role','status');
    const body=make('section');body.style.overflowWrap='anywhere';
    d.append(header,status,body);document.body.append(d);
    let busy=false,epoch=0;
    const still=currentEpoch=>d.open&&current===d&&needSession()&&currentEpoch===epoch;
    function setBusy(next){busy=next;close.disabled=next;}
    function reset(){body.replaceChildren();status.textContent='';}
    async function load() {
      const e=++epoch;reset();setBusy(false);
      status.textContent='Consultando los productos de tu pedido…';
      try {
        const {data,error}=await api.rpc('ap_guest_review_items',{p_sale_id:saleId});
        if(!still(e))return;
        if(error||!Array.isArray(data))throw Error('list');
        reset();
        const items=data.filter(item=>uuid.test(item?.sale_item_id)&&typeof item.product_name==='string');
        if(!items.length){status.textContent='No hay productos entregados disponibles para opinar.';return;}
        const list=make('ul');
        for(const item of items){
          const li=make('li');
          li.append(make('p',item.product_name),item.published?make('p','Ya enviaste tu opinión.'):button('Opinar',()=>edit(item)));
          list.append(li);
        }
        body.append(list);
      } catch {
        if(!still(e))return;
        reset(); status.textContent='No se pudo consultar tu pedido. Reintenta desde la misma pestaña.';
        body.append(button('Reintentar',()=>void load()));
      }
    }
    function edit(item,draft={}) {
      reset();const form=make('form');form.className='metric';form.append(make('h3',item.product_name));
      const field=(name,title,options)=>{
        const label=make('label',title),select=make('select'); select.name=name;select.required=true;select.setAttribute('aria-label',title);
        label.style.display='grid'; label.style.gap='.25rem'; select.style.minHeight='44px';
        select.append(new Option('Selecciona',''));
        for(const [value,text] of options)select.append(new Option(text,value));
        select.value=draft[name]??'';label.append(select);form.append(label);
      };
      field('rating','Calificación',[['1','1 de 5'],['2','2 de 5'],['3','3 de 5'],['4','4 de 5'],['5','5 de 5']]);
      field('speed','Rapidez de entrega',['Muy rápida','Normal','Demorada'].map(x=>[x,x]));
      field('condition','Estado del producto',['Excelente','Bueno','Regular','Malo'].map(x=>[x,x]));
      field('expectations','¿Cumplió tus expectativas?',[['true','Sí'],['false','No']]);
      const label=make('label','Opinión (opcional)'),area=make('textarea');area.name='text';area.rows=3;area.maxLength=1000;area.value=draft.text??'';
      label.style.display='grid';label.style.gap='.25rem';
      label.append(area);form.append(label,make('p','No incluyas nombres, datos de contacto, direcciones ni información de pago.'));
      const preview=make('button','Ver antes de publicar');preview.type='submit';preview.className='primary-btn';
      form.append(preview,button('Elegir otro producto',()=>void load()));
      form.addEventListener('submit',event=>{
        event.preventDefault();if(!form.reportValidity()||busy)return;
        previewReview(item,Object.fromEntries(new FormData(form)));
      });
      body.append(form);form.querySelector('select')?.focus();
    }
    function previewReview(item,draft) {
      reset();body.append(
        make('h3','Así se verá en APeople'),make('p',alias),make('p',item.product_name),
        make('p',draft.rating+' de 5 · Entrega: '+draft.speed+' · Estado: '+draft.condition+' · Expectativas: '+(draft.expectations==='true'?'Sí':'No')),
        make('p',draft.text.trim()||'Sin comentario adicional.'),
        make('p','La comunidad de APeople y la tienda podrán ver esta opinión. No se comparte el nombre de quien recibió el pedido.')
      );
      let consent=false;
      const c=make('input');c.type='checkbox';c.id='apGuestReviewConsent';
      const label=make('label');label.htmlFor=c.id;label.append(c,make('span',' Quiero publicar esta opinión en APeople.'));
      const publish=button('Publicar opinión',async()=>{
        if(!consent||busy)return;
        const e=epoch;setBusy(true);publish.disabled=true;c.disabled=true;ret.disabled=true;
        status.textContent='Publicando…';
        try {
          const {data,error}=await api.rpc('ap_guest_publish_review',{
            p_sale_id:saleId,p_sale_item_id:item.sale_item_id,p_rating:Number(draft.rating),
            p_delivery_speed:draft.speed,p_product_condition:draft.condition,
            p_met_expectations:draft.expectations==='true',p_review_text:draft.text.trim(),p_public_consent:true
          });
          if(!still(e))return;
          if(error||!uuid.test(data??''))throw error||Error('publish');
          reset();status.textContent='Tu opinión se publicó en APeople.';
          body.append(button('Opinar sobre otro producto',()=>void load()));
        } catch(error) {
          if(!still(e))return;
          if(error?.code==='23505'){reset();status.textContent='Este producto ya tiene una opinión.';body.append(button('Ver productos',()=>void load()));}
          else if(error?.code==='22023'){status.textContent='Revisa que la encuesta esté completa y no incluya datos de contacto.';}
          else{status.textContent='No se pudo publicar. Puedes revisar tu opinión e intentarlo nuevamente.';}
        } finally {
          if(still(e)){setBusy(false);publish.disabled=!consent;c.disabled=false;ret.disabled=false;}
        }
      },'primary-btn');
      const ret=button('Editar opinión',()=>edit(item,draft));
      publish.disabled=true;c.addEventListener('change',()=>{consent=c.checked;publish.disabled=!consent;});
      body.append(label,publish,ret);ret.focus();
    }
    const observer=login?new MutationObserver(()=>{if(!needSession()&&d.open)d.close();}):null;
    observer?.observe(login,{attributes:true,attributeFilter:['hidden']});
    observer?.observe(catalogue,{attributes:true,attributeFilter:['hidden']});
    d.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
    d.addEventListener('close',()=>{++epoch;observer?.disconnect();if(current===d)current=null;d.remove();if(opener?.isConnected&&needSession())opener.focus();},{once:true});
    d.showModal();close.focus();void load();
    return true;
  }
  window.apGuestReview=Object.freeze({open});
})();
