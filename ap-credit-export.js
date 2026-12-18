(() => {
  'use strict';
  const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const finance=x=>x===null||x===undefined||x===''?null:Number.isFinite(Number(x))?Number(x):null;
  const value=(n,t=2)=>({n:finance(n),t});
  const sqlStatus=x=>({
    pending:'Pendiente',approved:'Aprobada',correction_required:'Por corregir',rejected:'Rechazada',
    cancelled:'Cancelada',canceled:'Cancelada',active:'Activa',suspended:'Suspendida'
  })[x]||x||'';
  const colombia=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const excelDay=(s)=>/^\d{4}-\d{2}-\d{2}$/.test(s??'')?Date.parse(s+'T00:00:00Z')/86400000+25569:null;
  const excelTime=(s)=>{
    const d=new Date(s??'');if(!Number.isFinite(+d))return null;
    const p=Object.fromEntries(colombia.formatToParts(d).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
    return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)/86400000+25569;
  };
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

  function build(d){
    if(!d?.summary||!Array.isArray(d.clients)||!Array.isArray(d.applications)||!Array.isArray(d.installments)
      ||!Number.isFinite(excelTime(d.cutoff))||!Number.isFinite(excelDay(d.local_day)))throw Error('El informe llegó incompleto.');
    const s=d.summary;
    const summary=[
      ['Indicador','Valor','Cómo leerlo'],
      ['Corte · hora de Colombia',value(excelTime(d.cutoff),4),'Datos consultados al descargar. Valores en pesos colombianos (COP).'],
      ['Clientes incluidos',s.customers,'Clientes con solicitud, cuenta de crédito o crédito registrado.'],
      ['Clientes que han solicitado crédito',s.applicants,'Cada persona se cuenta una sola vez.'],
      ['Clientes con última solicitud por resolver',s.pending_applicants,'Incluye pendientes y solicitudes por corregir.'],
      ['Solicitudes registradas',d.applications.length,'Historial completo, no solo las solicitudes aprobadas.'],
      ['Cuentas activas',s.active_accounts,'Según el estado actual del sistema.'],
      ['Cuentas activas con cupo sin uso actual',s.active_without_use,'Tienen cupo aprobado vigente y utilizado de $0 al corte. Pueden haberlo usado antes.'],
      ['Clientes con cupo utilizado',s.with_use,'Saldo utilizado mayor a $0, sin importar el estado de la cuenta.'],
      ['Cupo aprobado en cuentas activas (COP)',value(s.active_limit),'Límite vigente de las cuentas activas, no dinero cobrado ni desembolsado.'],
      ['Cupo utilizado total (COP)',value(s.used),'Incluye cuentas no activas con saldo.'],
      ['Cupo disponible en cuentas activas (COP)',value(s.active_available),'Saldo disponible registrado por el sistema en cuentas activas.'],
      ['Saldo pendiente en cuotas (COP)',value(s.outstanding),'Cuotas por pagar, sin canceladas ni pagadas. No se suma al cupo utilizado.'],
      ['De ese saldo: cuotas vencidas (COP)',value(s.overdue),'Vencen antes de hoy en Colombia. Las de hoy no se cuentan como vencidas.'],
      ['Abonos verificados acumulados (COP)',value(s.verified),'Acumulado del sistema por cuenta, no recaudo del día.'],
      ['Celdas en blanco','','Sin dato o sin cuenta. No equivalen a cero.'],
    ];
    const clients=[['Cliente','ID cliente','Última solicitud','Fecha última solicitud (Colombia)','Monto solicitado (COP)','Estado de cuenta','Cupo aprobado (COP)','Cupo utilizado (COP)','Cupo disponible (COP)','Uso al corte','Abonos verificados acumulados (COP)','Cuotas por pagar','Saldo cuotas (COP)','Vencido (COP)','Próximo vencimiento sin vencer'],
      ...d.clients.map(c=>[c.customer_name,c.customer_id,sqlStatus(c.latest_status),value(excelTime(c.latest_requested_at),4),
      value(c.latest_requested_limit),c.account_status?(c.account_status==='rejected'?'No aprobada':sqlStatus(c.account_status)):'Sin cuenta',
      value(c.approved_limit),value(c.used_balance),value(c.available_balance),
      c.used_balance==null?'Sin cuenta':Number(c.used_balance)>0?'En uso':Number(c.approved_limit)>0&&c.account_status==='active'?'Sin uso actual':'No activo',
      value(c.total_verified_payments),finance(c.pending_count),value(c.outstanding),value(c.overdue),value(excelDay(c.next_due),3)])];
    const applications=[['Cliente','ID cliente','ID solicitud','Estado','Fecha solicitud (Colombia)','Monto solicitado (COP)','Monto aprobado en la solicitud (COP)','Fecha de revisión (Colombia)'],
      ...d.applications.map(a=>[a.customer_name,a.customer_id,a.id,sqlStatus(a.status),value(excelTime(a.created_at),4),
      value(a.requested_limit),value(a.approved_limit),value(excelTime(a.reviewed_at),4)])];
    const installments=[['Cliente','ID cliente','ID crédito','ID cuota','Cuota','Vencimiento','Estado al corte','Valor cuota (COP)','Abonado a cuota (COP)','Saldo cuota (COP)'],
      ...d.installments.map(i=>[i.customer_name,i.customer_id,i.credit_id,i.id,finance(i.installment_number),
      value(excelDay(i.due_date),3),i.due_status,value(i.amount),value(i.paid_amount),value(i.outstanding)])];
    const tabs=[
      ['Resumen',summary,[48,20,93],false],
      ['Clientes',clients,[32,39,21,36,24,20,23,22,24,19,38,18,21,20,32],true],
      ['Solicitudes',applications,[32,39,39,20,28,24,36,32],true],
      ['Cuotas pendientes',installments,[32,39,39,39,11,16,18,23,24,24],true]
    ];
    const files=[
      ['[Content_Types].xml',doc('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+tabs.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>')],
      ['_rels/.rels',doc('<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>')],
      ['xl/workbook.xml',doc('<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+tabs.map(([name],i)=>'<sheet name="'+xml(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>')],
      ['xl/_rels/workbook.xml.rels',doc('<Relationships xmlns="'+pkg+'">'+tabs.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId5" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>')],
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
      downloadUrl=URL.createObjectURL(build(data));
      again.href=downloadUrl;
      again.download='AP-Accesorios-Creditos-'+data.local_day+'.xlsx';
      again.hidden=false;
      again.click();
      status.textContent='Excel listo. Si no se descargó, toca «Volver a descargar».';
    }catch(error){
      if(token===run&&visible())status.textContent=error?.code==='42501'?'Solo un administrador puede descargar este informe.':
        'No se pudo generar el Excel actualizado. No se descargaron datos parciales. Reintenta.';
    }finally{if(token===run&&visible())button.disabled=false;}
  });
})();
