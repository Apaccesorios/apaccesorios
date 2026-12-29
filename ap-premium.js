(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const guest=el('apPremiumGuest'), customer=el('apPremiumCustomer');
  if(!guest||!customer)return;
  const noveltyKey='ap-premium-novedades-v2';
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const format=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0,maximumFractionDigits:2});
  const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
  const visible=n=>n&&!n.closest('[hidden]');
  const clean=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const safePhoto=value=>{
    try {const u=new URL(value);return u.protocol==='https:'&&u.origin===new URL(SUPABASE_URL).origin&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/storage\/v1\/object\/public\/productos\/[\w-]{1,151}\.(jpe?g|png|webp)$/i.test(u.pathname)?u.href:null;}catch{return null;}
  };
  let cached=[], heroSlides=[], entry=0, completed=0, pending=false, activeRole='';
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
      const name=make('span','ap-premium-tile-name');name.append(make('span','ap-premium-tile-name-text',p.name));
      card.append(photo,name,make('strong','ap-premium-tile-price',format.format(Number(p.sale_price))));
      card.addEventListener('click',()=>window.apProductShare?.open(p.id));rail.append(card);
    }
    section.hidden=!rows.length;
  }
  // The hero reuses the same small batches of eligible live catalogue products
  // as Novedades. No network calls are made by the carousel timer or controls.
  const heroFamilies=[
    {match:s=>/^(perfumes?|fragancias?)( |$)/.test(s),label:'Perfumes',title:'Encuentra',accent:'tu esencia',description:'Descubre fragancias para cada momento.',cta:'Ver perfumes'},
    {match:s=>/^(reloj(es)?|relojeria)( |$)/.test(s),label:'Relojes',title:'Marca',accent:'tu tiempo',description:'Descubre relojes para tu estilo.',cta:'Ver relojes'},
    {match:s=>/^(gafas?|lentes?)( |$)/.test(s),label:'Gafas',title:'Mira',accent:'con estilo',description:'Accesorios con personalidad.',cta:'Ver gafas'},
    {match:s=>/^(tecnologia|audifonos?|celulares?|audio|electronica)( |$)/.test(s),label:'Tecnología',title:'Conecta',accent:'tu mundo',description:'Tecnología para tu día a día.',cta:'Ver productos'}
  ];
  const genericHero={label:'',title:'Encuentra',accent:'tu estilo',description:'Perfumes, relojes, gafas, tecnología y accesorios.',cta:'Explorar catálogo',category:''};
  const family=category=>heroFamilies.find(f=>f.match(clean(category)));
  function heroCategories(controls){
    const primary=heroFamilies.map(f=>shuffle(controls.filter(c=>family(c)===f))[0]).filter(Boolean);
    // Keep room for one randomly sampled non-featured category so general
    // catalogue products continue to have a chance to appear in Novedades.
    const other=shuffle(controls.filter(c=>!primary.includes(c)));
    return [...primary,...other.slice(0,Math.max(1,4-primary.length))].slice(0,5);
  }
  function pickHeroes(rows){
    const unique=[...new Map(rows.filter(p=>eligible(p)&&typeof p.category==='string'&&p.category).map(p=>[p.id,p])).values()];
    const groups=heroFamilies.map(f=>{
      const product=shuffle(unique.filter(p=>family(p.category)===f))[0];
      return product?{...f,category:product.category,product}:null;
    }).filter(Boolean);
    if(!groups.length&&unique.length){
      // For inventories without a featured family, show up to four actual
      // different catalogue categories rather than invented category labels.
      for(const product of shuffle(unique)){
        if(groups.some(x=>x.category===product.category))continue;
        groups.push({...genericHero,label:product.category,category:product.category,product});
        if(groups.length===4)break;
      }
    }
    return groups;
  }
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  // One compositor-only reveal after the new result cards already exist.
  // Nothing waits on it, and replacing a selection cancels the last effect.
  let categoryReveal=null;
  function stopCategoryReveal(target){
    if(!categoryReveal|| (target&&categoryReveal.target!==target))return;
    categoryReveal.effect.cancel();categoryReveal=null;
  }
  function revealCategory(target){
    stopCategoryReveal();
    if(motion.matches||!visible(target)||typeof target.animate!=='function')return;
    if(!target.querySelector('.ap-public-product,.customer-product'))return;
    const effect=target.animate([
      {opacity:.91,transform:'translateY(4px)'},
      {opacity:1,transform:'translateY(0)'}
    ],{duration:170,easing:'cubic-bezier(.2,.75,.25,1)'});
    effect.id='ap-category-reveal';
    categoryReveal={target,effect};
    effect.onfinish=()=>{if(categoryReveal?.effect===effect)categoryReveal=null;};
  }
  window.apCategoryMotion={reveal:revealCategory,stop:stopCategoryReveal};
  motion.addEventListener?.('change',()=>{if(motion.matches)stopCategoryReveal();});
  const customerCategorySelect=el('customerCategory'), customerGrid=el('customerCatalog');
  let latestCustomerCategory=customerCategorySelect?.value;
  customerCategorySelect?.addEventListener('change',()=>{
    const selection=customerCategorySelect.value;
    if(selection!==latestCustomerCategory)revealCategory(customerGrid);
    latestCustomerCategory=selection;
  });
  customerGrid?.addEventListener('click',()=>{
    if(latestCustomerCategory===customerCategorySelect?.value)return;
    latestCustomerCategory=customerCategorySelect?.value;
    stopCategoryReveal(customerGrid);
  });
  for(const [id,event] of [['customerSearch','input'],['customerSort','change']]){
    el(id)?.addEventListener(event,()=>{
      latestCustomerCategory=customerCategorySelect?.value;
      stopCategoryReveal(customerGrid);
    });
  }

  const heroStates=[];
  const heroInterval=6500;
  function heroVisible(s){
    return activeRole===s.role&&visible(s.root)&&s.inView&&!document.hidden;
  }
  function canRotate(s){
    return heroVisible(s)&&s.slides.length>1&&!motion.matches&&!s.paused&&!s.hovered&&!s.focused&&!s.swipe&&!document.querySelector('dialog[open]');
  }
  function syncTimer(s){
    clearTimeout(s.timer);s.timer=null;
    if(!canRotate(s))return;
    s.timer=setTimeout(()=>{
      s.timer=null;
      if(canRotate(s))selectHero(s,(s.index+1)%s.slides.length,false);
      syncTimer(s);
    },heroInterval);
  }
  function updatePause(s){
    s.pause.hidden=s.slides.length<2||motion.matches;
    s.pause.setAttribute('aria-pressed',s.paused?'true':'false');
    s.pause.setAttribute('aria-label',s.paused?'Reanudar rotación automática':'Pausar rotación automática');
    s.pause.textContent=s.paused?'▶':'Ⅱ';
  }
  function buildHeroDots(s){
    s.dots.replaceChildren();
    s.controls.hidden=s.slides.length<2;
    s.kicker.hidden=!s.slides.length;
    s.slides.forEach((f,i)=>{
      const b=make('button','ap-premium-hero-dot');b.type='button';
      b.setAttribute('aria-label','Mostrar '+f.label+' ('+(i+1)+' de '+s.slides.length+')');
      b.addEventListener('click',()=>selectHero(s,i,true));s.dots.append(b);
    });
    updatePause(s);
  }
  function selectHero(s,index,manual=false,animate=true){
    s.index=Math.max(0,Math.min(index,s.slides.length-1));
    const f=s.slides[s.index]||genericHero;
    s.kicker.textContent=f.label?(String(s.index+1).padStart(2,'0')+' / '+String(s.slides.length).padStart(2,'0')+'  ·  '+f.label.toLocaleUpperCase('es')):'';
    s.kicker.hidden=!f.label;
    s.titleText.nodeValue=f.title;
    s.accent.textContent=f.accent;
    s.description.textContent=f.description;
    s.ctaText.nodeValue=f.cta+' ';
    s.hero.dataset.category=f.category;
    const url=f.product?safePhoto(f.product.image_url):null;
    if(url){
      if(s.img.dataset.source!==url){
        s.img.dataset.source=url;s.img.alt=f.product.name;
        s.img.classList.add('ap-premium-product-image');
        s.hero.classList.add('ap-premium-hero-has-product');
        s.img.src=url;
      }else{s.img.alt=f.product.name;}
    }else{
      delete s.img.dataset.source;s.img.alt='';
      s.img.classList.remove('ap-premium-product-image');
      s.hero.classList.remove('ap-premium-hero-has-product');
      if(!s.img.src.includes('ap-icon-512.png'))s.img.src='ap-icon-512.png?v=3';
    }
    Array.from(s.dots.children).forEach((b,i)=>b.setAttribute('aria-pressed',i===s.index?'true':'false'));
    // Only announce user-requested changes; auto-rotation must not repeatedly
    // interrupt a screen reader. Preserve the focused dot or CTA.
    if(manual)s.status.textContent=f.label?'Vitrina de '+f.label+', '+(s.index+1)+' de '+s.slides.length:'Vitrina de productos';
    if(animate&&!motion.matches){
      s.copy.classList.remove('ap-premium-hero-reveal');s.img.classList.remove('ap-premium-hero-reveal');
      void s.copy.offsetWidth;
      s.copy.classList.add('ap-premium-hero-reveal');s.img.classList.add('ap-premium-hero-reveal');
    }
    if(manual)syncTimer(s);
  }
  function setHeroSlides(s,slides){
    const previous=s.hero.dataset.category;
    s.slides=slides;
    buildHeroDots(s);
    const i=slides.findIndex(f=>f.category===previous);
    selectHero(s,i<0?0:i,false,false);
    syncTimer(s);
  }
  function setupHero(root,role){
    const hero=root.querySelector('.ap-premium-hero'),copy=hero.querySelector('.ap-premium-hero-copy');
    const img=hero.querySelector('.ap-premium-hero-visual img'),h=hero.querySelector('h2'),cta=hero.querySelector('.ap-premium-explore');
    const kicker=make('span','ap-premium-hero-kicker');kicker.hidden=true;copy.prepend(kicker);
    const dots=make('div','ap-premium-hero-dots'),pause=make('button','ap-premium-hero-pause');
    pause.type='button';
    const controls=make('div','ap-premium-hero-controls');controls.hidden=true;controls.setAttribute('role','group');controls.setAttribute('aria-label','Controles de la vitrina');controls.append(dots,pause);
    const status=make('span','ap-premium-sr-only');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    hero.append(controls,status);
    // The existing fallback copy and CTA remain functional while loading.
    const s={root,role,hero,copy,img,kicker,dots,pause,controls,status,titleText:h.firstChild,accent:h.querySelector('em'),description:copy.querySelector('p'),ctaText:cta.firstChild,
      slides:[],index:0,timer:null,inView:!('IntersectionObserver' in window),paused:false,hovered:false,focused:false,swipe:null};
    heroStates.push(s);
    hero.setAttribute('role','region');hero.setAttribute('aria-roledescription','carrusel');hero.setAttribute('aria-label','Vitrina destacada');
    cta.addEventListener('click',()=>browse(role==='customer',s.slides[s.index]?.category||''));
    pause.addEventListener('click',()=>{s.paused=!s.paused;updatePause(s);syncTimer(s);});
    hero.addEventListener('mouseenter',()=>{if(matchMedia('(hover:hover)').matches){s.hovered=true;syncTimer(s);}});
    hero.addEventListener('mouseleave',()=>{s.hovered=false;syncTimer(s);});
    hero.addEventListener('focusin',()=>{s.focused=true;syncTimer(s);});
    hero.addEventListener('focusout',e=>{if(!hero.contains(e.relatedTarget)){s.focused=false;syncTimer(s);}});
    hero.addEventListener('keydown',e=>{
      if(s.slides.length<2||!e.target.closest('.ap-premium-hero-dot')||!['ArrowLeft','ArrowRight'].includes(e.key))return;
      const from=Array.from(s.dots.children).indexOf(e.target);
      e.preventDefault();selectHero(s,(from+(e.key==='ArrowLeft'?-1:1)+s.slides.length)%s.slides.length,true);
      s.dots.children[s.index]?.focus();
    });
    hero.addEventListener('pointerdown',e=>{
      if(e.pointerType==='mouse'||!e.isPrimary||e.target.closest('button')||s.slides.length<2)return;
      s.swipe={x:e.clientX,y:e.clientY,id:e.pointerId};
      try{hero.setPointerCapture(e.pointerId);}catch{}
      syncTimer(s);
    });
    hero.addEventListener('pointerup',e=>{
      if(!s.swipe||s.swipe.id!==e.pointerId)return;
      const dx=e.clientX-s.swipe.x,dy=e.clientY-s.swipe.y;s.swipe=null;
      if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.3)selectHero(s,(s.index+(dx<0?1:-1)+s.slides.length)%s.slides.length,true);
      syncTimer(s);
    });
    for(const type of ['pointercancel','lostpointercapture'])hero.addEventListener(type,()=>{s.swipe=null;syncTimer(s);});
    img.addEventListener('error',()=>{
      const bad=img.dataset.source;if(!bad)return;
      const live=s.slides.filter(f=>safePhoto(f.product?.image_url)!==bad);
      setHeroSlides(s,live);
    });
    if('IntersectionObserver' in window)new IntersectionObserver(entries=>{
      s.inView=entries.some(e=>e.isIntersecting&&e.intersectionRatio>=.15);syncTimer(s);
    },{threshold:[0,.15]}).observe(hero);
    updatePause(s);
    return s;
  }
  function updateAllHeroTimers(){for(const s of heroStates){updatePause(s);syncTimer(s);}}
  function showHero(rootRole,slides){
    const s=heroStates.find(state=>state.role===rootRole);
    if(s&&visible(s.root))setHeroSlides(s,slides);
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
  async function refresh(){
    const role=currentRole(), version=entry;
    if(!role||document.hidden||pending||completed===version)return;
    // Wait for the first public catalogue/categories so the showcase does not delay opening.
    const controls=categoryValues(role);
    const existing=el(role==='customer'?'customerCatalog':'apPublicResults')?.querySelector('article');
    if(!controls.length&&(!existing||(role==='guest'&&el('apPublicCategoryStatus')?.textContent.startsWith('Cargando categorías'))))return;
    pending=true;completed=version;
    try{
      const selected=heroCategories(controls);
      const groups=await Promise.all((selected.length?selected:['']).map(c=>page(c,6)));
      let rows=groups.flatMap(x=>x||[]);
      const unseen=new Set(rows.filter(eligible).filter(p=>!previous.includes(p.id)).map(p=>p.id));
      if(unseen.size<6){
        const fallback=await page('',18);
        if(fallback)rows.push(...fallback);
      }
      if(version!==entry||!currentRole())return;
      heroSlides=pickHeroes(rows);
      showHero(role,heroSlides);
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
    if(role!==activeRole){activeRole=role;if(role){++entry;showHero(role,heroSlides);}
      updateAllHeroTimers();
    }
    if(role)void refresh();
  }
  for(const [root,role] of [[guest,false],[customer,true]]){
    setupHero(root,role?'customer':'guest');
    for(const b of root.querySelectorAll('.ap-premium-all'))b.addEventListener('click',()=>browse(role,''));
    const select=el(role?'customerCategory':'apPublicCategory');
    if(select)new MutationObserver(()=>{categories(root,role);syncEntry();}).observe(select,{childList:true});
    categories(root,role);
  }
  document.addEventListener('ap:catalogue-ready',()=>{categories(guest,false);categories(customer,true);syncEntry();});
  if(el('apPublicCategoryStatus'))new MutationObserver(syncEntry).observe(el('apPublicCategoryStatus'),{childList:true});
  window.apPremium={guestHome:()=>guestMode(true),guestCatalog:()=>guestMode(false)};
  const roles=new MutationObserver(syncEntry);
  for(const n of [guest,customer,el('apPublicCatalog'),el('loginSection'),el('customerSection')])if(n)roles.observe(n,{attributes:true,attributeFilter:['hidden']});
  // A PWA can be resumed rather than reloaded. Refresh once when it returns to
  // the home screen; never replace tiles while a product or checkout is open.
  let backgrounded=false;
  document.addEventListener('visibilitychange',()=>{
    updateAllHeroTimers();
    if(document.hidden){backgrounded=true;return;}
    if(backgrounded&&currentRole()&&!document.querySelector('dialog[open]')){++entry;void refresh();}
    backgrounded=false;
  });
  if(motion.addEventListener)motion.addEventListener('change',updateAllHeroTimers);else motion.addListener?.(updateAllHeroTimers);
  new MutationObserver(updateAllHeroTimers).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
  syncEntry();
})();
