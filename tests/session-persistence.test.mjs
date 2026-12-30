import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const part=(first,last)=>{
  const start=source.indexOf(first),end=source.indexOf(last,start);
  assert(start>=0&&end>start);
  return source.slice(start,end);
};
// Load the production startup, role routing, retry, logout and auth-state
// handlers unchanged. All network calls and UI are deterministic local fakes.
const logic=[
  part('let apSessionEpoch = 0;', 'const loginForm ='),
  part('function ocultarTodasLasPantallas()', 'function showLogin('),
  part('function mostrarSesionPendiente(', 'function showRegister('),
  part('async function dirigirSegunRol(', '// ==================================================\n// INICIAR SESIÓN'),
  part('async function cerrarSesion() {','function limpiarSesionLocal() {'),
  part('supabaseClient.auth.onAuthStateChange((event) => {','// ==================================================\n// APEOPLE - VARIABLES GENERALES')
].join('\n');
function fixture(session={user:{id:'fake-id'}},role='admin'){
  const controls={};
  for(const n of ['login','register','admin','customer','reset','pending','retry'])controls[n]={hidden:true,disabled:false};
  controls.login.hidden=false;
  const events={};
  const notices=[];
  let authCallback,view=null,signouts=0,roleReads=0;
  let roleRead=async()=>({data:{role,full_name:'Synthetic'},error:null});
  let readSession=async()=>({data:{session},error:null});
  const result={};
  const pendingMessage={textContent:''};
  controls.pending.querySelector=()=>pendingMessage;
  controls.retry.addEventListener=(_,fn)=>events.retry=fn;
  const stub={
    Promise,URLSearchParams,Map,console,
    window:{location:{hash:''},addEventListener:(event,fn)=>events[event]=fn},
    document:{getElementById:id=>id==='apSessionRetry'?controls.retry:null,hidden:false,addEventListener:(event,fn)=>events[event]=fn},
    apSessionPanel:controls.pending,
    loginSection:controls.login,registerSection:controls.register,
    adminSection:controls.admin,customerSection:controls.customer,
    resetPasswordSection:controls.reset,cartOwner:null,catalogOwner:null,
    apAuthRead:null,apCustomerIdReads:new Map(),stopCustomerCreditMotion:()=>{},
    notify:msg=>notices.push(msg),
    showLogin:()=>{stub.ocultarTodasLasPantallas();controls.login.hidden=false;view='login';},
    showAdmin:()=>{stub.ocultarTodasLasPantallas();controls.admin.hidden=false;view='admin';},
    showCustomer:()=>{stub.ocultarTodasLasPantallas();controls.customer.hidden=false;view='customer';},
    showResetPassword:()=>{stub.ocultarTodasLasPantallas();controls.reset.hidden=false;view='reset';},
    limpiarSesionLocal:()=>stub.showLogin(),
    cerrarSesionConAvisos:async()=>{signouts++;session=null;authCallback('SIGNED_OUT');return {error:null};},
    supabaseClient:{
      auth:{
        onAuthStateChange:cb=>{authCallback=cb},
        getSession:()=>readSession()
      },
      from:name=>{assert.equal(name,'profiles');return {select(){return this},eq(field,id){assert.equal(field,'id');assert.equal(id,'fake-id');return this},single(){roleReads++;return roleRead();}}}
    }
  };
  vm.createContext(stub);
  vm.runInContext(logic,stub);
  Object.assign(result,{
    start:()=>stub.iniciarAplicacion(),
    logout:()=>stub.cerrarSesion(),
    revoke:()=>{session=null;authCallback('SIGNED_OUT')},
    reset:()=>authCallback('PASSWORD_RECOVERY'),
    controls,events,pendingMessage,
    get view(){return view},
    get signouts(){return signouts},
    get roleReads(){return roleReads},
    setRoleRead:fn=>roleRead=fn,
    setSessionRead:fn=>readSession=fn,
  });
  return {
    ...result,
    view:()=>view, signouts:()=>signouts, roleReads:()=>roleReads,
    getSession:()=>session,
  };
}
test('SDK persistence and unchanged storage key, pending interface, cache markers',()=>{
  assert.match(source,/auth:\s*\{\s*persistSession:\s*true,\s*autoRefreshToken:\s*true\s*\}/);
  assert.match(html,/id="apSessionPending"[^>]+hidden/);
  assert.match(html,/app\.js\?v=97-sesion-persistente/);
  assert.match(readFileSync(new URL('../sw.js',import.meta.url),'utf8'),/app\.js\?v=97-sesion-persistente/);
});
test('existing session opens with fresh profile role for admins and customers',async()=>{
  for(const role of ['admin','customer']){
    const f=fixture(undefined, role);
    await f.start();
    assert.equal(f.view(),role);assert.equal(f.roleReads(),1);assert.equal(f.signouts(),0);
  }
});
test('temporary profile outage preserves session and hides private/credential screens; retry restores',async()=>{
  const f=fixture();
  f.setRoleRead(async()=>({data:null,error:{code:'503',message:'synthetic outage'}}));
  await f.start();
  assert(!f.controls.pending.hidden&&f.controls.login.hidden&&f.controls.admin.hidden);
  assert.equal(f.signouts(),0);
  assert(f.getSession());
  f.setRoleRead(async()=>({data:{role:'admin'},error:null}));
  await f.start();
  assert.equal(f.view(),'admin');assert.equal(f.signouts(),0);
  assert(f.controls.pending.hidden);
});
test('thrown session or profile network error remains retryable, including online event',async()=>{
  const f=fixture();
  f.setSessionRead(async()=>{throw new TypeError('offline')});
  await f.start();
  assert(!f.controls.pending.hidden); assert.equal(f.signouts(),0);
  f.setSessionRead(async()=>({data:{session:f.getSession()},error:null}));
  f.setRoleRead(async()=>{throw new Error('offline')});
  await f.start();
  assert(!f.controls.pending.hidden); assert.equal(f.signouts(),0);
  f.setRoleRead(async()=>({data:{role:'admin'},error:null}));
  f.events.online(); await f.start();
  assert.equal(f.view(),'admin');
});
test('no cached session or definitive revoked refresh token returns to login',async()=>{
  const f=fixture(null);await f.start();assert.equal(f.view(),'login');assert.equal(f.roleReads(),0);
  const g=fixture();g.setSessionRead(async()=>({data:{session:null},error:{code:'session_not_found'}}));
  await g.start();assert.equal(g.view(),'login');assert.equal(g.roleReads(),0);
});
test('missing or unauthorized server role remains denied',async()=>{
  for(const profile of [{data:null,error:{code:'PGRST116'}},{data:{role:'unauthorized'},error:null}]){
    const f=fixture();f.setRoleRead(async()=>profile);await f.start();
    assert(f.controls.admin.hidden&&f.controls.customer.hidden);
    assert.equal(f.view(),'login');assert.equal(f.signouts(),1);
  }
});
test('explicit logout clears stored session, reopening stays signed out; revoke hides admin',async()=>{
  const f=fixture();await f.start();assert.equal(f.view(),'admin');
  await f.logout();assert.equal(f.signouts(),1);assert.equal(f.getSession(),null);
  await f.start();assert.equal(f.view(),'login');
  const g=fixture();await g.start();g.revoke();
  assert(g.controls.admin.hidden);assert.equal(g.view(),'login');
});
test('revocation during delayed profile check cannot open admin',async()=>{
  const f=fixture();let resolve;
  f.setRoleRead(()=>new Promise(r=>resolve=r));const checking=f.start();await new Promise(r=>setImmediate(r));assert.equal(typeof resolve,"function");
  f.revoke();resolve({data:{role:'admin'},error:null});await checking;
  assert(f.controls.admin.hidden);assert.equal(f.view(),'login');
});
test('password recovery supersedes a delayed startup check',async()=>{
  const f=fixture();let resolve;
  f.setRoleRead(()=>new Promise(r=>resolve=r));const checking=f.start();await new Promise(r=>setImmediate(r));assert.equal(typeof resolve,"function");
  f.reset();resolve({data:{role:'admin'},error:null});await checking;
  assert(f.controls.admin.hidden);assert.equal(f.view(),'reset');
});
