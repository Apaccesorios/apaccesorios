import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const events=new Map(), notices=[], opened=[];
let waited;
const self={
  registration:{scope:'https://example.test/apaccesorios/',showNotification:async (...args)=>notices.push(args)},
  clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)},
  addEventListener:(name,fn)=>events.set(name,fn),
};
vm.runInNewContext(await readFile(new URL('../sw.js',import.meta.url),'utf8'),{self,URL});
events.get('push')({data:{json:()=>({body:'Tu pedido fue confirmado.', tag:'bad', url:'https://external.invalid/'})},waitUntil:p=>{waited=p;}});
await waited;
assert.equal(notices[0][0],'AP ACCESORIOS');
assert.equal(notices[0][1].body,'Tu pedido fue confirmado.');
assert.equal(notices[0][1].tag,undefined);
assert.equal(notices[0][1].icon,'https://example.test/apaccesorios/icon.svg');
events.get('push')({data:{json:()=>{throw Error('bad data');}},waitUntil:p=>{waited=p;}});
await waited;
assert.equal(notices[1][1].body,'Tienes una novedad en la app.');
let closed=false;
events.get('notificationclick')({notification:{close:()=>{closed=true;}},waitUntil:p=>{waited=p;}});
await waited;
assert(closed);
assert.deepEqual(opened,['https://example.test/apaccesorios/']);
console.log('OK: el worker muestra avisos y solo abre AP ACCESORIOS.');
