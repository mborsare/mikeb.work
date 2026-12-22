const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),{spawn}=require('node:child_process'),{once}=require('node:events');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn){const end=Date.now()+10000;while(Date.now()<end){if(await fn())return;await pause(25);}throw Error('Timed out');}

test('one phone tap reaches the other game and waits for a slow push response',
 {skip:!process.env.WORDSMITH_PLAYWRIGHT_MODULE},async t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'wordsmith-reminder-')),log=path.join(directory,'push.jsonl'),shim=path.join(directory,'mock-push.cjs');let child,browser;
 fs.writeFileSync(shim,`const Module=require('node:module'),fs=require('node:fs'),original=Module._load;
 Module._load=function(name,...args){if(name!=='web-push')return original.call(this,name,...args);return {
 generateVAPIDKeys:()=>({publicKey:'test',privateKey:'test'}),setVapidDetails:()=>{},
 sendNotification:(sub,payload)=>{fs.appendFileSync(process.env.WORDSMITH_PUSH_LOG,payload+'\\n');return new Promise(resolve=>setTimeout(resolve,5500));}
 };};`);
 t.after(async()=>{await browser?.close();if(child&&child.exitCode===null&&child.signalCode===null){const stopped=once(child,'exit');child.kill();await stopped;}fs.rmSync(directory,{recursive:true,force:true});});
 const probe=net.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port,origin='http://127.0.0.1:'+port;await new Promise(resolve=>probe.close(resolve));
 child=spawn(process.execPath,['--require',shim,path.resolve(__dirname,'../backoffice/wordsmith/server.cjs')],{env:{...process.env,WORDSMITH_DEV:'1',WORDSMITH_PORT:String(port),WORDSMITH_ORIGIN:origin,WORDSMITH_DATA:path.join(directory,'data'),WORDSMITH_PUSH_LOG:log},stdio:['ignore','pipe','pipe']});let output='';child.stdout.on('data',data=>output+=data);child.stderr.on('data',data=>output+=data);await until(()=>output.includes('Wordsmith on'));
 const call=async(who,route,body)=>{const response=await fetch(origin+'/api/wordsmith'+route,{method:'POST',headers:{Origin:origin,Cookie:'wordsmith-dev='+who,'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(response.status,200);return response.json();};
 const created=await call('a','/create',{});await call('b','/join',{invite:created.invite});await call('a','/move',{version:0,action:{kind:'pass'}});
 await call('b','/subscribe',{subscription:{endpoint:'https://web.push.apple.com/isolated-test',keys:{auth:'test-auth',p256dh:'test-key'}}});
 const {chromium}=require(process.env.WORDSMITH_PLAYWRIGHT_MODULE);browser=await chromium.launch({headless:true,executablePath:process.env.WORDSMITH_BROWSER_EXECUTABLE});
 const phone={viewport:{width:375,height:812},isMobile:true,hasTouch:true},senderContext=await browser.newContext(phone),recipientContext=await browser.newContext(phone);
 await recipientContext.addCookies([{name:'wordsmith-dev',value:'b',url:origin}]);const sender=await senderContext.newPage(),recipient=await recipientContext.newPage();
 for(const page of [sender,recipient]){await page.goto(origin+'/wordsmith.html?private');await page.waitForFunction(()=>game?.phase==='playing'&&dictionary!==null);await page.waitForSelector('#session-loader',{state:'detached'});}
 await sender.locator('#poke').tap();await until(()=>fs.existsSync(log));assert.equal(await sender.locator('#poke').isDisabled(),true);assert.equal(await sender.locator('#dialog').evaluate(node=>node.open),false);
 await sender.evaluate(()=>{render();void sendReminder();});assert.equal(await sender.locator('#poke').isDisabled(),true);
 await recipient.waitForFunction(()=>!document.getElementById('notice').hidden&&document.getElementById('notice-text').textContent==='Mike sent a reminder.');
 await sender.waitForFunction(()=>document.getElementById('flash').textContent==='Reminder sent.'&&!document.getElementById('poke').disabled,null,{timeout:10000});
 const deliveries=fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse);assert.equal(deliveries.length,1);assert.equal(deliveries[0].kind,'reminder');
 const records=fs.readFileSync(path.join(directory,'data/games.jsonl'),'utf8').trim().split('\n').map(JSON.parse);assert.equal(records.filter(record=>record.event==='poke').length,1);assert.equal(records.at(-1).state.lastPoke.by,0);
 // A rejected request reports the error and leaves Remind available for another tap.
 await sender.route('**/api/wordsmith/poke',route=>route.fulfill({status:503,json:{error:'Could not send reminder.'}}));await sender.locator('#poke').tap();
 await sender.waitForFunction(()=>document.getElementById('flash').textContent==='Could not send reminder.'&&!document.getElementById('poke').disabled);
 });
