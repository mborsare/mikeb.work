const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

function worker({view={phase:'playing',me:0,turn:0},status=200,networkError=false,supported=true,rejected=false}={}){
 const handlers=new Map(),badges=[],notifications=[],requests=[];
 const self={location:{origin:'https://oldbook.work'},navigator:supported?{
  setAppBadge:async(...args)=>{badges.push({action:'set',args});if(rejected)throw Error('Not allowed');},
  clearAppBadge:async()=>{badges.push({action:'clear'});if(rejected)throw Error('Not allowed');}
 }:{},registration:{showNotification:async(title,options)=>notifications.push({title,...options})},addEventListener:(name,handler)=>handlers.set(name,handler)};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../wordsmith-sw.js'),'utf8'),{self,URL,AbortController,setTimeout,clearTimeout,fetch:async(url,options)=>{requests.push({url,options});if(networkError)throw Error('Offline');return {ok:status===200,status,json:async()=>view};}});
 return {badges,notifications,requests,push:async data=>{let work;handlers.get('push')({data:{json:()=>data},waitUntil:promise=>{work=promise;}});await work;}};
}

test('push badges use the current turn, retain visible notifications, and fall back safely offline',async()=>{
 const mine=worker();await mine.push({body:'Ashley played. Your move.',kind:'move',yourTurn:false});assert.equal(mine.badges[0].action,'set');assert.deepEqual(mine.badges[0].args,[1]);assert.equal(mine.notifications[0].tag,'wordsmith-move');assert.equal(mine.requests[0].options.cache,'no-store');assert.equal(mine.requests[0].options.credentials,'same-origin');
 const theirs=worker({view:{phase:'playing',me:0,turn:1}});await theirs.push({kind:'move',yourTurn:true});assert.equal(theirs.badges[0].action,'clear','Delayed push recreated a stale turn badge');assert.equal(theirs.notifications.length,1);
 const finished=worker({view:{phase:'finished',me:0,turn:0}});await finished.push({kind:'move',yourTurn:true});assert.equal(finished.badges[0].action,'clear');
 const offline=worker({networkError:true});await offline.push({kind:'move',yourTurn:true});assert.equal(offline.badges[0].action,'set');assert.deepEqual(offline.badges[0].args,[1]);await offline.push({kind:'move',yourTurn:false});assert.equal(offline.badges[1].action,'clear');await offline.push({kind:'reminder'});assert.equal(offline.badges[2].action,'set');
 const expired=worker({status:401});await expired.push({kind:'move',yourTurn:true});assert.equal(expired.badges[0].action,'set','An expired login erased the incoming turn badge');assert.deepEqual(expired.badges[0].args,[1]);await expired.push({kind:'move',yourTurn:false});assert.equal(expired.badges[1].action,'clear');assert.equal(expired.notifications.length,2);
 const oldPush=worker({status:401});await oldPush.push({kind:'move'});assert.equal(oldPush.badges.length,0,'A failed state check erased a badge without a turn hint');assert.equal(oldPush.notifications.length,1);
 const unsupported=worker({supported:false});await unsupported.push({kind:'move',yourTurn:true});assert.equal(unsupported.badges.length,0);assert.equal(unsupported.requests.length,0);assert.equal(unsupported.notifications.length,1);
 const denied=worker({rejected:true});await denied.push({kind:'move',yourTurn:true});assert.equal(denied.notifications.length,1);
});

test('foreground uses an iPhone-compatible count and clears it for submitted, queued, or finished turns',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../wordsmith.html'),'utf8'),start=source.indexOf('let lastTurnBadge;'),end=source.indexOf('\nfunction scoreSummary()',start),calls=[];
 assert(start>=0&&end>start);
 const context={isPrivate:true,game:{phase:'playing',me:0,turn:0},queuedTurn:null,navigator:{setAppBadge:async(...args)=>calls.push({action:'set',args}),clearAppBadge:async()=>calls.push({action:'clear'})}};
 vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 await context.syncTurnBadge();assert.deepEqual(calls,[{action:'set',args:[1]}]);
 await context.syncTurnBadge();assert.equal(calls.length,1,'Unchanged renders repeat badge calls');
 await context.syncTurnBadge(true);assert.deepEqual(calls.at(-1),{action:'set',args:[1]});
 context.queuedTurn={id:'queued'};await context.syncTurnBadge();assert.equal(calls.at(-1).action,'clear');
 context.queuedTurn=null;await context.syncTurnBadge();assert.deepEqual(calls.at(-1),{action:'set',args:[1]});
 context.game.turn=1;await context.syncTurnBadge();assert.equal(calls.at(-1).action,'clear');
 context.game.turn=0;await context.syncTurnBadge();context.game.phase='finished';await context.syncTurnBadge();assert.equal(calls.at(-1).action,'clear');
 context.game.phase='playing';let rejected=true;context.navigator.setAppBadge=async(...args)=>{calls.push({action:'set',args});if(rejected)throw Error('Permission');};
 await context.syncTurnBadge();rejected=false;await context.syncTurnBadge();assert.deepEqual(calls.at(-1),{action:'set',args:[1]});assert.equal(calls.at(-2).action,'set','Failed badge calls were not retried');
});
