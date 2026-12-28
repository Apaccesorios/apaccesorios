(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const guest=el('apPremiumGuest'), customer=el('apPremiumCustomer');
  if(!guest||!customer)return;
  const ids=['b636c3a7-195f-4763-9bdf-966ced4009ea','0f68255b-7feb-4836-b3a2-ac8028483a24','3b7cf131-8451-4161-ae45-69b12a5932d8','06c8728a-a9b1-4488-b3f9-6a3fc3cc1609','08d532ba-eea5-433c-ab6f-d5c591352a42','3bf9bbd6-080a-443c-baf0-3c03ba028f9a'];
  const format=new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0,maximumFractionDigits:2});
  const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
  const visible=n=>n&&!n.closest('[hidden]');
  const clean=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const safePhoto=value=>{
    try {const u=new URL(value);return u.protocol==='https:'&&u.origin===new URL(SUPABASE_URL).origin&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/storage\/v1\/object\/public\/productos\/[\w-]{1,151}\.(jpe?g|png|webp)$/i.test(u.pathname)?u.href:null;}catch{return null;}
  };
  let cached=[], last=0, pending=false;
  function guestMode(home){
    guest.hidden=!home;
    el('apPremiumGuestHome')?.toggleAttribute('aria-current',home);
    el('apPublicCatalogTab')?.toggleAttribute('aria-current',!home);
    if(home)el('apPremiumGuestHome')?.setAttribute('aria-current','page');
    else el('apPublicCatalogTab')?.setAttribute('aria-current','page');
    if(home)void refresh();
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
    const hero=root.querySelector('.ap-premium-hero-visual img'), primary=rows.find(p=>p.id===ids[0]);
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
  async function refresh(){
    if(!visible(guest)&&!visible(customer))return;
    if(pending||Date.now()-last<60000)return;
    pending=true;
    try{
      const {data,error}=await supabaseClient.rpc('ap_public_catalogue',{p_ids:ids});
      if(error||!Array.isArray(data))throw Error('catalogue');
      cached=ids.map(id=>data.find(p=>p?.id===id)).filter(p=>p&&p.available!==false&&typeof p.name==='string'&&Number(p.sale_price)>0&&Number.isFinite(Number(p.sale_price))&&safePhoto(p.image_url));
      last=Date.now();
    }catch{cached=[];last=0;}
    finally{pending=false;draw(guest,cached);draw(customer,cached);}
  }
  for(const [root,role] of [[guest,false],[customer,true]]){
    for(const b of root.querySelectorAll('.ap-premium-explore,.ap-premium-all'))b.addEventListener('click',()=>browse(role,''));
    const select=el(role?'customerCategory':'apPublicCategory');
    if(select)new MutationObserver(()=>categories(root,role)).observe(select,{childList:true});
    categories(root,role);
  }
  document.addEventListener('ap:catalogue-ready',()=>{categories(guest,false);categories(customer,true);void refresh();});
  window.apPremium={guestHome:()=>guestMode(true),guestCatalog:()=>guestMode(false)};
  const roles=new MutationObserver(()=>{if(visible(guest)||visible(customer))void refresh();});
  for(const n of [guest,customer,el('apPublicCatalog'),el('loginSection'),el('customerSection')])if(n)roles.observe(n,{attributes:true,attributeFilter:['hidden']});
  if(visible(guest)||visible(customer))void refresh();
})();
