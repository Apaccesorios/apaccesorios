(() => {
  'use strict';
  const allowed={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  const max=5*1024*1024;
  const fallback='Usa una foto JPG, PNG o WebP de hasta 5 MB. En iPhone, si no abre la foto, adjunta una captura de pantalla del comprobante.';
  function flavor(a){
    if(a[0]===255&&a[1]===216&&a[2]===255)return 'image/jpeg';
    if([137,80,78,71,13,10,26,10].every((n,i)=>a[i]===n))return 'image/png';
    if(String.fromCharCode(...a.slice(0,4))==='RIFF'&&String.fromCharCode(...a.slice(8,12))==='WEBP')return 'image/webp';
    return null;
  }
  async function prepare(file){
    if(!file||!file.size)throw Error('Selecciona una foto del comprobante primero.');
    const type=Object.hasOwn(allowed,file.type)?file.type:null;
    if(type){
      if(file.size>max)throw Error(fallback);
      return {image:file,extension:allowed[type]};
    }
    if(!file.type||file.type==='application/octet-stream'){
      const detected=flavor(new Uint8Array(await file.slice(0,12).arrayBuffer()));
      if(detected&&file.size<=max)return {image:new Blob([file],{type:detected}),extension:allowed[detected]};
    }
    if(!/^(?:image\/(?:heic|heif)(?:-sequence)?)$/i.test(file.type)&&
       !/\.(?:heic|heif)$/i.test(file.name||''))throw Error(fallback);
    if(file.size>15*1024*1024)throw Error(fallback);
    const url=URL.createObjectURL(file);
    try{
      const pic=new Image();
      await new Promise((ok,fail)=>{pic.onload=ok;pic.onerror=fail;pic.src=url;});
      if(!pic.naturalWidth||!pic.naturalHeight)throw Error();
      const scale=Math.min(1,2400/Math.max(pic.naturalWidth,pic.naturalHeight));
      const cv=document.createElement('canvas');
      cv.width=Math.max(1,Math.round(pic.naturalWidth*scale));cv.height=Math.max(1,Math.round(pic.naturalHeight*scale));
      const ctx=cv.getContext('2d');if(!ctx)throw Error();
      ctx.fillStyle='#fff';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(pic,0,0,cv.width,cv.height);
      const image=await new Promise(resolve=>cv.toBlob(resolve,'image/jpeg',.91));
      if(!image?.size||image.size>max)throw Error();
      return {image,extension:'jpg'};
    }catch{throw Error(fallback);}
    finally{URL.revokeObjectURL(url);}
  }
  window.apPurchaseProof={prepare};
})();
