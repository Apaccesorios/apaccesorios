// OCR runs in a dedicated worker on the administrator's device.
// Only these public, integrity-checked engine assets are fetched separately.
const assets = Object.freeze({
  main: ['https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js', '000c27d9cd0def655f77b36c72a389c0ab13793aa31cb4d7aab56d09c0afbc7e'],
  worker: ['https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js', '576b7df7e3393e137e51849357c9adb53fe7ac1bb69bfa06cf3d61520f182c6d'],
  core: ['https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0/tesseract-core-lstm.wasm.js', 'eef5f8b2f8e20e150680b20adaec4a60babafee3adbe8a94583c81fee46e8680'],
  language: ['https://cdn.jsdelivr.net/npm/@tesseract.js-data/spa@1.0.0/4.0.0_best_int/spa.traineddata.gz', '40be52f97b5d4eb7460073dc1f94cd546b27150333c0bf854ed7e7132db6bceb']
});
let sharedAssets;
let trustedEngine;
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const labelNumber = /\b(?:NUIP|NUMERO(?: DE (?:IDENTIFICACION|CEDULA))?|N[º°])\b/;
const labels = {
  birth: /\b(?:FECHA(?: DE)? NACIMIENTO|DATE OF BIRTH|NACIMIENTO)\b/,
  issue: /\b(?:FECHA(?: Y LUGAR)?(?: DE)? EXPEDICION|DATE OF ISSUE|EXPEDICION)\b/
};
const months = {ENE:1,FEB:2,MAR:3,ABR:4,MAY:5,JUN:6,JUL:7,AGO:8,SEP:9,SET:9,OCT:10,NOV:11,DIC:12};
const unique = values => [...new Set(values)];
const only = values => { const q = unique(values); return q.length === 1 ? q[0] : null; };
const digits = value => String(value || '').replace(/[. ,\u00a0-]/g, '').trim();
const words = value => normalize(value).match(/[A-Z]+/g) || [];
function parseDates(line, now) {
  const found = [];
  const add = (y,m,d) => {
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || y<1900 || m<1 || m>12 || d<1 || d>31) return;
    const date = new Date(Date.UTC(y,m-1,d));
    if (date.getUTCMonth()!==m-1 || date>now) return;
    found.push(date.toISOString().slice(0,10));
  };
  for (const m of line.matchAll(/\b(\d{1,2})[- .\/]+(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SET|OCT|NOV|DIC)[A-Z]*[- .\/]+(\d{4})\b/g)) add(+m[3],months[m[2]],+m[1]);
  for (const m of line.matchAll(/\b(\d{1,2})[-.\/](\d{1,2})[-.\/](\d{4})\b/g)) add(+m[3],+m[2],+m[1]);
  for (const m of line.matchAll(/\b(\d{4})[-.\/](\d{1,2})[-.\/](\d{1,2})\b/g)) add(+m[1],+m[2],+m[3]);
  return unique(found);
}
function datesFor(lines, kind, now, exclude=null) {
  const other=labels[kind==='birth'?'issue':'birth'], label=labels[kind];
  return lines.flatMap((l,i)=>{
    if(!label.test(l)||other.test(l)) return [];
    const keep=values=>values.filter(date=>date!==exclude);
    const inline=keep(parseDates(l.replace(label,''),now));
    if(inline.length) return inline;
    // Physical cards usually print birth under its label and issue just above its label.
    // If surrounding dates are both plausible but ambiguous, require human review.
    const next=lines[i+1]||'', prev=lines[i-1]||'';
    const following=other.test(next)||label.test(next)?[]:keep(parseDates(next,now));
    const previous=other.test(prev)||label.test(prev)?[]:keep(parseDates(prev,now));
    if(kind==='birth') return following.length ? following : previous;
    return previous.length ? previous : following;
  });
}
function numbersFor(lines) {
  return lines.flatMap((l,i)=>{
    if(!labelNumber.test(l)) return [];
    const candidates = q => [...q.matchAll(/(?:^|[^0-9])([0-9][0-9., ]{3,22}[0-9])(?=$|[^0-9])/g)]
      .map(m=>digits(m[1])).filter(n=>/^\d{5,12}$/.test(n));
    const inline=candidates(l.replace(labelNumber,''));
    return inline.length ? inline : candidates(lines[i+1]||'');
  });
}
function named(lines, label) {
  return only(lines.flatMap((l,i)=>{
    if(!label.test(l)) return [];
    const content=l.replace(label,'').replace(/^[ :.-]+/,'').trim()||lines[i+1]||'';
    if (!/^[A-Z]+(?:[ '-][A-Z]+)*$/.test(content)||/\b(NOMBRES?|APELLIDOS?|FECHA|REPUBLICA|COLOMBIA|DOCUMENTO|IDENTIFICACION)\b/.test(content)) return [];
    return [content];
  }));
}
export function compareIdentity(reads, expected, now=new Date()) {
  // Quality, labels, exact digit match and two coherent dates are distinct signals.
  // A matching document is never proof of its authenticity or of the holder's identity.
  const panels=reads.filter(r=>Number(r?.confidence)>=65).map(r=>normalize(r.text).split(/\r?\n/).map(l=>l.trim()).filter(Boolean));
  const number=only(panels.flatMap(numbersFor));
  const expectedNumber=digits(expected.number);
  const surname=only(panels.map(l=>named(l,/\bAPELLIDOS?\b/)).filter(Boolean));
  const given=only(panels.map(l=>named(l,/\bNOMBRES?\b/)).filter(Boolean));
  const name=surname&&given ? words(given+' '+surname).sort().join(' ') : '';
  const expectedName=words(expected.name).sort().join(' ');
  let birth=only(panels.flatMap(p=>datesFor(p,'birth',now)));
  let issue=only(panels.flatMap(p=>datesFor(p,'issue',now,birth)));
  if(birth&&issue&&birth>=issue){birth=null;issue=null;}
  const numberStatus=number&&/^\d{5,12}$/.test(expectedNumber) ? (number===expectedNumber?'match':'mismatch') : 'unread';
  const nameStatus=name&&expectedName ? (name===expectedName?'match':'mismatch') : 'unread';
  return {
    numberStatus, nameStatus,
    birth: numberStatus==='match' && nameStatus!=='mismatch' ? birth : null,
    issue: numberStatus==='match' && nameStatus!=='mismatch' ? issue : null
  };
}
async function checked([url,sha]) {
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),22000);
  let data;
  try {
    const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:abort.signal});
    if(!response.ok) throw new Error('No se descargó el lector');
    data=await response.arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(n=>n.toString(16).padStart(2,'0')).join('');
  if(hash!==sha) throw new Error('No se verificó el lector');
  return data;
}
async function prepare() {
  sharedAssets ||= Promise.all(Object.values(assets).map(checked)).catch(e=>{ sharedAssets=undefined; throw e; });
  return sharedAssets;
}
let inOrder=Promise.resolve();
export function readIdentity(blobs, expected, signal) {
  const go=()=>read(blobs,expected,signal);
  const job=inOrder.then(go,go);
  inOrder=job.catch(()=>{});
  return job;
}
async function read(blobs, expected, signal) {
  signal?.throwIfAborted();
  const [main,runner,core,language]=await prepare();
  signal?.throwIfAborted();
  const urls=[];
  const make=(parts,type)=>{const u=URL.createObjectURL(new Blob(parts,{type}));urls.push(u);return u;};
  let motor;
  try {
    if(!trustedEngine) {
      const js=make([main],'application/javascript');
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src=js;
        script.onload=()=>{script.remove();resolve();};
        script.onerror=()=>{script.remove();reject(new Error('No se abrió el lector'));};
        document.head.append(script);
      });
      trustedEngine=globalThis.Tesseract;
      if(!trustedEngine?.createWorker) throw new Error('Lector no disponible');
    }
    const localLang=make([language],'application/gzip');
    const coreURL=make([core],'application/javascript')+'#core.js';
    const code=make([runner],'application/javascript');
    const bootstrap=make([`
      const localFetch=self.fetch.bind(self);
      self.fetch=(url,opts)=>{
        const key=typeof url==='string'?url:url?.url||String(url);
        if(key==='https://ap-ocr-local.invalid/spa.traineddata.gz')return localFetch(${JSON.stringify(localLang)});
        if(key.startsWith('blob:')||key.startsWith('data:'))return localFetch(url,opts);
        return Promise.reject(new Error('Red no permitida en el lector'));
      };
      importScripts(${JSON.stringify(code)});
    `],'application/javascript');
    let timer;
    let cancelled=false;
    try {
      motor=await new Promise((resolve,reject)=>{
        const fail=()=>{
          cancelled=true;
          reject(new Error('No se inició a tiempo el lector'));
        };
        timer=setTimeout(fail,35000);
        trustedEngine.createWorker('spa',1,{
          corePath:coreURL,workerPath:bootstrap,workerBlobURL:false,
          langPath:'https://ap-ocr-local.invalid',cacheMethod:'none',gzip:true,errorHandler:fail
        }).then(worker=>{ if(cancelled) void worker.terminate(); else resolve(worker); },fail);
      });
    } finally {
      clearTimeout(timer);
    }
    const reads=[];
    for(const blob of blobs) {
      signal?.throwIfAborted();
      const result=await motor.recognize(blob);
      reads.push({text:result.data.text,confidence:result.data.confidence});
    }
    signal?.throwIfAborted();
    return compareIdentity(reads,expected);
  } finally {
    if(motor) await motor.terminate().catch(()=>{});
    for(const u of urls) URL.revokeObjectURL(u);
  }
}
