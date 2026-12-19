const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),{spawn}=require('node:child_process'),{once}=require('node:events');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn){const end=Date.now()+5000;while(Date.now()<end){const value=await fn();if(value)return value;await pause(20);}throw Error('Timed out');}

test('registration repairs are idempotent and a dead device cannot block a healthy push',async t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'wordsmith-push-server-')),log=path.join(directory,'push.jsonl'),release=path.join(directory,'release'),shim=path.join(directory,'mock-push.cjs');let child;
 fs.writeFileSync(shim,`const Module=require('node:module'),fs=require('node:fs'),original=Module._load;
 Module._load=function(name,...args){if(name!=='web-push')return original.call(this,name,...args);return {
 generateVAPIDKeys:()=>({publicKey:'test',privateKey:'test'}),setVapidDetails:()=>{},
 sendNotification:(sub,payload)=>{const record=event=>fs.appendFileSync(process.env.WORDSMITH_PUSH_LOG,JSON.stringify({event,endpoint:sub.endpoint,payload:JSON.parse(payload)})+'\\n');record('start');if(sub.endpoint.endsWith('/invalid'))throw Object.assign(Error('Expired'),{statusCode:410});if(sub.endpoint.endsWith('/slow'))return new Promise((resolve,reject)=>{const timer=setInterval(()=>{if(fs.existsSync(process.env.WORDSMITH_PUSH_RELEASE)){clearInterval(timer);record('expired');reject(Object.assign(Error('Expired'),{statusCode:410}));}},10);});record('accepted');return Promise.resolve();}
 };};`);
 const probe=net.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port,origin='http://127.0.0.1:'+port;await new Promise(resolve=>probe.close(resolve));
 child=spawn(process.execPath,['--require',shim,path.resolve(__dirname,'../backoffice/wordsmith/server.cjs')],{env:{...process.env,WORDSMITH_DEV:'1',WORDSMITH_PORT:String(port),WORDSMITH_ORIGIN:origin,WORDSMITH_DATA:path.join(directory,'data'),WORDSMITH_PUSH_LOG:log,WORDSMITH_PUSH_RELEASE:release},stdio:['ignore','pipe','pipe']});let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const stopped=once(child,'exit');child.kill();await stopped;}fs.rmSync(directory,{recursive:true,force:true});});
 await until(()=>output.includes('Wordsmith on'));
 const call=async(who,route='',body)=>{const response=await fetch(origin+'/api/wordsmith'+route,{method:body?'POST':'GET',headers:{Origin:origin,Cookie:'wordsmith-dev='+who,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(1500)});return {status:response.status,data:await response.json()};};
 const created=await call('a','/create',{});assert.equal(created.status,200);assert.equal((await call('b','/join',{invite:created.data.invite})).status,200);
 const journal=path.join(directory,'data/games.jsonl'),records=()=>fs.readFileSync(journal,'utf8').trim().split('\n').map(JSON.parse),subscribe=endpoint=>({subscription:{endpoint:'https://web.push.apple.com/'+endpoint,keys:{auth:'test-auth',p256dh:'test-key'}}});
 for(const endpoint of ['slow','invalid','live'])assert.equal((await call('a','/subscribe',subscribe(endpoint))).status,200);
 const before=records().length;assert.equal((await call('a','/subscribe',subscribe('live'))).status,200);assert.equal(records().length,before,'Reopening app needlessly rewrote the game journal');
 const reminded=await call('b','/poke',{});assert.equal(reminded.status,200,'A stalled endpoint blocked the reminder response');assert.equal(reminded.data.message,'Reminder sent.');
 const deliveries=fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse);assert(deliveries.some(item=>item.endpoint.endsWith('/live')&&item.event==='accepted'));assert(!deliveries.some(item=>item.event==='expired'),'Test released the slow endpoint too soon');assert.deepEqual(Object.keys(deliveries[0].payload).sort(),['body','kind']);
 fs.writeFileSync(release,'go');await until(()=>records().at(-1).event==='push-expired');const latest=records().at(-1);assert.equal(latest.subscriptions.a.length,1);assert(latest.subscriptions.a[0].endpoint.endsWith('/live'));assert.equal(latest.state.game.version,0);assert.deepEqual(latest.state.game.scores,[0,0]);
 const changed=subscribe('live');changed.subscription.keys.auth='updated-auth';assert.equal((await call('a','/subscribe',changed)).status,200);assert.equal(records().at(-1).subscriptions.a.length,1);assert.equal(records().at(-1).subscriptions.a[0].keys.auth,'updated-auth');
});
