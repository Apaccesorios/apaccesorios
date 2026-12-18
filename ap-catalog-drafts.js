(() => {
  'use strict';
  const admin=document.querySelector('#adminSection');
  const entry=document.querySelector('#apCatalogDraftEntry');
  const shortcut=document.querySelector('#apCatalogDraftShortcut');
  const dialog=document.querySelector('#apCatalogDrafts');
  if(!admin||!entry||!dialog||typeof supabaseClient==='undefined')return;
  const api=supabaseClient;
  const q=selector=>dialog.querySelector(selector);
  const list=q('[data-draft-list]');
  const detail=q('[data-draft-detail]');
  const items=q('[data-draft-items]');
  const search=q('[data-draft-query]');
  const pager=q('[data-draft-pager]');
  const prev=q('[data-draft-prev]');
  const next=q('[data-draft-next]');
  const message=q('[data-draft-message]');
  const form=q('form');
  const gallery=q('[data-draft-gallery]');
  const publicButton=q('[data-draft-publish]');
  const archiveButton=q('[data-draft-archive]');
  const modes=dialog.querySelectorAll('[data-draft-mode]');
  const confirmArea=q('[data-draft-confirm-area]');
  const close=q('[data-draft-close]');
  const price=q('#apDraftPrice');
  const priceCost=q('#apDraftCost');
  const stock=q('#apDraftStock');
  const cat=q('#apDraftCategory');
  const desc=q('#apDraftDescription');
  const status=q('[data-draft-result]');
  const PAGE=30, PRIVATE='catalogo_borradores', PUBLIC='productos';
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const pathPattern=/^draft-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-0[1-8]\.(jpe?g|png|webp)$/i;
  const format=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2,minimumFractionDigits:0});
  const money=v=>v!==null&&v!==''&&Number.isFinite(Number(v))?format.format(Number(v)):'No informado';
  let offset=0, count=0, seq=0, timer, current=null, busy=false, opener=null, archivedView=false;
  const elt=(tag,value,className)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value);if(className)n.className=className;return n;};
  function openNow(){return dialog.open&&!admin.hidden;}
  function say(value){message.textContent=value;}
  function formStatus(value){status.textContent=value;}
  function resetConfirm(){confirmArea.hidden=true;}
  function setBusy(next){
    busy=next;
    close.disabled=busy;
    q('[data-draft-back]').disabled=busy;
    for(const element of [price,priceCost,stock,cat,desc,publicButton,archiveButton,q('[data-draft-confirm]'),q('[data-draft-cancel]')])element.disabled=busy;
  }
  function normalizedPaths(record){
    if(!Array.isArray(record?.images)||record.images.length>8)return [];
    if(new Set(record.images).size!==record.images.length)return [];
    const all=record.images.every(path=>typeof path==='string'&&path.match(pathPattern)?.[1]?.toLowerCase()===record.id.toLowerCase());
    return all?record.images:[];
  }
  function renderRows(rows){
    items.replaceChildren();
    for(const row of rows){
      if(!row||!uuid.test(row.id))continue;
      const b=elt('button',undefined,'ap-draft-row');
      b.type='button';
      const text=elt('span',undefined,'ap-draft-row-text');
      text.append(elt('strong',row.name||'Producto sin nombre'));
      const context=[row.reference,row.category].filter(Boolean).join(' · ');
      if(context)text.append(elt('small',context));
      const cost=elt('span',undefined,'ap-draft-row-meta');
      cost.append(elt('strong',row.cost==null?'Costo por confirmar':money(row.cost)));
      const n=Number(row.photo_count)||0;
      cost.append(elt('small',row.needs_photo||n<1?'Foto pendiente':n+(n===1?' foto':' fotos')));
      b.append(text,cost);
      b.addEventListener('click',()=>void readDetail(row.id));
      items.append(b);
    }
  }
  async function loadList(notice=''){
    if(!openNow())return;
    const token=++seq;
    say('Cargando borradores…');
    prev.disabled=next.disabled=true;
    items.replaceChildren();
    try{
      const {data,error}=await api.rpc(archivedView?'ap_catalog_draft_list_archived':'ap_catalog_draft_list',{p_query:search.value.trim()||null,p_offset:offset,p_limit:PAGE});
      if(!openNow()||token!==seq)return;
      if(error||!Array.isArray(data?.items))throw Error('list');
      count=Math.max(0,Number(data.total)||0);
      if(offset>=count&&offset>0){offset=Math.floor(Math.max(0,count-1)/PAGE)*PAGE;return loadList(notice);}
      renderRows(data.items);
      pager.textContent=count?`${offset+1}–${Math.min(offset+PAGE,count)} de ${count}`:'0 borradores';
      prev.disabled=offset===0;
      next.disabled=offset+PAGE>=count;
      say(notice||(!count?'No hay borradores en esta lista.':''));
    }catch{
      if(token===seq&&openNow())say('No se pudieron consultar los borradores. Toca Actualizar para reintentar.');
    }
  }
  function categorySuggestions(){
    const datalist=q('#apDraftCategoryOptions');
    const categories=Array.from(document.querySelectorAll('#productCategory option')).map(o=>o.value);
    datalist.replaceChildren(...[...new Set(categories)].filter(c=>c&&c!=='__new__'&&!c.startsWith('__')).map(c=>{const o=elt('option');o.value=c;return o;}));
  }
  function renderDetail(record,paths){
    q('[data-draft-name]').textContent=record.name||'Producto sin nombre';
    q('[data-draft-reference]').textContent=record.reference?'Referencia: '+record.reference:'Sin referencia en el documento';
    const missingCost=record.cost==null||record.cost===''||!(Number(record.cost)>0);
    q('[data-draft-cost]').textContent=missingCost?'Por confirmar':money(record.cost);
    q('[data-draft-edit-cost]').hidden=!missingCost;
    priceCost.value='';
    priceCost.required=missingCost;
    const retail=q('[data-draft-retail-wrap]');
    retail.hidden=record.source_retail==null||record.source_retail==='';
    q('[data-draft-retail]').textContent=money(record.source_retail);
    price.value='';
    stock.value='';
    cat.value=record.category||'';
    desc.value=record.description||'';
    categorySuggestions();
    const missing=Math.max(0,Number(record.missing_photo_count)||0);
    q('[data-draft-photo-status]').textContent=missing
      ? 'Hay fotos pendientes de cargar. Este borrador aún no se puede publicar.'
      : paths.length?'Abre una foto para verla en tamaño original.':'No hay una foto confirmada. Este borrador aún no se puede publicar.';
    const removed=record.status==='archived';
    form.hidden=removed;
    archiveButton.hidden=false;
    archiveButton.disabled=false;
    archiveButton.textContent=removed?'Restaurar borrador':'Eliminar borrador';
    publicButton.disabled=removed||!paths.length||missing>0;
    resetConfirm();
    formStatus('');
  }
  async function loadGallery(paths,token){
    if(!paths.length)return;
    let failed=0;
    await Promise.all(paths.map(async(path,i)=>{
      const cell=elt('li','Cargando foto '+(i+1)+'…','ap-draft-photo');
      gallery.append(cell);
      try{
        const {data,error}=await api.storage.from(PRIVATE).createSignedUrl(path,300);
        if(!openNow()||token!==seq)return;
        if(error||!data?.signedUrl)throw Error('photo');
        const link=elt('a');
        link.href=data.signedUrl;link.target='_blank';link.rel='noopener noreferrer';
        link.setAttribute('aria-label','Abrir foto original '+(i+1));
        const img=elt('img');img.alt='Foto '+(i+1);img.loading='lazy';img.decoding='async';img.src=data.signedUrl;
        link.append(img);cell.replaceChildren(link);
      }catch{
        failed+=1;
        if(openNow()&&token===seq)cell.textContent='Foto '+(i+1)+' no disponible';
      }
    }));
    if(failed&&openNow()&&token===seq)q('[data-draft-photo-status]').textContent='No se pudieron ver algunas fotos. Vuelve a abrir el producto para reintentar.';
  }
  async function readDetail(id){
    if(!openNow()||!uuid.test(id)||busy)return;
    clearTimeout(timer);
    const token=++seq;
    current=null;list.hidden=true;detail.hidden=false;form.hidden=true;archiveButton.hidden=true;
    q('[data-draft-name]').textContent='Cargando producto…';
    q('[data-draft-reference]').textContent='';
    q('[data-draft-cost]').textContent='';
    q('[data-draft-retail-wrap]').hidden=true;
    q('[data-draft-photo-status]').textContent='';
    gallery.replaceChildren();
    formStatus('');
    try{
      const {data,error}=await api.rpc('ap_catalog_draft_get',{p_id:id});
      if(!openNow()||token!==seq)return;
      if(error||data?.id!==id)throw Error('detail');
      if(data.status==='published'){goList('Este producto ya está publicado.');return;}
      const paths=normalizedPaths(data);
      current={id,name:data.name||'este producto',archived:data.status==='archived',paths,missingPhotos:Math.max(0,Number(data.missing_photo_count)||0),cost:Number(data.cost),missingCost:data.cost==null||data.cost===''||!(Number(data.cost)>0)};
      renderDetail(data,paths);
      void loadGallery(paths,token);
    }catch{
      if(openNow()&&token===seq){q('[data-draft-name]').textContent='No se pudo abrir este borrador';formStatus('Vuelve a la lista e inténtalo de nuevo.');}
    }
  }
  function goList(notice=''){
    if(!openNow())return;
    clearTimeout(timer);
    current=null;gallery.replaceChildren();detail.hidden=true;list.hidden=false;form.hidden=true;archiveButton.hidden=true;resetConfirm();
    void loadList(notice);
  }
  function readForm(){
    if(!form.reportValidity())return null;
    const p=price.valueAsNumber,s=stock.valueAsNumber,c=cat.value.trim(),d=desc.value.trim();
    if(!Number.isFinite(p)||p<=0||!Number.isSafeInteger(s)||s<=0||!c){
      formStatus('Confirma un precio de venta y existencias válidas, y escribe la categoría.');return null;
    }
    const recordedCost=current?.missingCost?priceCost.valueAsNumber:null;
    if(current?.missingCost&&(!Number.isFinite(recordedCost)||recordedCost<=0)){
      formStatus('Confirma el costo interno de este producto.');return null;
    }
    return {p_sale_price:p,p_stock:s,p_category:c,p_description:d||null,p_cost:recordedCost};
  }
  async function mediaType(blob){
    const magic=new Uint8Array(await blob.slice(0,16).arrayBuffer());
    if(magic[0]===255&&magic[1]===216&&magic[2]===255)return 'image/jpeg';
    if([137,80,78,71,13,10,26,10].every((x,i)=>magic[i]===x))return 'image/png';
    if([82,73,70,70].every((x,i)=>magic[i]===x)&&[87,69,66,80].every((x,i)=>magic[i+8]===x))return 'image/webp';
    return '';
  }
  function extensionType(path){
    const suffix=path.split('.').at(-1).toLowerCase();
    return 'image/'+(suffix==='jpg'?'jpeg':suffix);
  }
  async function stageCopy(path){
    const {data:blob,error:dl}=await api.storage.from(PRIVATE).download(path);
    if(dl||!blob||blob.size<=0||blob.size>5*1024*1024)throw Error('photo download');
    const type=await mediaType(blob);
    if(!type||type!==extensionType(path))throw Error('photo format');
    if(!openNow())throw Error('dialog');
    const {error}=await api.storage.from(PUBLIC).upload(path,blob,{contentType:type,cacheControl:'3600',upsert:false});
    if(error){
      const code=String(error.statusCode||error.status||error.code||'');
      const duplicate=code==='409'||['Duplicate','ResourceAlreadyExists','KeyAlreadyExists'].includes(code)||
        (code==='400'&&/already exists|duplicate/i.test(error.message||''));
      if(!duplicate)throw Error('photo copy');
      // Retries may encounter an object from this same draft. Never replace it.
      // The publish RPC independently checks the source and public copies by path and size.
    }
  }
  async function publish(){
    if(!openNow()||!current?.paths.length||current.archived||current.missingPhotos||busy)return;
    const values=readForm();
    if(!values||confirmArea.hidden)return;
    const rec=current;
    const token=seq;
    setBusy(true);
    try{
      for(let i=0;i<rec.paths.length;i++){
        if(!openNow()||token!==seq)return;
        formStatus(`Preparando foto ${i+1} de ${rec.paths.length}…`);
        await stageCopy(rec.paths[i]);
      }
      if(!openNow()||token!==seq)return;
      formStatus('Publicando producto…');
      const {data,error}=await api.rpc('ap_catalog_draft_publish',{p_id:rec.id,...values,p_images:rec.paths});
      if(!openNow()||token!==seq)return;
      if(error||!uuid.test(String(data||'')))throw Error('publish');
      goList('Producto publicado. Ya aparece en el catálogo.');
      if(typeof cargarProductos==='function')void cargarProductos();
    }catch{
      if(openNow()&&token===seq)formStatus('No se pudo completar la publicación. Vuelve a intentar; no se creará otro producto.');
    }finally{
      setBusy(false);
      if(current&&(!current.paths.length||current.missingPhotos))publicButton.disabled=true;
    }
  }
  async function toggleArchive(){
    if(!openNow()||!current||busy)return;
    const rec=current;
    const removing=!rec.archived;
    if(removing&&!window.confirm('¿Eliminar el borrador «'+rec.name+'»? Puedes recuperarlo en Eliminados.')) return;
    const token=seq;
    resetConfirm();
    setBusy(true);
    formStatus(removing?'Quitando borrador…':'Restaurando borrador…');
    try {
      const {data,error}=await api.rpc('ap_catalog_draft_set_archived',{p_id:rec.id,p_archived:removing});
      if(!openNow()||token!==seq)return;
      if(error||data!==true)throw Error('archive');
      goList(removing?'Borrador eliminado. Puedes recuperarlo en Eliminados.':'Borrador restaurado. Volvió a Activos.');
    } catch {
      if(openNow()&&token===seq)formStatus('No se pudo aplicar el cambio. Vuelve a la lista y actualiza.');
    } finally {
      setBusy(false);
      if(current&&(current.archived||current.missingPhotos||!current.paths.length))publicButton.disabled=true;
    }
  }
  function setMode(showArchived) {
    archivedView=showArchived;
    offset=0;count=0;
    for(const b of modes)b.setAttribute('aria-pressed',String((b.dataset.draftMode==='archived')===showArchived));
  }
  archiveButton.addEventListener('click',()=>void toggleArchive());
  for(const b of modes)b.addEventListener('click',()=>{
    if(busy)return;
    setMode(b.dataset.draftMode==='archived');
    goList();
  });
  const open=e=>{
    if(admin.hidden||dialog.open)return;
    opener=e.currentTarget;setMode(false);search.value='';
    dialog.showModal();dialog.scrollTop=0;goList();
  };
  [entry,shortcut].forEach(b=>b?.addEventListener('click',open));
  close.addEventListener('click',()=>{if(!busy)dialog.close();});
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  dialog.addEventListener('close',()=>{
    seq++;clearTimeout(timer);current=null;gallery.replaceChildren();items.replaceChildren();setBusy(false);form.reset();resetConfirm();
    if(opener?.isConnected&&!admin.hidden)opener.focus();
    opener=null;
  });
  form.addEventListener('submit',e=>{
    e.preventDefault();
    if(!current?.paths.length||current.archived||current.missingPhotos||busy)return;
    const values=readForm();
    if(!values)return;
    const belowCost=values.p_sale_price<(values.p_cost||current.cost);
    q('[data-draft-confirm-text]').textContent='Precio para clientes: '+money(values.p_sale_price)+'. Existencias: '+values.p_stock+'.'+
      (belowCost?' Atención: este precio está por debajo del costo interno.':'');
    confirmArea.hidden=false;
    q('[data-draft-confirm]').focus();
  });
  [price,priceCost,stock,cat,desc].forEach(e=>e.addEventListener('input',resetConfirm));
  q('[data-draft-cancel]').addEventListener('click',()=>{resetConfirm();publicButton.focus();});
  q('[data-draft-confirm]').addEventListener('click',()=>void publish());
  q('[data-draft-back]').addEventListener('click',()=>goList());
  q('[data-draft-refresh]').addEventListener('click',()=>void loadList());
  prev.addEventListener('click',()=>{offset=Math.max(0,offset-PAGE);void loadList();});
  next.addEventListener('click',()=>{if(offset+PAGE<count){offset+=PAGE;void loadList();}});
  search.addEventListener('input',()=>{offset=0;++seq;items.replaceChildren();prev.disabled=next.disabled=true;clearTimeout(timer);timer=setTimeout(()=>void loadList(),240);});
  new MutationObserver(()=>{if(admin.hidden&&dialog.open){++seq;dialog.close();}}).observe(admin,{attributes:true,attributeFilter:['hidden']});
})();
