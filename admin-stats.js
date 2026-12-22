'use strict';

window.apAdminStats = (() => {
  let run = 0;
  const root = document.getElementById('adminStatsView');
  if (!root) return {open(){},reset(){}};
  const find = s => root.querySelector(s);
  const date = find('[data-stats-date]');
  const period = find('[data-stats-period]');
  // Accounting reporting cutover only. Never changes stored orders or credit balances.
  const launchDay = '2026-12-22';
  const output = find('[data-stats-output]');
  const status = find('[data-stats-status]');
  const download = find('[data-stats-download]');
  const today = () => {
    const parts = new Intl.DateTimeFormat('en',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts();
    return ['year','month','day'].map(k=>parts.find(i=>i.type===k).value).join('-');
  };
  const money = n => new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:2}).format(n);
  const n = x => Number(x)||0;
  const sum = (rows, field) => rows.reduce((t,r)=>t+n(r[field]),0);
  const orderNames = {pending:'Pendientes',confirmed:'Aprobados',preparing:'En proceso de envío',shipped:'Despachados',delivered:'Entregados',cancelled:'Cancelados'};
  const cancelled = new Set(['cancelled','canceled']);
  const good = new Set(['confirmed','preparing','shipped','delivered','completed']);
  function dateBounds(day) {
    const start = new Date(day+'T00:00:00-05:00');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(+start)) throw Error('Fecha inválida');
    return [start.toISOString(),new Date(+start+86400000).toISOString()];
  }
  async function paged(make) {
    const all=[];
    for(let start=0;start<10000;start+=250) {
      const r=await make().range(start,start+249);
      if(r.error) throw r.error;
      const rows=r.data||[];
      all.push(...rows);
      if(rows.length<250) return all;
    }
    throw Error('El conjunto supera el límite del informe. No se descargaron datos parciales.');
  }
  function compute({orders,payments,requests,accounts,inventory,dues},day,salesFrom) {
    const orderCounts={}; const products=new Map();
    for(const o of orders){
      const key=o.status||'unknown'; orderCounts[key]=(orderCounts[key]||0)+1;
      if(!good.has(key))continue;
      for(const i of o.sale_items||[]){
        const id=i.product_id||i.product_name; const row=products.get(id)||{name:i.product_name||'Producto',qty:0,value:0};
        row.qty+=n(i.quantity);row.value+=n(i.subtotal);products.set(id,row);
      }
    }
    const approved=orders.filter(o=>good.has(o.status));
    const verified=sum(payments,'amount');
    const billed=sum(approved,'total');
    const requested=sum(requests,'requested_limit');
    const stock=sum(inventory.filter(i=>i.active),'stock');
    const portfolio=sum(accounts,'used_balance');
    const due=dues.reduce((t,r)=>t+Math.max(0,n(r.amount)-n(r.paid_amount)),0);
    const productRows=[...products.values()].sort((a,b)=>b.qty-a.qty||b.value-a.value||a.name.localeCompare(b.name));
    return {day,salesFrom,orderCounts,productRows,inventory,orders,payments,requests,dues,billed,verified,requested,stock,portfolio,due,
      tiles:[['Pedidos del período',orders.length],['Pedidos aprobados del período',money(billed)],['Abonos verificados del día',money(verified)],['Solicitudes del día',requests.length],['Cartera utilizada actual',money(portfolio)],['Saldo pendiente de cuotas al día de hoy',money(due)],['Unidades en inventario activo',stock]]};
  }
  function xlsx(d) {
    const xml = x => String(x ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
    const doc = x=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+x;
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const sheets=[
      ['Resumen',[['Indicador','Valor','Referencia'],['Inicio de ventas contables',launchDay,'Hora Colombia'],['Inicio del período de ventas',d.salesFrom,'Inclusive'],['Fin del período de ventas',d.day,'Inclusive'],['Pedidos',d.orders.length,d.salesFrom+' a '+d.day],['Pedidos aprobados (no caja)',d.billed,d.salesFrom+' a '+d.day],['Abonos verificados',d.verified,d.day],['Solicitudes de crédito',d.requests.length,d.day],['Cupo utilizado actual',d.portfolio,today()],['Saldo de cuotas con vencimiento hasta hoy',d.due,today()],['Unidades activas en inventario',d.stock,today()]]],
      ['Pedidos',[['Estado','Cantidad'],...Object.entries(d.orderCounts).map(([k,v])=>[orderNames[k]||k,v])]],
      ['Productos vendidos',[['Producto','Unidades','Valor COP'],...d.productRows.map(p=>[p.name,p.qty,p.value])]],
      ['Abonos verificados',[['Fecha Colombia','Valor COP'],...d.payments.map(p=>[d.day,n(p.amount)])]],
      ['Créditos y cuotas',[['Tipo','Estado','Valor COP','Fecha'],...d.requests.map(p=>['Solicitud',creditStatus(p.status),n(p.requested_limit),d.day]),...d.dues.map(p=>['Saldo cuota',p.due_date<today()?'Vencida':'Vence hoy',Math.max(0,n(p.amount)-n(p.paid_amount)),p.due_date])]],
      ['Inventario actual',[['Producto','Unidades','Estado'],...d.inventory.map(p=>[p.name,n(p.stock),p.active?'Activo':'Archivado'])]],
    ];
    const files=[
      ['[Content_Types].xml',doc('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>')],
      ['_rels/.rels',doc('<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>')],
      ['xl/workbook.xml',doc('<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+sheets.map(([name],i)=>'<sheet name="'+xml(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>')],
      ['xl/_rels/workbook.xml.rels',doc('<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>')],
      ...sheets.map(([,rows],i)=>['xl/worksheets/sheet'+(i+1)+'.xml',doc('<worksheet xmlns="'+ns+'"><cols><col min="1" max="1" width="53" customWidth="1"/><col min="2" max="4" width="21" customWidth="1"/></cols><sheetData>'+rows.map((r,j)=>'<row r="'+(j+1)+'">'+r.map((v,k)=>{
        const ref=String.fromCharCode(65+k)+(j+1);
        // Explicit inline strings cannot be evaluated as spreadsheet formulas.
        return typeof v==='number'&&Number.isFinite(v)?'<c r="'+ref+'"><v>'+xml(v)+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
      }).join('')+'</row>').join('')+'</sheetData></worksheet>')])
    ];
    return zip(files);
  }
  function zip(files) {
    const enc=new TextEncoder(), parts=[], central=[];
    const table=new Uint32Array(256);
    for(let i=0;i<256;i++){let c=i;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;table[i]=c;}
    const u=(v,p,x)=>v.setUint16(p,x,true), l=(v,p,x)=>v.setUint32(p,x,true);
    let offset=0,centralSize=0;
    for(const [path,body] of files){
      const name=enc.encode(path), data=enc.encode(body);
      let crc=0xffffffff;
      for(const b of data)crc=table[(crc^b)&255]^(crc>>>8);
      crc=(crc^0xffffffff)>>>0;
      const h=new DataView(new ArrayBuffer(30));l(h,0,0x04034b50);u(h,4,20);u(h,6,0x0800);u(h,12,33);l(h,14,crc);l(h,18,data.length);l(h,22,data.length);u(h,26,name.length);
      const c=new DataView(new ArrayBuffer(46));l(c,0,0x02014b50);u(c,4,20);u(c,6,20);u(c,8,0x0800);u(c,14,33);l(c,16,crc);l(c,20,data.length);l(c,24,data.length);u(c,28,name.length);l(c,42,offset);
      parts.push(h.buffer,name,data);central.push(c.buffer,name);
      offset+=30+name.length+data.length;centralSize+=46+name.length;
    }
    const end=new DataView(new ArrayBuffer(22));l(end,0,0x06054b50);u(end,8,files.length);u(end,10,files.length);l(end,12,centralSize);l(end,16,offset);
    return new Blob([...parts,...central,end.buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }
  function creditStatus(x) {return ({pending:'Pendiente',approved:'Aprobada',correction_required:'Por corregir',rejected:'Rechazada',cancelled:'Cancelada'})[x]||x||'Sin estado';}
  function section(title,rows,blank) {
    const box=document.createElement('section');box.className='customer-detail-section ap-stats-card';
    const h=document.createElement('h3');h.textContent=title;box.append(h);
    if(!rows.length){const p=document.createElement('p');p.className='muted';p.textContent=blank;box.append(p);}
    for(const [label,val] of rows){const row=document.createElement('p');row.className='ap-stats-row';const a=document.createElement('span');const b=document.createElement('strong');a.textContent=label;b.textContent=val;row.append(a,b);box.append(row);}
    return box;
  }
  function render(d) {
    const statuses=Object.entries(d.orderCounts).map(([k,v])=>[orderNames[k]||k,v]);
    output.replaceChildren(
      section('Indicadores',d.tiles),
      section('Pedidos por estado',statuses,'No hay pedidos registrados en este período.'),
      section('Productos más vendidos',d.productRows.slice(0,8).map(p=>[p.name,p.qty+' u. · '+money(p.value)]),'No hay productos de pedidos aprobados en este período.'),
      section('Inventario con poco stock',d.inventory.filter(p=>p.active&&n(p.stock)<=3).sort((a,b)=>n(a.stock)-n(b.stock)).slice(0,8).map(p=>[p.name,n(p.stock)+' u.']),'No hay productos activos con 3 unidades o menos.'));
  }
  let snapshot = null;
  const isVisible=()=>!root.hidden&&!document.getElementById('adminSection')?.hidden;
  async function open(){
    if(!isVisible()) return;
    const now=today();
    date.min=launchDay;date.max=now;
    if(!date.value||date.value<launchDay||date.value>now) date.value=now;
    const token=++run, day=date.value;
    const salesFrom=period?.value==='daily'?day:launchDay;
    snapshot=null;download.disabled=true;output.replaceChildren();status.textContent='Consultando estadísticas…';
    try {
      const allowed=await supabaseClient.rpc('is_admin');
      if(allowed.error||allowed.data!==true||token!==run||!isVisible())throw Error('No autorizado');
      if(day<launchDay)throw Error('Fecha anterior al lanzamiento');
      const [start,end]=dateBounds(day);
      const [salesStart]=dateBounds(salesFrom);
      const dayQuery=(table,fields,col,from=start)=>()=>supabaseClient.from(table).select(fields).gte(col,from).lt(col,end).order('id',{ascending:true});
      const [orders,payments,requests,accounts,dues,products]=await Promise.all([
        paged(dayQuery('sales','id,total,status,sale_items!sale_items_sale_id_fkey(product_id,product_name,quantity,subtotal)','sale_date',salesStart)),
        paged(dayQuery('payments','id,amount','payment_date')),
        paged(dayQuery('credit_applications','id,requested_limit,status','created_at')),
        paged(()=>supabaseClient.from('credit_accounts').select('id,used_balance').order('id',{ascending:true})),
        paged(()=>supabaseClient.from('installments').select('id,amount,paid_amount,due_date,status,credits(status)').lte('due_date',today()).neq('status','paid').order('id',{ascending:true})),
        paged(()=>supabaseClient.rpc('admin_obtener_productos').order('id',{ascending:true}))
      ]);
      if(token!==run||!isVisible())return;
      const collectible=dues.filter(row=>row.credits&&!cancelled.has(row.status)&&
        !cancelled.has(row.credits.status)&&n(row.amount)>n(row.paid_amount));
      snapshot=compute({orders,payments,requests,accounts,inventory:products,dues:collectible},day,salesFrom);
      render(snapshot);download.disabled=false;status.textContent='';
    } catch(err){
      if(token!==run||!isVisible()) return;
      status.textContent=err?.message?.startsWith('El conjunto supera')?err.message:'No se pudieron cargar las estadísticas. Actualiza e inténtalo de nuevo.';
    }
  }
  function reset(){run++;snapshot=null;download.disabled=true;output.replaceChildren();status.textContent='';}
  find('[data-stats-refresh]').addEventListener('click',open);
  date.addEventListener('change',open);
  period?.addEventListener('change',open);
  download.addEventListener('click',async ()=>{
    const token=run, current=snapshot;
    if(!current||!isVisible())return;
    const a=await supabaseClient.rpc('is_admin');
    if(a.error||a.data!==true||token!==run||!isVisible())return;
    const url=URL.createObjectURL(xlsx(current));
    const link=document.createElement('a');link.href=url;link.download='AP-ACCESORIOS-'+(current.salesFrom===current.day?current.day:current.salesFrom+'-a-'+current.day)+'.xlsx';
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  return {open,reset};
})();
