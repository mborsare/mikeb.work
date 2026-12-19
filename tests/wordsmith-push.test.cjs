const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

function worker({rejectOptions=false}={}){
 const handlers=new Map(),shown=[],forbidden=[];
 const self={registration:{pushManager:{getSubscription:()=>{forbidden.push('subscription');return new Promise(()=>{});}},showNotification:async(title,options)=>{shown.push({title,...options});if(rejectOptions&&shown.length===1)throw Error('Unsupported options');}},addEventListener:(name,handler)=>handlers.set(name,handler)};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../wordsmith-sw.js'),'utf8'),{self,URL,setTimeout,clearTimeout,AbortController,fetch:()=>{forbidden.push('network');return new Promise(()=>{});}});
 return {shown,forbidden,push:async(data,malformed=false)=>{let work;handlers.get('push')({data:{json:()=>{if(malformed)throw Error('Bad JSON');return data;}},waitUntil:promise=>{work=promise;}});await Promise.race([work,new Promise((_,reject)=>setTimeout(()=>reject(Error('Notification waited on background work')),200))]);}};
}

test('push shows immediately without network, login, or subscription checks',async()=>{
 const w=worker();await w.push({body:'Ashley played. Your move.',kind:'move'});assert.equal(w.shown.length,1);assert.equal(w.shown[0].body,'Ashley played. Your move.');assert.equal(w.shown[0].tag,'wordsmith-move');assert.equal(w.shown[0].data.url,'/wordsmith.html');assert.deepEqual(w.forbidden,[]);
 await w.push({body:'Your move.',kind:'reminder'});assert.equal(w.shown[1].tag,'wordsmith-reminder');
});

test('malformed payloads still display a notification',async()=>{
 for(const [data,malformed] of [[null,false],['unexpected',false],[{body:42},false],[undefined,true]]){const w=worker();await w.push(data,malformed);assert.equal(w.shown.length,1);assert.equal(w.shown[0].body,'Your move.');assert.deepEqual(w.forbidden,[]);}
});

test('a failed rich notification retries with basic text and the same tag',async()=>{
 const w=worker({rejectOptions:true});await w.push({body:'Ashley passed. Your move.',kind:'move'});assert.equal(w.shown.length,2);assert.equal(w.shown[1].body,w.shown[0].body);assert.equal(w.shown[1].tag,w.shown[0].tag);assert.equal(w.shown[1].icon,undefined);assert.equal(w.shown[1].renotify,undefined);assert.deepEqual(w.forbidden,[]);
});
