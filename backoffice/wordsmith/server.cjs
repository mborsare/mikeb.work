'use strict';
// Run one instance. Bind loopback; Caddy provides TLS and the existing passkey gate.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const rules=require('./engine.js'),qrcode=require('./vendor/qrcode.cjs');
const root=path.resolve(__dirname,'../..'),origin=process.env.WORDSMITH_ORIGIN||'https://oldbook.work';
const directory=process.env.WORDSMITH_DATA||path.join(process.env.HOME,'.local/share/wordsmith');
const port=Number(process.env.WORDSMITH_PORT||9091),authURL=process.env.WORDSMITH_AUTH||'http://127.0.0.1:9090/auth/verify';
const practice=process.env.WORDSMITH_DEV==='1';
if(practice&&!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))throw Error('Development mode requires a loopback origin.');
fs.mkdirSync(directory,{recursive:true,mode:0o700});fs.chmodSync(directory,0o700);
const profiles=new Map();
function rememberPlayers(state){for(const player of [...(state?.previousPlayers||[]),...(state?.players||[])])if(player.id&&typeof player.name==='string'&&player.name.trim()){const profile=structuredClone(player);profiles.set(player.id,profile);for(const alias of player.aliases||[])profiles.set(alias,profile);}}
const configuredPlayers=JSON.parse(process.env.WORDSMITH_PLAYERS||'{}');for(const [id,name] of Object.entries(configuredPlayers)){if(!/^[a-f0-9]{64}$/.test(id)||typeof name!=='string'||!name.trim()||name.length>24)throw Error('Invalid configured player.');rememberPlayers({players:[{id,name:name.trim()}]});}
if(practice)rememberPlayers({players:[{id:'a',name:'Mike'},{id:'b',name:'Ashley'}]});
const liveClients=new Set(),draftRevisions=new Map(),liveEpoch=crypto.randomUUID();let liveDraft=null,liveSerial=0;
const draftTTL=Number(process.env.WORDSMITH_DRAFT_TTL_MS||20000);if(!Number.isFinite(draftTTL)||draftTTL<250||draftTTL>120000)throw Error('Invalid draft TTL.');
const journal=path.join(directory,'games.jsonl');let current=null,sequence=0,broken=false,subscriptions={};
function playing(state){return !!state?.game&&!state.game.finished&&state.players.length===2&&(!state.ready||state.ready.length===2);}
function stampTurn(state,previous,at){if(!state?.game)return;if(!playing(state)){state.turnStartedAt=null;return;}const continued=playing(previous)&&previous.id===state.id&&previous.game.version===state.game.version;state.turnStartedAt=continued?(previous.turnStartedAt||state.turnStartedAt||state.game.history.at(-1)?.at||at||null):(state.game.history.at(-1)?.at||state.turnStartedAt||at||null);}
if(fs.existsSync(journal)){
 const buffer=fs.readFileSync(journal),end=buffer.lastIndexOf(10)+1;
 for(const line of buffer.subarray(0,end).toString('utf8').split('\n').filter(Boolean)){const record=JSON.parse(line);if(record.sequence!==sequence+1)throw Error('Journal sequence is broken.');sequence=record.sequence;stampTurn(record.state,current,record.at);current=record.state;rememberPlayers(current);subscriptions=record.subscriptions||{};}
 if(end!==buffer.length){fs.truncateSync(journal,end);console.warn('Recovered an incomplete final journal record.');}
}
// Presence is separate from the move journal; polling never appends game records.
const activityFile=path.join(directory,'activity.json'),activity=new Map();let activityDirty=false;
try{if(fs.existsSync(activityFile))for(const [id,at] of Object.entries(JSON.parse(fs.readFileSync(activityFile,'utf8'))))if(/^(?:[a-f0-9]{64}|[ab])$/.test(id)&&typeof at==='string'&&Number.isFinite(Date.parse(at)))activity.set(id,at);}catch{console.warn('Last-active timestamps could not be restored.');}
function recordActivity(id){const me=seat(id);if(me<0)return;activity.set(current.players[me].id,new Date().toISOString());activityDirty=true;}
function saveActivity(){if(!activityDirty)return;const temporary=activityFile+'.tmp';let fd;try{fd=fs.openSync(temporary,'w',0o600);fs.fchmodSync(fd,0o600);fs.writeFileSync(fd,JSON.stringify(Object.fromEntries(activity)));fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(temporary,activityFile);activityDirty=false;}catch(error){if(fd!==undefined)fs.closeSync(fd);console.warn('Last-active timestamps could not be saved:',error.code||error.message);}}
setInterval(saveActivity,30000).unref();for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{saveActivity();process.exit(0);});
const descriptor=fs.openSync(journal,'a',0o600);fs.fchmodSync(descriptor,0o600);const dirFD=fs.openSync(directory,'r');fs.fsyncSync(dirFD);fs.closeSync(dirFD);
function commit(event,state){if(broken)throw Error('Storage needs recovery; restart the service.');const at=new Date().toISOString();stampTurn(state,current,at);const entry=JSON.stringify({sequence:sequence+1,at,event,state,subscriptions})+'\n';try{const data=Buffer.from(entry);let written=0;while(written<data.length)written+=fs.writeSync(descriptor,data,written,data.length-written);fs.fsyncSync(descriptor);}catch(e){broken=true;throw e;}const changed=current?.id!==state?.id||current?.game.version!==state?.game.version;sequence++;current=state;rememberPlayers(current);if(changed){liveDraft=null;draftRevisions.clear();liveSerial++;}broadcastLive('state',{});if(changed)broadcastDraft();}
const dictionary=new Set(fs.readFileSync(path.join(__dirname,'enable1.txt'),'utf8').trim().split(/\r?\n/));
let push=null,vapid=null;
try{push=require('web-push');}catch{console.warn('web-push not installed; push delivery is disabled.');}
if(push){const file=path.join(directory,'vapid.json');if(fs.existsSync(file))vapid=JSON.parse(fs.readFileSync(file,'utf8'));else{vapid=push.generateVAPIDKeys();const fd=fs.openSync(file,'wx',0o600);fs.writeFileSync(fd,JSON.stringify(vapid));fs.fsyncSync(fd);fs.closeSync(fd);}push.setVapidDetails(process.env.WORDSMITH_PUSH_CONTACT||'https://oldbook.work',vapid.publicKey,vapid.privateKey);}
async function deliver(player,body,kind='reminder'){
 if(!push)return 0;const list=subscriptions[player]||[];if(!list.length)return 0;const payload=JSON.stringify({body,kind});
 // Start every device independently, including when one subscription fails synchronously.
 const attempts=list.map(sub=>Promise.resolve().then(()=>push.sendNotification(sub,payload,{TTL:86400,timeout:8000})));
 void Promise.allSettled(attempts).then(results=>{const expired=new Set();results.forEach((result,index)=>{if(result.status==='rejected'){const status=result.reason?.statusCode;console.warn('Push delivery failed:',status||'network');if(status===404||status===410)expired.add(list[index].endpoint);}});if(expired.size){const remaining=(subscriptions[player]||[]).filter(sub=>!expired.has(sub.endpoint));if(remaining.length!==(subscriptions[player]||[]).length){subscriptions={...subscriptions,[player]:remaining};commit('push-expired',current);}}}).catch(error=>console.warn('Push cleanup failed:',error.code||'storage'));
 // A successful device can acknowledge a reminder while slower devices finish in the background.
 try{await Promise.any(attempts);return 1;}catch{return 0;}
}
const random=()=>crypto.randomInt(0,0x100000000)/0x100000000;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function fail(status,message){return Object.assign(Error(message),{status});}
function identity(req){
 if(practice){const id=req.headers.cookie?.match(/(?:^|; )wordsmith-dev=([ab])/);return Promise.resolve(id?id[1]:'a');}
 return new Promise((resolve,reject)=>{const request=http.get(authURL,{headers:{Cookie:req.headers.cookie||''}},response=>{response.resume();if(response.statusCode!==204)return reject(fail(401,'Sign in with your Oldbook passkey.'));const id=response.headers['x-wordsmith-player'];if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))return reject(fail(503,'Player identity is not available. Sign in again after the passkey update.'));resolve(id);});request.setTimeout(5000,()=>request.destroy());request.on('error',()=>reject(fail(503,'Oldbook login is temporarily unavailable.')));});
}
function seat(id){return current?current.players.findIndex(p=>p.id===id||p.aliases?.includes(id)):-1;}
function view(id){
 if(!current)return {phase:'empty',profile:profiles.has(id)?{name:profiles.get(id).name}:null};
 const me=seat(id);if(me>=0)recordActivity(id);
 if(me<0){const previous=(current.previousPlayers||[]).find(p=>p.id===id||p.aliases?.includes(id));return previous&&current.players.length===1?{phase:'join',id:current.id,profile:{name:previous.name}}:{phase:current.players.length===1?'invite-required':'private'};}
 if(current.ready&&!current.ready.includes(me))return {phase:'join',id:current.id,profile:{name:current.players[me].name}};
 const {game}=current,waiting=current.players.length<2||(current.ready&&current.ready.length<2);
 return {phase:game.finished?'finished':waiting?'waiting':'playing',id:current.id,me,players:current.players.map(p=>({name:p.name,lastActive:activity.get(p.id)||null})),board:game.board,rack:game.racks[me],rackCounts:game.racks.map(r=>r.length),bagCount:game.bag.length,scores:game.scores,turn:game.turn,turnStartedAt:current.turnStartedAt,version:game.version,history:game.history,winner:game.winner,lastPoke:current.lastPoke,liveDraft:draftPacket(id)};
}
function profileFor(id){const profile=profiles.get(id);if(!profile)throw fail(403,'This passkey is not linked to a player. Link this device from your existing game.');return structuredClone(profile);}
function joinGame(id,invite){
 if(!current||current.game.finished)throw fail(409,'There is no open game.');const existing=seat(id);
 if(existing>=0){if(current.ready&&!current.ready.includes(existing)){const state=structuredClone(current);state.ready.push(existing);commit('join',state);return view(id);}throw fail(400,'You already have a seat.');}
 if(current.players.length!==1)throw fail(409,'Both seats are filled.');
 const previous=(current.previousPlayers||[]).find(p=>p.id===id||p.aliases?.includes(id));
 if(!previous&&(typeof invite!=='string'||hash(invite)!==current.inviteHash))throw fail(403,'Invalid or expired invitation.');
 const state=structuredClone(current);state.players.push(previous?structuredClone(previous):profileFor(id));delete state.previousPlayers;delete state.inviteHash;commit('join',state);return view(id);
}
function claimDevice(id,code,allowExisting=false){
 if(!current)throw fail(409,'There is no game to link.');const existing=seat(id);if(existing>=0&&!allowExisting)throw fail(409,'This device already has a seat.');
 const raw=typeof code==='string'?code:'',normalized=raw.replace(/[\s-]/g,'').toUpperCase();
 const link=(current.deviceLinks||[]).find(link=>Date.parse(link.until)>Date.now()&&(link.hash===hash(normalized)||link.qrHash===hash(raw)));
 if(!link)throw fail(403,'Invalid or expired device link. Generate another on your signed-in device.');
 if(existing>=0&&existing!==link.seat)throw fail(409,'This passkey already belongs to the other player.');
 const state=structuredClone(current),player=state.players[link.seat];if(existing<0)player.aliases=[...(player.aliases||[]),id];state.deviceLinks=state.deviceLinks.filter(item=>item.hash!==link.hash&&Date.parse(item.until)>Date.now());commit('link-device',state);return view(id);
}
function draftPacket(id){const me=seat(id),active=liveDraft&&liveDraft.gameId===current?.id&&liveDraft.version===current?.game.version&&liveDraft.expires>Date.now()&&me>=0&&me!==liveDraft.player;return {gameId:current?.id||null,version:current?.game.version??0,epoch:liveEpoch,revision:liveSerial,player:active?liveDraft.player:null,placements:active?liveDraft.placements:[]};}
function sendLive(client,event,data){if(client.res.destroyed||client.res.writableEnded)return;try{if(client.res.writableLength>65536){client.res.end();return;}client.res.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n');}catch{client.res.end();}}
function broadcastLive(event,data){for(const client of liveClients)sendLive(client,event,data);}
function broadcastDraft(){for(const client of liveClients)sendLive(client,'draft',draftPacket(client.id));}
function clearLiveDraft(){if(!liveDraft)return;liveDraft=null;liveSerial++;broadcastDraft();}
setInterval(()=>{if(liveDraft&&liveDraft.expires<=Date.now())clearLiveDraft();},Math.min(1000,draftTTL/2)).unref();
function openLive(req,res,id,clientId){
 if(seat(id)<0&&!profiles.has(id))throw fail(403,'Device not linked');
 res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.setTimeout(0);req.socket.setNoDelay(true);res.flushHeaders();
 const client={id,clientId,res};liveClients.add(client);sendLive(client,'state',{});sendLive(client,'draft',draftPacket(id));let checking=false;
 const heartbeat=setInterval(async()=>{if(checking)return;checking=true;try{if(await identity(req)!==id)throw fail(401,'Session changed');if(!res.destroyed)res.write(': keepalive\n\n');}catch{res.end();}finally{checking=false;}},20000);heartbeat.unref();
 res.on('close',()=>{clearInterval(heartbeat);liveClients.delete(client);if(liveDraft?.source===clientId&&liveDraft.player===seat(id))clearLiveDraft();});
 const same=[...liveClients].filter(entry=>entry.id===id);if(same.length>12)same[0].res.end();
}
function publishDraft(id,input){
 const me=seat(id);if(me<0)throw fail(403,'Device not linked');
 if(current.game.finished||current.players.length!==2||(current.ready&&current.ready.length<2)||current.game.turn!==me)throw fail(403,'Only the current player can share a draft.');
 if(input.gameId!==current.id||input.version!==current.game.version)throw fail(409,'The game has changed.');
 if(typeof input.clientId!=='string'||!/^[A-Za-z0-9_-]{8,80}$/.test(input.clientId)||!Number.isSafeInteger(input.revision)||input.revision<0)throw fail(400,'Invalid draft source.');
 const key=input.clientId,last=draftRevisions.get(key)??-1;if(input.revision<=last)return;
 if(input.heartbeat){if(liveDraft?.source===key)liveDraft.expires=Date.now()+draftTTL;return;}
 if(!Array.isArray(input.placements)||input.placements.length>7)throw fail(400,'Invalid draft.');
 const cells=new Set(),rackSlots=new Set(),placements=[];
 for(const placement of input.placements){if(!placement||!Number.isInteger(placement.index)||placement.index<0||placement.index>=225||current.game.board[placement.index]||cells.has(placement.index)||!Number.isInteger(placement.rack)||rackSlots.has(placement.rack))throw fail(400,'Invalid draft placement.');const letter=current.game.racks[me][placement.rack];if(!letter)throw fail(400,'Invalid rack tile.');const shown=letter==='?'?placement.letter:letter;if(!/^[A-Z]$/.test(shown||''))throw fail(400,'Invalid blank letter.');cells.add(placement.index);rackSlots.add(placement.rack);placements.push({index:placement.index});}
 draftRevisions.set(key,input.revision);if(draftRevisions.size>128)draftRevisions.delete(draftRevisions.keys().next().value);
 if(!placements.length){if(liveDraft?.source===key)clearLiveDraft();return;}
 liveDraft={gameId:current.id,version:current.game.version,player:me,source:key,placements,expires:Date.now()+draftTTL};liveSerial++;broadcastDraft();
}
function notifyMove(state,actor,kind){const entry=state.game.history.findLast(item=>item.player===actor),name=state.players[actor].name,recipient=state.players[1-actor].id;let message=kind==='play'?name+' played for '+entry.score+'. Your move.':kind==='resign'?name+' resigned. You win.':kind==='swap'?name+' exchanged tiles. Your move.':name+' passed. Your move.';if(state.game.finished&&kind!=='resign')message=name+' played. Game complete.';void deliver(recipient,message,'move').catch(error=>console.warn('Move notification failed:',error.message));}
async function body(req){let data='';for await(const chunk of req){data+=chunk;if(Buffer.byteLength(data)>16000)throw fail(413,'Request too large.');}try{return JSON.parse(data||'{}');}catch{throw fail(400,'Invalid request.');}}
function send(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));}
const server=http.createServer(async(req,res)=>{
 try{
 const url=new URL(req.url,origin);
 if(url.pathname.startsWith('/api/wordsmith')){
  if(req.method!=='GET'&&req.method!=='POST')throw fail(405,'GET or POST required.');
  if(req.method==='POST'&&req.headers.origin!==origin)throw fail(403,'Invalid origin.');
  const id=await identity(req);recordActivity(id);
  if(req.method==='GET'&&url.pathname==='/api/wordsmith/events'){openLive(req,res,id,url.searchParams.get('client')||'');return;}
  if(req.method==='GET'&&url.pathname==='/api/wordsmith/draft'){if(seat(id)<0)throw fail(403,'Device not linked');send(res,200,draftPacket(id));return;}
  if(req.method==='GET'&&url.pathname==='/api/wordsmith/push-key'){if(seat(id)<0)throw fail(403,'Join the game first.');send(res,200,{key:vapid?.publicKey||null});return;}
  if(req.method==='GET'&&url.pathname==='/api/wordsmith'){send(res,200,view(id));return;}
  const input=await body(req);if(req.method!=='POST')throw fail(404,'Not found.');
  if(url.pathname==='/api/wordsmith/draft'){publishDraft(id,input);send(res,200,{ok:true});return;}
  if(url.pathname==='/api/wordsmith/create'){
   if(current&&!current.game.finished)throw fail(409,'There is already an active game.');
   if(current&&seat(id)<0)throw fail(403,'Only the players can start the next game.');
   if(current&&current.players.length===2){const state={id:crypto.randomUUID(),players:structuredClone(current.players),ready:[seat(id)],deviceLinks:structuredClone(current.deviceLinks||[]),game:rules.create(random)};commit('create',state);send(res,200,view(id));return;}
   const invite=crypto.randomBytes(24).toString('base64url'),state={id:crypto.randomUUID(),players:[profileFor(id)],inviteHash:hash(invite),game:rules.create(random)};commit('create',state);send(res,200,{...view(id),invite});return;
  }
  if(url.pathname==='/api/wordsmith/join'){send(res,200,joinGame(id,input.invite));return;}
  if(url.pathname==='/api/wordsmith/claim-device'){send(res,200,claimDevice(id,input.code));return;}
  if(url.pathname==='/api/wordsmith/accept'){
   if(current?.players.length===1&&typeof input.token==='string'&&hash(input.token)===current.inviteHash)send(res,200,joinGame(id,input.token));
   else send(res,200,claimDevice(id,input.token,true));return;
  }
  if(!current||seat(id)<0)throw fail(403,'Device not linked');
  if(url.pathname==='/api/wordsmith/link-device'){
   const me=seat(id),code=crypto.randomBytes(8).toString('hex').toUpperCase(),token=crypto.randomBytes(24).toString('base64url'),until=new Date(Date.now()+600000).toISOString(),state=structuredClone(current);
   state.deviceLinks=(state.deviceLinks||[]).filter(link=>link.seat!==me&&Date.parse(link.until)>Date.now());state.deviceLinks.push({seat:me,hash:hash(code),qrHash:hash(token),until});commit('device-code',state);
   const url=origin+'/wordsmith.html'+(practice?'?private':'')+'#join='+token,qr=qrcode(0,'M');qr.addData(url);qr.make();const image='data:image/svg+xml;base64,'+Buffer.from(qr.createSvgTag({cellSize:6,margin:24,scalable:true})).toString('base64');
   send(res,200,{code:code.match(/.{4}/g).join('-'),until,url,qr:image,player:current.players[me].name});return;
  }

  if(url.pathname==='/api/wordsmith/subscribe'){
   if(!push)throw fail(503,'Push is not configured.');const sub=input.subscription;
   // Only known browser push services; never allow subscription-driven requests to local hosts.
   let endpoint;try{endpoint=new URL(sub.endpoint);}catch{throw fail(400,'Invalid subscription.');}
   if(endpoint.protocol!=='https:'||endpoint.port||!['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].some(host=>endpoint.hostname===host||endpoint.hostname.endsWith('.'+host))||typeof sub.keys?.auth!=='string'||typeof sub.keys?.p256dh!=='string'||sub.keys.auth.length>100||sub.keys.p256dh.length>200)throw fail(400,'Unsupported push subscription.');
   const owner=current.players[seat(id)].id,previous=subscriptions[owner]||[],saved=previous.find(item=>item.endpoint===sub.endpoint);if(saved?.keys.auth===sub.keys.auth&&saved?.keys.p256dh===sub.keys.p256dh){send(res,200,{ok:true});return;}const list=previous.filter(item=>item.endpoint!==sub.endpoint);list.push({endpoint:sub.endpoint,keys:sub.keys});subscriptions={...subscriptions,[owner]:list.slice(-5)};commit('subscribe',current);send(res,200,{ok:true});return;
  }
  if(url.pathname==='/api/wordsmith/poke'){
   const me=seat(id);if(current.players.length!==2||current.game.finished||current.game.turn===me)throw fail(409,'You can remind your opponent when it is their turn.');
   const state=structuredClone(current);state.lastPoke={by:me,at:new Date().toISOString()};commit('poke',state);
   const target=current.players[1-me].id;const sent=push?await deliver(target,'Your move.','reminder'):0;
   send(res,200,{message:sent?'Reminder sent.':'Reminder saved. Your opponent will see it when they return.'});return;
  }
  if(url.pathname==='/api/wordsmith/invite'){
   if(current.players.length!==1)throw fail(409,'Both seats are already filled.');const invite=crypto.randomBytes(24).toString('base64url'),state=structuredClone(current);state.inviteHash=hash(invite);commit('renew-invite',state);send(res,200,{invite});return;
  }
  if(url.pathname==='/api/wordsmith/move'){
   if(input.gameId!==undefined&&input.gameId!==current.id)throw fail(409,'The game has changed.');if(input.clientMoveId!==undefined&&(typeof input.clientMoveId!=='string'||!/^[-A-Za-z0-9_]{8,80}$/.test(input.clientMoveId)))throw fail(400,'Invalid move ID.');if(input.clientMoveId&&current.game.history.some(move=>move.clientMoveId===input.clientMoveId&&move.player===seat(id))){send(res,200,view(id));return;}if(current.players.length!==2||(current.ready&&current.ready.length<2))throw fail(409,'Waiting for the second player.');if(input.version!==current.game.version)throw fail(409,'The game has changed. Refresh before playing.');if(input.action?.kind!=='resign'&&seat(id)!==current.game.turn)throw fail(403,'It is your opponent’s turn.');
   const state=structuredClone(current);state.game=rules.apply(current.game,input.action,dictionary,random,seat(id));if(input.clientMoveId)state.game.history.findLast(move=>move.player===seat(id)).clientMoveId=input.clientMoveId;commit(input.action.kind,state);send(res,200,view(id));notifyMove(state,seat(id),input.action.kind);return;
  }
  throw fail(404,'Not found.');
 }
 const files={'/backoffice/wordsmith/ComicShanns-Bold.woff2':['backoffice/wordsmith/ComicShanns-Bold.woff2','font/woff2'],'/backoffice/wordsmith/ComicMono-Regular.woff':['fonts/ComicMono-Regular.woff','font/woff'],'/backoffice/wordsmith/icon-192.png':['backoffice/wordsmith/icon-192.png','image/png'],'/backoffice/wordsmith/icon-512.png':['backoffice/wordsmith/icon-512.png','image/png'],'/backoffice/wordsmith/enable1.txt':['backoffice/wordsmith/enable1.txt','text/plain; charset=utf-8'],'/wordsmith-sw.js':['wordsmith-sw.js','text/javascript; charset=utf-8'],'/backoffice/wordsmith/palette.js':['backoffice/wordsmith/palette.js','text/javascript; charset=utf-8'],'/backoffice/wordsmith/manifest.webmanifest':['backoffice/wordsmith/manifest.webmanifest','application/manifest+json'],'/icon-192.png':['icon-192.png','image/png'],'/icon-512.png':['icon-512.png','image/png'],'/favicon-32x32.png':['favicon-32x32.png','image/png'],'/wordsmith.html':['wordsmith.html','text/html; charset=utf-8'],'/backoffice/wordsmith/engine.js':['backoffice/wordsmith/engine.js','text/javascript; charset=utf-8'],'/fonts/ComicMono-Regular.woff':['fonts/ComicMono-Regular.woff','font/woff']};
 if(/^\/backoffice\/wordsmith\/definitions\/[a-z]\.json$/.test(url.pathname))files[url.pathname]=[url.pathname.slice(1),'application/json; charset=utf-8'];
 if(url.pathname==='/backoffice/wordsmith/definitions/LICENSE.txt')files[url.pathname]=[url.pathname.slice(1),'text/plain; charset=utf-8'];
 const iconFiles=['favicon.svg','favicon.ico','favicon-16x16.png','favicon-32x32.png','favicon-48x48.png','apple-touch-icon.png','icon-192.png','icon-512.png','icon-maskable-512.png','mark.svg','app-icon.svg','maskable.svg','wordsmith-icons.zip','manifest.webmanifest'];
 if(iconFiles.some(name=>url.pathname==='/backoffice/wordsmith/icons/'+name)){const ext=path.extname(url.pathname),types={'.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.zip':'application/zip','.webmanifest':'application/manifest+json'};files[url.pathname]=[url.pathname.slice(1),types[ext]];}
 if(!files[url.pathname]||req.method!=='GET')throw fail(404,'Not found.');const [file,type]=files[url.pathname];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"});fs.createReadStream(path.join(root,file)).pipe(res);
 }catch(e){const status=e.status||(/Storage|storage|ENOSPC|EIO/.test(e.message)?503:400);if(status>=500)console.error(e);send(res,status,{error:status>=500?'The game could not be saved or loaded. Please try again.':e.message});}
});
server.requestTimeout=15000;server.headersTimeout=10000;server.listen(port,'127.0.0.1',()=>console.log('Wordsmith on 127.0.0.1:'+server.address().port+(practice?' (local development identities)':'')));
