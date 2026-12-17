(() => {
  'use strict';
  const limit=8, max=5*1024*1024;
  const types=new Set(['image/jpeg','image/png','image/webp']);
  const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const picker=document.getElementById('productImage');
  const editor=document.getElementById('apProductGalleryPreview');
  const note=document.getElementById('apProductGalleryNotice');
  let generation=0, entries=[], ready=true, busy=false;
  const el=(tag,cls,text)=>{
    const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;
  };
  const btn=(label,fn,cls)=>{
    const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;
  };
  function validPhoto(source){
    try{
      const u=new URL(source), root=new URL(SUPABASE_URL);
      if(u.protocol!=='https:'||u.origin!==root.origin||u.username||u.password||u.search||u.hash||
         !/^\/storage\/v1\/object\/public\/productos\/[a-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(u.pathname))return null;
      return u.href;
    }catch{return null}
  }
  function links(sources){
    return [...new Set((Array.isArray(sources)?sources:[]).map(validPhoto).filter(Boolean))].slice(0,limit);
  }
  async function attach(list){
    const valid=list.filter(p=>idPattern.test(p.id));
    if(!valid.length)return;
    const byId=new Map(valid.map(p=>[p.id,p]));
    const ids=[...byId.keys()];
    for(let i=0;i<ids.length;i+=100){
      try{
        const res=await supabaseClient.rpc('ap_product_galleries',{p_product_ids:ids.slice(i,i+100)});
        if(!res.error){
          for(const item of res.data||[]){
            const product=byId.get(item.product_id);
            if(product)product.gallery_urls=links(item.image_urls);
          }
        }
      }catch{/* Existing cover remains available if gallery metadata is unavailable. */}
    }
  }
  function setNote(message=''){if(note)note.textContent=message}
  function discard(){
    for(const item of entries)if(item.blob)URL.revokeObjectURL(item.blob);
    entries=[];
  }
  function paint(){
    if(!editor||!picker)return;
    picker.disabled=!ready||busy||entries.length>=limit;
    editor.replaceChildren();
    if(!entries.length)return;
    entries.forEach((item,index)=>{
      const tile=el('li','ap-gallery-preview-item');
      const image=el('img');
      image.src=item.blob||item.url;image.alt='Vista previa '+(index+1);
      image.addEventListener('error',()=>{image.replaceWith(el('span','ap-gallery-missing','Foto no disponible'))},{once:true});
      tile.append(image,el('span','ap-gallery-photo-label',index===0?'Foto principal':'Foto '+(index+1)));
      const actions=el('div','ap-gallery-editor-actions');
      if(index>0){
        const primary=btn('Hacer principal',()=>{
          if(busy)return;entries.unshift(entries.splice(index,1)[0]);paint();
        });
        primary.setAttribute('aria-label','Hacer principal la foto '+(index+1));
        const earlier=btn('Subir',()=>{
          if(busy)return;[entries[index-1],entries[index]]=[entries[index],entries[index-1]];paint();
        });
        earlier.setAttribute('aria-label','Mover foto '+(index+1)+' un lugar antes');
        actions.append(primary,earlier);
      }
      const remove=btn('Quitar',()=>{
        if(busy)return;const [old]=entries.splice(index,1);if(old.blob)URL.revokeObjectURL(old.blob);paint();
      });
      remove.setAttribute('aria-label','Quitar foto '+(index+1));actions.append(remove);
      for(const b of actions.querySelectorAll('button'))b.disabled=busy;
      tile.append(actions);editor.append(tile);
    });
  }
  function reset(){
    generation++;discard();ready=true;busy=false;if(picker)picker.value='';setNote();paint();
  }
  async function select(product){
    reset();
    const turn=generation;
    ready=false;setNote('Cargando las fotos guardadas…');paint();
    try{
      const r=await supabaseClient.rpc('ap_product_gallery',{p_product_id:product.id});
      if(turn!==generation)return;
      if(r.error||!Array.isArray(r.data))throw r.error||new Error('Galería no disponible');
      const source=r.data.length?r.data:(product.image_url?[product.image_url]:[]);
      const photos=links(source);
      if(photos.length!==source.length)throw new Error('La galería contiene una foto no válida.');
      entries=photos.map(url=>({url}));ready=true;setNote();
    }catch{
      if(turn===generation)setNote('No se pudieron cargar las fotos guardadas. Vuelve a abrir el producto antes de guardarlo.');
    }finally{if(turn===generation)paint()}
  }
  picker?.addEventListener('change',()=>{
    if(!ready||busy)return;
    const items=[...(picker.files||[])];
    picker.value='';
    if(!items.length)return;
    if(items.some(f=>!types.has(f.type)||!f.size||f.size>max)){
      setNote('Selecciona solo fotos JPG, PNG o WebP de hasta 5 MB cada una.');return;
    }
    const existing=new Set(entries.filter(x=>x.file).map(x=>x.key));
    const added=[];
    for(const f of items){
      const key=[f.name,f.size,f.lastModified,f.type].join('|');
      if(existing.has(key))continue;
      // Distinct files can share camera timestamps; this skip only prevents exact repeats.
      existing.add(key);added.push({file:f,key});
    }
    if(added.length+entries.length>limit){setNote('Puedes agregar hasta 8 fotos por producto.');return;}
    for(const item of added){item.blob=URL.createObjectURL(item.file);entries.push(item);}
    setNote(added.length?'':'Estas fotos ya están seleccionadas.');paint();
  });
  function lock(){
    if(!ready||busy)throw new Error('Espera a que la galería esté lista antes de guardar.');
    busy=true;paint();return generation;
  }
  function current(ticket){return ticket===generation}
  function release(ticket){if(current(ticket)){busy=false;paint()}}
  async function upload(ticket, uploader, progress){
    const urls=[];
    for(let i=0;i<entries.length;i++){
      if(!current(ticket))throw new Error('El producto abierto cambió. Vuelve a intentar.');
      const item=entries[i];
      if(!item.url){
        progress?.(i+1,entries.length);
        item.url=validPhoto(await uploader(item.file));
        if(!item.url)throw new Error('No se pudo guardar una foto.');
      }
      if(!current(ticket))throw new Error('El producto abierto cambió. Vuelve a intentar.');
      urls.push(item.url);
    }
    return urls;
  }
  function buildCarousel(product,{admin=false}={}){
    if(!product)return null;
    const supplied=Array.isArray(product.gallery_urls)?product.gallery_urls:[];
    const photos=links(supplied.length?supplied:[product.image_url]);
    if(!photos.length)return null;
    const name=product.name||'Producto';
    const wrapper=el('div','ap-gallery '+(admin?'ap-gallery-admin':'ap-gallery-customer'));
    const track=el('div','ap-gallery-track');
    track.setAttribute('aria-label','Fotos de '+name);
    if(photos.length>1){
      wrapper.setAttribute('role','region');
      wrapper.setAttribute('aria-roledescription','carrusel');
      wrapper.setAttribute('aria-label','Fotos de '+name);
      track.tabIndex=0;
    }
    wrapper.append(track);
    const frameButtons=[], dots=[], images=[];
    let index=0,pendingFrame=0,lastDrag=0,down;
    for(const [i,url] of photos.entries()){
      const frame=btn('',()=>{
        if(Date.now()-lastDrag<250)return;
        const items=photos.map(url=>({url}));
        if(typeof abrirVisorFotosAPeople==='function')abrirVisorFotosAPeople(items,i,{title:name,product:true});
      },'ap-gallery-frame');
      frame.setAttribute('aria-label','Ampliar foto '+(i+1)+' de '+photos.length+': '+name);
      const img=el('img',admin?'product-photo':'');
      img.alt='';img.loading='lazy';img.decoding='async';img.draggable=false;
      if(i===0)img.src=url;
      images.push({img,url});
      img.addEventListener('error',()=>{img.replaceWith(el('span','ap-gallery-missing','Foto no disponible'))},{once:true});
      frame.append(img);track.append(frame);frameButtons.push(frame);
    }
    if(photos.length===1)return wrapper;
    const previous=btn('‹',()=>go(index-1),'ap-gallery-arrow ap-gallery-prev');
    const next=btn('›',()=>go(index+1),'ap-gallery-arrow ap-gallery-next');
    previous.setAttribute('aria-label','Foto anterior');
    next.setAttribute('aria-label','Foto siguiente');
    const dotsBar=el('div','ap-gallery-dots');
    photos.forEach((_,i)=>{
      const dot=btn('',()=>go(i),'ap-gallery-dot');dot.setAttribute('aria-label','Mostrar foto '+(i+1));dots.push(dot);dotsBar.append(dot);
    });
    const page=el('span','ap-gallery-sr');page.setAttribute('aria-live','polite');
    const viewport=el('div','ap-gallery-viewport');track.replaceWith(viewport);
    viewport.append(track,previous,next);
    wrapper.append(dotsBar,page);
    function show(n){
      index=n;
      const photo=images[n];if(photo&&!photo.img.hasAttribute('src'))photo.img.src=photo.url;
      previous.disabled=n===0;next.disabled=n===photos.length-1;
      for(const [i,dot] of dots.entries())dot.setAttribute('aria-current',i===n?'true':'false');
      for(const [i,frame] of frameButtons.entries())frame.tabIndex=i===n?0:-1;
      page.textContent='Foto '+(n+1)+' de '+photos.length;
    }
    function go(n){
      n=Math.max(0,Math.min(n,photos.length-1));
      track.scrollTo({left:track.clientWidth*n,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    }
    track.addEventListener('scroll',()=>{
      cancelAnimationFrame(pendingFrame);
      pendingFrame=requestAnimationFrame(()=>{
        if(track.clientWidth)show(Math.max(0,Math.min(photos.length-1,Math.round(track.scrollLeft/track.clientWidth))));
      });
    },{passive:true});
    track.addEventListener('keydown',event=>{
      if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();go(index+(event.key==='ArrowRight'?1:-1));}
    });
    track.addEventListener('pointerdown',event=>{down=[event.clientX,event.clientY]},{passive:true});
    track.addEventListener('pointerup',event=>{if(down&&Math.abs(event.clientX-down[0])>15)lastDrag=Date.now();down=null;},{passive:true});
    track.addEventListener('pointercancel',()=>{lastDrag=Date.now();down=null;},{passive:true});
    show(index);
    return wrapper;
  }
  const observeJobs=new WeakMap();
  const queue=new Map();
  let queued=false;
  function requestPhotos(product,update){
    if(Array.isArray(product.gallery_urls)){update();return;}
    const callbacks=queue.get(product)||[];
    callbacks.push(update);queue.set(product,callbacks);
    if(queued)return;
    queued=true;
    requestAnimationFrame(async()=>{
      queued=false;
      const jobs=[...queue];queue.clear();
      await attach(jobs.map(([p])=>p));
      for(const [,callbacks] of jobs)for(const cb of callbacks)cb();
    });
  }
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(records=>{
    for(const rec of records)if(rec.isIntersecting){
      observer.unobserve(rec.target);
      observeJobs.get(rec.target)?.();observeJobs.delete(rec.target);
    }
  },{rootMargin:'160px 0px'}):null;
  function carousel(product,options){
    const initial=buildCarousel(product,options);
    if(!initial||!idPattern.test(product.id)||Array.isArray(product.gallery_urls))return initial;
    const shell=el('div','ap-gallery-shell');
    shell.append(initial);
    const fetch=()=>requestPhotos(product,()=>{
      if(!shell.isConnected||!product.gallery_urls?.length||product.gallery_urls.length===1&&product.gallery_urls[0]===validPhoto(product.image_url))return;
      const next=buildCarousel(product,options);if(next)shell.replaceChildren(next);
    });
    if(observer){observeJobs.set(shell,fetch);observer.observe(shell);}
    else requestAnimationFrame(fetch);
    return shell;
  }
  window.apProductGallery={select,reset,lock,current,release,upload,carousel};
})();
