(() => {
  'use strict';
  const bucket = 'apeople_fotos';
  const types = ['image/jpeg','image/png','image/webp'];
  const maxInput = 5 * 1024 * 1024;
  const pathMatches = (path,id) => typeof path==='string' &&
    path.startsWith(id+'/publicacion/') &&
    /^[a-f0-9-]{36}[.]jpg$/.test(path.slice((id+'/publicacion/').length));

  async function cleanImage(file) {
    if (!types.includes(file.type) || !file.size || file.size>maxInput) {
      throw new Error('Elige fotos JPG, PNG o WEBP de hasta 5 MB cada una.');
    }
    let bitmap, tempUrl;
    try {
      if(typeof createImageBitmap==='function')bitmap=await createImageBitmap(file);
      else{
        tempUrl=URL.createObjectURL(file);
        bitmap=new Image();
        bitmap.src=tempUrl;
        await bitmap.decode();
      }
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const context=canvas.getContext('2d',{alpha:false});
      context.fillStyle='#ffffff';
      context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.88));
      if (!blob || blob.type!=='image/jpeg' || blob.size>maxInput) throw Error('No se pudo preparar una foto.');
      return blob;
    } finally {bitmap?.close?.();if(tempUrl)URL.revokeObjectURL(tempUrl);}
  }

  async function publish(api,id,files,active) {
    if (!files.length || files.length>4 || !active()) throw Error('Selección no válida.');
    const storage=api.storage.from(bucket), paths=[];
    try {
      for (const file of files) {
        const contents=await cleanImage(file);
        if (!active()) throw Error('Sesión cerrada.');
        const path=id+'/publicacion/'+crypto.randomUUID()+'.jpg';
        const uploaded=await storage.upload(path,contents,{contentType:'image/jpeg',cacheControl:'60',upsert:false});
        if (uploaded.error) throw uploaded.error;
        paths.push(path);
        if (!active()) throw Error('Sesión cerrada.');
      }
    } catch(error) {
      if (paths.length && active()) { try { await storage.remove(paths); } catch {} }
      throw error;
    }
    // Do not remove on an ambiguous publication response: it might have committed.
    const {data,error}=await api.rpc('ap_review_photo_publish',{p_review_id:id,p_paths:paths});
    if (error || data!==true) throw error || Error('No se pudo publicar.');
  }

  async function attachFeed(api,feed,reviews,active,openViewer) {
    if (!reviews.length) return;
    const {data,error}=await api.rpc('ap_review_photo_feed',{p_reviews:reviews.map(row=>row.id)});
    if (error || !Array.isArray(data) || !active()) return;
    const paths=new Map();
    for (const row of data) {
      if (!pathMatches(row.storage_path,row.review_id)) continue;
      if (!paths.has(row.review_id)) paths.set(row.review_id,[]);
      paths.get(row.review_id).push(row.storage_path);
    }
    for (const [id,items] of paths) {
      const card=feed.querySelector('.apeople-feed-review[data-review-id="'+CSS.escape(id)+'"]');
      if (!card || card.querySelector('[data-ap-view-shared-photos]')) continue;
      const button=document.createElement('button');
      button.type='button';button.className='secondary-btn ap-review-photos-button';
      button.dataset.apViewSharedPhotos='';
      button.textContent=items.length===1?'Ver foto del comprador':'Ver fotos del comprador ('+items.length+')';
      button.addEventListener('click',()=>{
        if (!active() || !card.isConnected) return;
        openViewer(items.map(path=>({storage_path:path})));
      });
      card.append(button);
    }
  }

  window.apReviewPhotos={publish,attachFeed};
})();
