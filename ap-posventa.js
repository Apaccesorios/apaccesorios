(()=> {
  'use strict';
  const db=()=>typeof supabaseClient==='undefined'?null:supabaseClient;
  const issues={different:'Recibí un producto distinto',incomplete:'Faltó un producto',damaged:'Llegó roto o en mal estado',aroma:'El aroma no era el esperado',function:'El dispositivo no funciona bien',other:'Otra novedad'};
  const states={received:'Recibido',review:'En revisión',resolved:'Resuelto'};
  const owner=()=>document.getElementById('customerSection');
  const admin=()=>document.getElementById('adminSection');
  const e=(tag,text='')=>{const v=document.createElement(tag);v.textContent=text;return v;};
  const button=(text,fn,active=false)=>{const b=e('button',text);b.type='button';b.className=active?'primary-btn':'secondary-btn';if(fn)b.addEventListener('click',fn);return b;};
  const label=(text,field)=>{const l=e('label',text);l.append(field);return l;};
  const space=(...children)=>{const n=e('div');n.className='ap-post-controls';n.append(...children);return n;};
  const has=(value,key)=>Object.hasOwn(value,key);
  const dt=new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'});
  const deadline=order=>Date.parse(order.delivered_at||'')+72*60*60*1000;
  let dialog,host,status,heading,close,epoch=0,busy=false,source,mode;
  async function rpc(name,args){const r=await db().rpc(name,args);if(r.error)throw r.error;return r.data;}
  const front=token=>dialog?.open&&token===epoch&&!!(mode==='admin'?admin():owner())&&!(mode==='admin'?admin():owner()).hidden;
  function reset(){
    ++epoch;busy=false;
    if(dialog?.open)dialog.close();
    host?.replaceChildren();
    if(status)status.textContent='';
  }
  function init(){
    if(dialog)return;
    dialog=e('dialog');dialog.className='ap-post-dialog';dialog.setAttribute('aria-labelledby','apPostTitle');
    heading=e('h2');heading.id='apPostTitle';heading.tabIndex=-1;
    close=button('Cerrar',()=>{if(!busy)reset();});
    const header=e('header');header.append(heading,close);
    status=e('p');status.setAttribute('role','status');status.className='muted';
    host=e('div');host.className='ap-post-content';
    dialog.append(header,status,host);document.body.append(dialog);
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)reset();});
    const guard=()=>{if(dialog.open&&(mode==='admin'?admin():owner())?.hidden)reset();};
    const m=new MutationObserver(guard);[owner(),admin()].filter(Boolean).forEach(n=>m.observe(n,{attributes:true,attributeFilter:['hidden']}));
    dialog.addEventListener('close',()=>{
      if(dialog.open||!source?.isConnected||source.closest('[hidden]'))return;
      if(document.documentElement.dataset.apInput==='pointer'){
        if(document.activeElement===source)source.blur();
      }else source.focus({preventScroll:true});
    });
  }
  function open(title,from,kind){
    init();reset();source=from;mode=kind;heading.textContent=title;close.disabled=false;
    dialog.showModal();heading.focus({preventScroll:true});return epoch;
  }
  function lock(flag,controls=[]){busy=flag;close.disabled=flag;for(const n of controls)n.disabled=flag;}
  function failure(token,text,again){
    if(!front(token))return;
    status.textContent=text;
    host.replaceChildren(button('Reintentar',again));
  }
  function datum(row,withBody=true){
    const card=e('section');card.className='ap-post-case';
    const issue=has(issues,row.issue)?issues[row.issue]:'Novedad del pedido';
    const state=has(states,row.state)?states[row.state]:'Estado pendiente';
    card.append(e('h3',issue),e('p','Estado: '+state));
    if(row.product_name)card.append(e('p','Producto: '+row.product_name));
    if(withBody)card.append(e('p',row.body||''));
    if(row.reply)card.append(e('strong','Respuesta de AP Accesorios'),e('p',row.reply));
    if(row.updated_at){const date=new Date(row.updated_at);if(Number.isFinite(+date))card.append(e('p','Actualizado: '+new Intl.DateTimeFormat('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}).format(date)));}
    return card;
  }
  function isCase(row,sale){return !!row&&row.sale_id===sale&&has(states,row.state)&&typeof row.id==='string';}
  function customerContent(row){
    const card=datum(row);
    if(row.photo_path)card.append(e('p','Foto adjunta al caso.'));
    host.replaceChildren(card);
  }
  async function customer(order,from,token){
    if(token==null)token=open('Seguimiento posventa · #'+order.id.slice(0,8),from,'customer');
    status.textContent='Consultando el pedido…';host.replaceChildren();
    try{
      const rows=await rpc('ap_posventa_mios');
      if(!front(token))return;
      if(!Array.isArray(rows))throw Error('invalid');
      status.textContent='';
      const row=rows.find(item=>isCase(item,order.id));
      if(row){customerContent(row);return;}
      const until=deadline(order);
      if(!Number.isFinite(until)||Date.now()>until){
        host.replaceChildren(e('p','El seguimiento rápido está disponible durante los tres primeros días desde que confirmas la entrega. Si necesitas ayuda con el pedido, escríbenos por Ayuda AP.'),button('Abrir Ayuda AP',()=>{reset();window.apSupport?.openCustomer();}));
      }else formFor(order,token);
    }catch{failure(token,'No pudimos consultar el seguimiento. No se creó ningún caso nuevo.',()=>void customer(order,from,token));}
  }
  function formFor(order,token){
    const f=e('form');f.className='ap-post-form';
    const intro=e('p','Cuéntanos qué pasó con el pedido. Solo tú y el equipo de AP Accesorios pueden ver este caso.');
    const lines=(Array.isArray(order.sale_items)?order.sale_items:[]).filter(p=>typeof p?.id==='string');
    const item=e('select');item.append(new Option('Todo el pedido',''));
    lines.forEach(p=>item.append(new Option(p.product_name||'Producto',p.id)));
    if(lines.length===1)item.value=lines[0].id;
    const issue=e('select');issue.required=true;issue.append(new Option('Selecciona el motivo',''));
    Object.entries(issues).forEach(([value,title])=>issue.append(new Option(title,value)));
    const body=e('textarea');body.rows=4;body.required=true;body.minLength=10;body.maxLength=500;
    const photo=e('input');photo.type='file';photo.accept='image/*';
    const here=e('p');here.className='muted';here.setAttribute('role','status');
    const send=button('Enviar novedad',null,true);send.type='submit';
    const fields=[item,issue,body,photo,send];
    f.append(intro,e('p','Plazo de seguimiento rápido: '+dt.format(deadline(order))+' · Para otras consultas, tienes Ayuda AP.'),label('Producto',item),label('¿Qué pasó?',issue),e('small','Perfumes: aroma o frasco. Tecnología: encendido, audio, conexión o carga.'),label('Cuéntanos qué pasó (10 a 500 caracteres)',body),label('Adjuntar una foto (opcional)',photo),e('small','JPG, PNG o WebP, máximo 5 MB. No adjuntes documentos de identidad ni datos bancarios.'),here,space(send));
    let cached=null;
    photo.addEventListener('change',()=>{cached=null;});
    f.addEventListener('submit',async event=>{
      event.preventDefault();
      if(busy||!front(token)||!f.reportValidity())return;
      const details=body.value.trim();
      if(details.length<10){here.textContent='Escribe al menos 10 caracteres.';return;}
      const input={p_sale_id:order.id,p_item_id:item.value||null,p_issue:issue.value,p_body:details,p_photo_path:null};
      lock(true,fields);here.textContent='Guardando tu caso…';
      try{
        const file=photo.files?.[0];
        if(file){
          if(!cached||cached.file!==file){
            let prepared;
            try{prepared=await window.apPurchaseProof.prepare(file);}catch(error){if(front(token))here.textContent=error.message;return;}
            const user=await db().auth.getUser();
            if(!front(token))return;
            const uid=user.data?.user?.id;if(user.error||!uid)throw Error('session');
            cached={file,image:prepared.image,path:uid+'/'+order.id+'/'+crypto.randomUUID()+'.'+prepared.extension,saved:false};
          }
          if(!cached.saved){
            here.textContent='Adjuntando la foto…';
            const out=await db().storage.from('ap_posventa_fotos').upload(cached.path,cached.image,{upsert:false,contentType:cached.image.type,cacheControl:'0'});
            if(!front(token))return;
            if(out.error&&!['409','Duplicate','ResourceAlreadyExists','KeyAlreadyExists'].includes(String(out.error.statusCode||out.error.code||'')))throw Error('upload');
            cached.saved=true;
          }
          input.p_photo_path=cached.path;
        }
        const row=await rpc('ap_posventa_crear',input);
        if(!front(token))return;
        if(!isCase(row,order.id))throw Error('unconfirmed');
        status.textContent='Ya recibimos tu caso. Puedes consultar nuestra respuesta desde este mismo pedido.';
        customerContent(row);
      }catch{if(front(token))here.textContent='No pudimos confirmar el envío. Reintenta sin cambiar la foto o vuelve a abrir el pedido para ver el estado.';}
      finally{if(front(token))lock(false,fields);}
    });
    host.replaceChildren(f);
  }
  async function attachPhoto(card,row,token){
    const photoStatus=e('p');photoStatus.className='muted';photoStatus.setAttribute('role','status');
    const view=button('Ver foto adjunta',async()=>{
      if(!front(token)||!card.isConnected)return;
      view.disabled=true;photoStatus.textContent='Abriendo foto…';
      try{
        const {data,error}=await db().storage.from('ap_posventa_fotos').download(row.photo_path);
        if(!front(token)||!card.isConnected)return;
        if(error||!data||!['image/jpeg','image/png','image/webp'].includes(data.type))throw Error('photo');
        const photo=e('img');photo.alt='Evidencia adjunta al caso';const url=URL.createObjectURL(data);
        photo.onload=photo.onerror=()=>URL.revokeObjectURL(url);
        photo.src=url;
        view.replaceWith(photo);photoStatus.textContent='';
      }catch{if(front(token)&&card.isConnected){photoStatus.textContent='No pudimos abrir la foto. Intenta de nuevo.';view.disabled=false;}}
    });
    card.append(view,photoStatus);
  }
  function adminCase(row,token,moveResolved){
    const content=e('article');content.className='ap-post-card';
    const reference=e('strong','Pedido #'+row.sale_id.slice(0,8));
    const card=datum(row);content.append(reference,card);if(row.photo_path)void attachPhoto(card,row,token);
    if(row.state==='resolved')return content;
    const f=e('form');f.className='ap-post-form';
    const reply=e('textarea');reply.rows=3;reply.maxLength=500;reply.value=row.reply||'';
    const field=label(row.state==='review'?'Respuesta para el cliente (obligatoria para resolver)':'Respuesta para el cliente (opcional)',reply);
    const send=button(row.state==='received'?'Pasar a revisión':'Resolver caso',null,true);send.type='submit';
    const here=e('p');here.className='muted';here.setAttribute('role','status');
    f.append(field,here,space(send));content.append(f);
    f.addEventListener('submit',async event=>{
      event.preventDefault();
      if(busy||!front(token))return;
      const text=reply.value.trim();
      const next=row.state==='received'?'review':'resolved';
      if(next==='resolved'&&text.length<3){here.textContent='Escribe una respuesta antes de marcar el caso como resuelto.';return;}
      if(text.length>0&&text.length<3){here.textContent='Escribe al menos 3 caracteres o deja la respuesta vacía.';return;}
      lock(true,[send,reply]);here.textContent='Guardando…';
      try{
        const fresh=await rpc('ap_posventa_admin_responder',{p_case_id:row.id,p_state:next,p_reply:text||null});
        if(!front(token))return;
        if(!isCase(fresh,row.sale_id)||fresh.id!==row.id||fresh.state!==next)throw Error('unconfirmed');
        const replacement=adminCase({...row,...fresh},token,moveResolved);
        if(next==='resolved'){
          moveResolved(content,replacement);
          status.textContent='Caso resuelto.';
        }else{
          content.replaceWith(replacement);
          status.textContent='Caso actualizado. El cliente ya puede ver el estado.';
          replacement.querySelector('button')?.focus({preventScroll:true});
        }
      }catch{if(front(token))here.textContent='No pudimos confirmar el cambio. Actualiza la bandeja antes de reintentar.';}
      finally{if(front(token))lock(false,[send,reply]);}
    });
    return content;
  }
  async function adminList(token){
    status.textContent='Consultando casos…';host.replaceChildren();
    const refresh=()=>{if(front(token)&&!busy)void adminList(token);};
    try{
      const rows=await rpc('ap_posventa_admin_listar');
      if(!front(token))return;
      if(!Array.isArray(rows))throw Error('invalid');
      const valid=rows.filter(row=>typeof row?.sale_id==='string'&&isCase(row,row.sale_id));
      const pending=valid.filter(row=>row.state!=='resolved');
      const closed=valid.filter(row=>row.state==='resolved');
      status.textContent='';
      const queue=e('div'), history=e('details');
      const summary=e('summary');
      const archived=e('div'), noClosed=e('p','Aún no hay casos resueltos.');
      const noPending=e('p','No hay casos pendientes.');
      queue.className=archived.className='ap-post-group';
      history.append(summary,archived);
      let closedCount=closed.length;
      const updateCounts=()=>{
        summary.textContent='Casos resueltos ('+closedCount+')';
        if(closedCount===0)archived.append(noClosed);else noClosed.remove();
        if(!queue.querySelector('article'))queue.append(noPending);else noPending.remove();
      };
      const moveResolved=(current,replacement)=>{
        current.remove();
        archived.prepend(replacement);
        ++closedCount;
        updateCounts();
        summary.focus({preventScroll:true});
      };
      queue.append(...pending.map(row=>adminCase(row,token,moveResolved)));
      archived.append(...closed.map(row=>adminCase(row,token,moveResolved)));
      updateCounts();
      host.replaceChildren(space(button('Actualizar bandeja',refresh)),e('h3','Por atender'),queue,history);
    }catch{failure(token,'No pudimos cargar la bandeja.',refresh);}
  }
  function mount(card,order){
    if(!db()||order?.status!=='delivered'||typeof order.id!=='string')return;
    const b=button('Seguimiento posventa',()=>void customer(order,b));
    b.classList.add('ap-post-entry');card.append(b);
  }
  document.getElementById('apAdminPosventa')?.addEventListener('click',event=>{
    openAdmin(event.currentTarget);
  });
  function openAdmin(from){
    if(db()&&!admin()?.hidden)void adminList(open('Seguimiento posventa',from,'admin'));
  }
  window.apPosventa={mount,reset,openAdmin};
})();
