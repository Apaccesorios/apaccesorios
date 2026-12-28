(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const guest=el('apPremiumGuest'), customer=el('apPremiumCustomer');
  if(!guest||!customer)return;
  const heroId='b636c3a7-195f-4763-9bdf-966ced4009ea';
  const noveltyKey='ap-premium-novedades-v2';
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const format=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0,maximumFractionDigits:2});
  const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
  const visible=n=>n&&!n.closest('[hidden]');
  const clean=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const safePhoto=value=>{
    try {const u=new URL(value);return u.protocol==='https:'&&u.origin===new URL(SUPABASE_URL).origin&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/storage\/v1\/object\/public\/productos\/[\w-]{1,151}\.(jpe?g|png|webp)$/i.test(u.pathname)?u.href:null;}catch{return null;}
  };
  let cached=[], heroProduct=null, heroLoaded=false, entry=0, completed=0, pending=false, activeRole='';
  let previous=[];
  try {const raw=JSON.parse(localStorage.getItem(noveltyKey)||'[]');if(Array.isArray(raw))previous=raw.filter(x=>typeof x==='string'&&uuid.test(x)).slice(0,6);}catch{}
  const shuffle=array=>{const out=[...array];for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;};
  const eligible=p=>p&&uuid.test(p.id)&&p.available===true&&typeof p.name==='string'&&Number(p.sale_price)>0&&Number.isFinite(Number(p.sale_price))&&safePhoto(p.image_url);
  const currentRole=()=>visible(customer)?'customer':visible(guest)?'guest':'';
  const categoryValues=role=>[...el(role==='customer'?'customerCategory':'apPublicCategory').options].map(o=>o.value).filter(Boolean);
  function guestMode(home){
    guest.hidden=!home;
    el('apPremiumGuestHome')?.toggleAttribute('aria-current',home);
    el('apPublicCatalogTab')?.toggleAttribute('aria-current',!home);
    if(home)el('apPremiumGuestHome')?.setAttribute('aria-current','page');
    else el('apPublicCatalogTab')?.setAttribute('aria-current','page');
  }
  function scrollCatalog(isCustomer){
    const toolbar=document.querySelector(isCustomer?'#customerCatalogView .customer-toolbar':'#apPublicCatalog .ap-public-controls');
    requestAnimationFrame(()=>{
      if(!visible(toolbar))return;
      const header=document.querySelector('.topbar')?.offsetHeight||0;
      window.scrollTo(0,Math.max(0,window.scrollY+toolbar.getBoundingClientRect().top-header-16));
    });
  }
  function browse(isCustomer,category){
    const select=el(isCustomer?'customerCategory':'apPublicCategory');
    if(category!==undefined&&select&&[...select.options].some(o=>o.value===category)){
      const query=el(isCustomer?'customerSearch':'apPublicQuery');
      if(query)query.value='';
      select.value=category;select.dispatchEvent(new Event('change',{bubbles:true}));
    }
    if(isCustomer)mostrarVistaCliente('catalog');else {window.apBack?.before();guestMode(false);}
    scrollCatalog(isCustomer);
  }
  function categories(root,isCustomer){
    const select=el(isCustomer?'customerCategory':'apPublicCategory');
    if(!select)return;
    const rail=root.querySelector('.ap-premium-categories');
    const labels=[...select.options].filter(o=>o.value&&o.textContent.trim());
    const preferred=['perfumes','relojes','tecnologia','lentes','audifonos','bolsos'];
    const sorted=labels.slice().sort((a,b)=>{
      const rank=o=>{const i=preferred.indexOf(clean(o.value));return i<0?999:i;};
      return rank(a)-rank(b)||a.textContent.localeCompare(b.textContent,'es');
    });
    const key=JSON.stringify(sorted.map(o=>o.value));
    if(rail.dataset.key===key)return;rail.dataset.key=key;
    rail.replaceChildren();
    for(const {value,label} of [{value:'',label:'Todos'},...sorted.map(o=>({value:o.value,label:clean(o.value)==='lentes'?'Gafas':o.textContent}))]){
      const b=make('button','ap-premium-category',label);b.type='button';b.addEventListener('click',()=>browse(isCustomer,value));rail.append(b);
    }
  }
  function draw(root,rows){
    const rail=root.querySelector('.ap-premium-rail'), section=root.querySelector('.ap-premium-novelty');
    rail.replaceChildren();
    for(const p of rows){
      const card=make('button','ap-premium-tile');card.type='button';
      card.setAttribute('aria-label','Ver producto: '+p.name);
      const photo=make('div','ap-premium-tile-photo'), img=make('img');
      img.alt='';img.width=240;img.height=240;img.loading='lazy';img.decoding='async';
      const url=safePhoto(p.image_url);
      if(url){
        const fail=()=>img.replaceWith(make('span','','Foto no disponible'));
        if(window.apProductGallery?.loadPreview)window.apProductGallery.loadPreview(img,url,fail);
        else{img.addEventListener('error',fail,{once:true});img.src=url;}
        photo.append(img);
      }else photo.textContent='Foto no disponible';
      card.append(photo,make('span','ap-premium-tile-name',p.name),make('strong','ap-premium-tile-price',format.format(Number(p.sale_price))));
      card.addEventListener('click',()=>window.apProductShare?.open(p.id));rail.append(card);
    }
    section.hidden=!rows.length;
    const hero=root.querySelector('.ap-premium-hero-visual img'), primary=heroProduct;
    const url=primary?safePhoto(primary.image_url):null;
    if(url){
      if(hero.dataset.source!==url){
        hero.dataset.source=url;hero.alt=primary.name;
        hero.classList.add('ap-premium-product-image');
        hero.onerror=()=>{hero.onerror=null;hero.alt='';delete hero.dataset.source;hero.classList.remove('ap-premium-product-image');hero.src='ap-icon-512.png?v=3';};
        hero.src=url;
      }
    }else if(hero.dataset.source){
      delete hero.dataset.source;hero.alt='';hero.classList.remove('ap-premium-product-image');hero.src='ap-icon-512.png?v=3';
    }
  }
  function choose(rows,prior){
    const unique=[...new Map(rows.filter(eligible).map(p=>[p.id,p])).values()];
    const shuffled=shuffle(unique), seen=new Set(prior);
    const result=[...shuffled.filter(p=>!seen.has(p.id)),...shuffled.filter(p=>seen.has(p.id))].slice(0,6);
    if(result.length>1&&result.map(p=>p.id).join('|')===prior.join('|'))result.push(result.shift());
    return result;
  }
  const sorts=['name_asc','name_desc','price_asc','price_desc'];
  async function page(category,limit=8){
    try{
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue_v2',{
        p_category:category,p_sort:sorts[Math.floor(Math.random()*sorts.length)],p_offset:0,p_available_only:true,p_limit:limit
      });
      return error||!Array.isArray(data)?null:data;
    }catch{return null;}
  }
  async function loadHero(){
    if(heroLoaded)return;
    try{
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue',{p_ids:[heroId]});
      if(error||!Array.isArray(data))return;
      heroProduct=data.find(p=>p?.id===heroId&&safePhoto(p.image_url))||null;
      heroLoaded=true;
    }catch{}
  }
  async function refresh(){
    const role=currentRole(), version=entry;
    if(!role||document.hidden||pending||completed===version)return;
    // Wait for the first public catalogue/categories so the showcase does not delay opening.
    const controls=categoryValues(role);
    const existing=el(role==='customer'?'customerCatalog':'apPublicResults')?.querySelector('article');
    if(!controls.length&&!existing)return;
    pending=true;completed=version;
    try{
      const selected=shuffle(controls).slice(0,3);
      const heroTask=loadHero();
      const groups=await Promise.all((selected.length?selected:['']).map(c=>page(c)));
      let rows=groups.flatMap(x=>x||[]);
      const unseen=new Set(rows.filter(eligible).filter(p=>!previous.includes(p.id)).map(p=>p.id));
      if(unseen.size<6){
        const fallback=await page('',18);
        if(fallback)rows.push(...fallback);
      }
      // Keep the hero separate: it is not a promised available item or a rotating tile.
      await heroTask;
      if(version!==entry||!currentRole())return;
      const fresh=choose(rows,previous);
      cached=fresh;
      if(fresh.length){
        previous=fresh.map(p=>p.id);
        try{localStorage.setItem(noveltyKey,JSON.stringify(previous));}catch{}
      }
      draw(guest,cached);draw(customer,cached);
    }finally{
      pending=false;
      if(entry!==version&&currentRole())void refresh();
    }
  }
  function syncEntry(){
    const role=currentRole();
    if(role!==activeRole){activeRole=role;if(role)++entry;}
    if(role)void refresh();
  }
  for(const [root,role] of [[guest,false],[customer,true]]){
    for(const b of root.querySelectorAll('.ap-premium-explore,.ap-premium-all'))b.addEventListener('click',()=>browse(role,''));
    const select=el(role?'customerCategory':'apPublicCategory');
    if(select)new MutationObserver(()=>{categories(root,role);syncEntry();}).observe(select,{childList:true});
    categories(root,role);
  }
  document.addEventListener('ap:catalogue-ready',()=>{categories(guest,false);categories(customer,true);syncEntry();});
  window.apPremium={guestHome:()=>guestMode(true),guestCatalog:()=>guestMode(false)};
  const roles=new MutationObserver(syncEntry);
  for(const n of [guest,customer,el('apPublicCatalog'),el('loginSection'),el('customerSection')])if(n)roles.observe(n,{attributes:true,attributeFilter:['hidden']});
  // A PWA can be resumed rather than reloaded. Refresh once when it returns to
  // the home screen; never replace tiles while a product or checkout is open.
  let backgrounded=false;
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){backgrounded=true;return;}
    if(backgrounded&&currentRole()&&!document.querySelector('dialog[open]')){++entry;void refresh();}
    backgrounded=false;
  });
  syncEntry();
})();
