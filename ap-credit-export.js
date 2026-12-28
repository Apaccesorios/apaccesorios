(() => {
  'use strict';
  const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const finance=x=>x===null||x===undefined||x===''?null:Number.isFinite(Number(x))?Number(x):null;
  const value=(n,t=2)=>({n:finance(n),t});
  const excelDay=(s)=>/^\d{4}-\d{2}-\d{2}$/.test(s??'')?Date.parse(s+'T00:00:00Z')/86400000+25569:null;
  const xml=x=>String(x??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu,'')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const doc=x=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+x;
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
  const styles=doc('<styleSheet xmlns="'+ns+'"><numFmts count="3">'+
    '<numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy hh:mm"/>'+
    '</numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>'+
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF322517"/><bgColor indexed="64"/></patternFill></fill></fills>'+
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'+
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'+
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'+
    '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  function column(i){
    let out='';for(let k=i+1;k>0;k=Math.floor((k-1)/26))out=String.fromCharCode(65+(k-1)%26)+out;
    return out;
  }
  function cell(v,row,col){
    const ref=column(col)+row;
    if(v===null||v===undefined||v==='')return '';
    if(typeof v==='object'){
      if(v.n===null)return '';
      if(!Number.isFinite(v.n))throw Error('Valor no válido');
      return '<c r="'+ref+'" s="'+v.t+'"><v>'+v.n+'</v></c>';
    }
    if(typeof v==='number'){if(!Number.isFinite(v))throw Error('Valor no válido');return '<c r="'+ref+'"><v>'+v+'</v></c>';}
    // Store names and every other string explicitly as text, never formulas.
    return '<c r="'+ref+'"'+(row===1?' s="1"':'')+' t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
  }
  function sheet(rows,widths,filter){
    if(rows.length>1048576)throw Error('El informe supera el límite de filas de Excel.');
    const last=column(widths.length-1)+rows.length;
    return doc('<worksheet xmlns="'+ns+'"><dimension ref="A1:'+last+'"/>'+
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'+
      '<cols>'+widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('')+'</cols>'+
      '<sheetData>'+rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>cell(v,i+1,j)).join('')+'</row>').join('')+
      '</sheetData>'+(filter?'<autoFilter ref="A1:'+last+'"/>':'')+'</worksheet>');
  }

  // The existing admin-only RPC is the authoritative snapshot of unpaid installments.
  // Do not combine pending installments with the used credit limit; that double counts debt.
  // Requests and unused credit limits do not enter the collection report.
  function collectDebts(d){
    if(!Array.isArray(d?.installments)||!Array.isArray(d.clients)||!d.summary
      ||!Number.isFinite(excelDay(d.local_day)))throw Error('El informe llegó incompleto.');
    const customers=new Map(),seen=new Set();
    function add(a,b){
      if(!Number.isSafeInteger(a+b))throw Error('Valor no válido');
      return a+b;
    }
    for(const i of d.installments){
      const outstanding=finance(i.outstanding);
      if(outstanding===null)throw Error('Saldo no válido');
      if(outstanding<=0)continue;
      if(!i.id||!i.customer_id||seen.has(i.id))throw Error('Cuota no válida');
      seen.add(i.id);
      const cents=Math.round(outstanding*100);
      if(!Number.isSafeInteger(cents)||cents<=0)throw Error('Saldo no válido');
      const due=Number.isFinite(excelDay(i.due_date))?i.due_date:null;
      const key=due||'';
      let person=customers.get(i.customer_id);
      if(!person){
        person={id:i.customer_id,name:i.customer_name||'Cliente sin nombre',
          outstanding:0,overdue:0,count:0,firstDue:null,dates:new Map()};
        customers.set(i.customer_id,person);
      }
      person.outstanding=add(person.outstanding,cents);
      person.count++;
      if(due&&due<d.local_day)person.overdue=add(person.overdue,cents);
      if(due&&(!person.firstDue||due<person.firstDue))person.firstDue=due;
      let date=person.dates.get(key);
      if(!date){date={person,due,amount:0,count:0};person.dates.set(key,date);}
      date.amount=add(date.amount,cents);
      date.count++;
    }
    // The RPC also exposes subtotals from the same snapshot. Reconcile before
    // downloading: a positive recorded used balance without quotas is not zero
    // debt, and mismatched ledgers cannot safely identify the real amount due.
    function mismatch(){
      const error=Error('Saldos y cuotas no coinciden');
      error.code='AP_CREDIT_RECONCILIATION';throw error;
    }
    function centsOf(n){
      const amount=finance(n);
      if(amount===null)return null;
      const cents=Math.round(amount*100);
      if(amount<0||!Number.isSafeInteger(cents))mismatch();
      return cents;
    }
    const checked=new Set();
    let total=0,overdueTotal=0;
    for(const c of d.clients){
      if(!c.customer_id||checked.has(c.customer_id))mismatch();
      checked.add(c.customer_id);
      const person=customers.get(c.customer_id);
      const outstanding=person?.outstanding||0, overdue=person?.overdue||0;
      if(centsOf(c.outstanding)!==outstanding||centsOf(c.overdue)!==overdue
        ||finance(c.pending_count)!==(person?.count||0))mismatch();
      const used=centsOf(c.used_balance);
      if(used!==null&&used!==outstanding)mismatch();
      total=add(total,outstanding);overdueTotal=add(overdueTotal,overdue);
    }
    if([...customers.keys()].some(id=>!checked.has(id))
      ||centsOf(d.summary.outstanding)!==total||centsOf(d.summary.overdue)!==overdueTotal)mismatch();
    const dateKey=day=>day||'9999-12-31';
    const people=[...customers.values()].sort((a,b)=>dateKey(a.firstDue).localeCompare(dateKey(b.firstDue))
      ||a.name.localeCompare(b.name,'es-CO')||a.id.localeCompare(b.id));
    const dates=people.flatMap(p=>[...p.dates.values()]).sort((a,b)=>dateKey(a.due).localeCompare(dateKey(b.due))
      ||a.person.name.localeCompare(b.person.name,'es-CO')||a.person.id.localeCompare(b.person.id));
    return {people,dates};
  }
  async function getContacts(people,current){
    const contacts=new Map();
    // Fetch only collection contact fields for customers who actually owe a balance.
    // The admin-only export has already succeeded; the customers table also enforces RLS.
    for(let start=0;start<people.length;start+=100){
      if(!current())return null;
      const ids=people.slice(start,start+100).map(p=>p.id);
      const {data,error}=await supabaseClient.from('customers').select('id,phone,address,barrio,city').in('id',ids);
      if(!current())return null;
      if(error)throw error;
      if(!Array.isArray(data))throw Error('No se pudieron verificar los contactos.');
      const allowed=new Set(ids);
      for(const row of data){
        if(allowed.has(row.id))contacts.set(row.id,row);
      }
      if(ids.some(id=>!contacts.has(id)))throw Error('No se pudieron verificar todos los contactos.');
    }
    return contacts;
  }
  function build(d,debts,contacts){
    const phone=p=>String(contacts.get(p.id)?.phone??'').trim()||'Sin dato';
    const address=p=>['address','barrio','city'].map(k=>String(contacts.get(p.id)?.[k]??'').trim())
      .filter(Boolean).join(', ')||'Sin dato';
    const pesos=cents=>value(cents/100);
    const clients=[['Cliente','Teléfono','Dirección','Saldo pendiente (COP)','Saldo vencido (COP)','Primera fecha pendiente','Cuotas pendientes'],
      ...debts.people.map(p=>[p.name,phone(p),address(p),pesos(p.outstanding),pesos(p.overdue),value(excelDay(p.firstDue),3),p.count])];
    const installments=[['Cliente','Teléfono','Dirección','Fecha de vencimiento','Saldo a pagar (COP)','Cuotas','Estado'],
      ...debts.dates.map(i=>[i.person.name,phone(i.person),address(i.person),value(excelDay(i.due),3),pesos(i.amount),i.count,
        !i.due?'Sin fecha':i.due<d.local_day?'Vencida':i.due===d.local_day?'Vence hoy':'Pendiente'])];
    const tabs=[
      ['Cartera',clients,[32,20,54,26,26,24,20],true],
      ['Vencimientos',installments,[32,20,54,24,25,13,19],true]
    ];
    const files=[
      ['[Content_Types].xml',doc('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+tabs.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>')],
      ['_rels/.rels',doc('<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>')],
      ['xl/workbook.xml',doc('<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+tabs.map(([name],i)=>'<sheet name="'+xml(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>')],
      ['xl/_rels/workbook.xml.rels',doc('<Relationships xmlns="'+pkg+'">'+tabs.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(tabs.length+1)+'" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>')],
      ['xl/styles.xml',styles],
      ...tabs.map(([,rows,widths,filter],i)=>['xl/worksheets/sheet'+(i+1)+'.xml',sheet(rows,widths,filter)])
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

  const admin=document.getElementById('adminSection');
  const view=document.getElementById('adminCreditsView');
  const button=document.getElementById('apCreditExportBtn');
  const status=document.getElementById('apCreditExportStatus');
  const again=document.getElementById('apCreditExportAgain');
  if(!admin||!view||!button||!status||!again)return;
  const visible=()=>!admin.hidden&&!view.hidden;
  let run=0, downloadUrl=null;
  function clearFile(){
    if(downloadUrl)URL.revokeObjectURL(downloadUrl);
    downloadUrl=null;again.hidden=true;again.removeAttribute('href');
  }
  const observer=new MutationObserver(()=>{
    if(visible())return;
    run++;button.disabled=false;clearFile();status.textContent='';
  });
  for(const section of [admin,view])observer.observe(section,{attributes:true,attributeFilter:['hidden']});
  button.addEventListener('click',async()=>{
    if(!visible()||button.disabled)return;
    const token=++run;
    clearFile();button.disabled=true;status.textContent='Consultando datos actualizados…';
    try{
      const {data,error}=await supabaseClient.rpc('ap_admin_credit_export');
      if(token!==run||!visible())return;
      if(error)throw error;
      const debts=collectDebts(data);
      const contacts=await getContacts(debts.people,()=>token===run&&visible());
      if(token!==run||!visible()||contacts===null)return;
      downloadUrl=URL.createObjectURL(build(data,debts,contacts));
      again.href=downloadUrl;
      again.download='AP-Accesorios-Creditos-'+data.local_day+'.xlsx';
      again.hidden=false;
      again.click();
      status.textContent=(debts.people.length?'':'No hay créditos con saldo pendiente. ')+
        'Excel listo. Si no se descargó, toca «Volver a descargar».';
    }catch(error){
      if(token===run&&visible())status.textContent=error?.code==='42501'?'Solo un administrador puede descargar este informe.':
        error?.code==='AP_CREDIT_RECONCILIATION'?'No se pudo generar la cartera: los saldos de crédito no coinciden con las cuotas registradas. Revisa Créditos. No se descargaron datos parciales.':
        'No se pudo generar el Excel actualizado. No se descargaron datos parciales. Reintenta.';
    }finally{if(token===run&&visible())button.disabled=false;}
  });
})();
