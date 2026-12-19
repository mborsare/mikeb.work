const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),script=path.join(root,'deploy.sh');

function fixture(t){
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'wordsmith-deploy-test-')),bin=path.join(folder,'bin'),temporary=path.join(folder,'temp with spaces'),log=path.join(folder,'calls.jsonl'),snapshot=path.join(folder,'snapshot');
 fs.mkdirSync(bin);fs.mkdirSync(temporary);
 const preamble='#!/usr/bin/env node\nconst fs=require("node:fs"),path=require("node:path");const args=process.argv.slice(2);fs.appendFileSync(process.env.DEPLOY_TEST_LOG,JSON.stringify({tool:path.basename(process.argv[1]),args})+"\\n");\n';
 fs.writeFileSync(path.join(bin,'ssh'),preamble+'if(args[1]?.startsWith("mktemp"))process.stdout.write("/home/mikeb/Projects/wordsmith-update.test123\\n");else if(process.env.DEPLOY_TEST_FAIL_INSTALL)process.exit(9);\n',{mode:0o755});
 fs.writeFileSync(path.join(bin,'scp'),preamble+'if(process.env.DEPLOY_TEST_FAIL_UPLOAD)process.exit(8);fs.cpSync(args[1],process.env.DEPLOY_TEST_SNAPSHOT,{recursive:true});\n',{mode:0o755});
 t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 return {snapshot,temporary,calls:()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse):[],run:(args=[],extra={})=>spawnSync(script,args,{cwd:folder,encoding:'utf8',env:{...process.env,PATH:bin+path.delimiter+process.env.PATH,TMPDIR:temporary,DEPLOY_TEST_LOG:log,DEPLOY_TEST_SNAPSHOT:snapshot,...extra}})};
}

test('one-command deploy packages the checkout, uploads it, and invokes the installer over SSH',t=>{
 const f=fixture(t),result=f.run();assert.equal(result.status,0,result.stderr);
 const calls=f.calls();assert.deepEqual(calls.map(call=>call.tool),['ssh','scp','ssh']);
 assert.equal(calls[0].args[0],'oldbook');assert.match(calls[1].args[2],/^oldbook:\/home\/mikeb\/Projects\/wordsmith-update\./);
 assert.deepEqual(calls[2].args.slice(0,2),['-t','oldbook']);assert.match(calls[2].args[2],/^sudo sh '\/home\/mikeb\/Projects\/wordsmith-update\.test123\/install\.sh' '\/home\/mikeb\/Projects\/wordsmith-update\.test123' && rm -rf /);
 for(const name of ['wordsmith.html','wordsmith-sw.js'])assert.deepEqual(fs.readFileSync(path.join(f.snapshot,name)),fs.readFileSync(path.join(root,name)));
 for(const name of ['server.cjs','engine.js','palette.js','enable1.txt','manifest.webmanifest','package.json','package-lock.json','ComicShanns-Bold.woff2','ComicShanns-LICENSE.md'])assert.deepEqual(fs.readFileSync(path.join(f.snapshot,name)),fs.readFileSync(path.join(root,'backoffice/wordsmith',name)));
 assert.deepEqual(fs.readFileSync(path.join(f.snapshot,'ComicMono-Regular.woff')),fs.readFileSync(path.join(root,'fonts/ComicMono-Regular.woff')));
 for(const name of ['qrcode.cjs','qrcode.LICENSE.txt'])assert.deepEqual(fs.readFileSync(path.join(f.snapshot,name)),fs.readFileSync(path.join(root,'backoffice/wordsmith/vendor',name)));
 for(const letter of 'abcdefghijklmnopqrstuvwxyz')assert(fs.statSync(path.join(f.snapshot,'definitions',letter+'.json')).size>0);
 for(const name of ['favicon.svg','favicon.ico','apple-touch-icon.png','icon-192.png','icon-512.png','icon-maskable-512.png'])assert(fs.statSync(path.join(f.snapshot,'icons',name)).size>0);
 assert.deepEqual(fs.readFileSync(path.join(f.snapshot,'install.sh')),fs.readFileSync(path.join(root,'backoffice/wordsmith/update-phone-oldbook.sh')));
 for(const name of ['games.jsonl','vapid.json','activity.json','.env','node_modules'])assert(!fs.existsSync(path.join(f.snapshot,name)),name+' entered the release');
 assert.deepEqual(fs.readdirSync(f.temporary),[],'Local staging directory was left behind');
});

test('dry run prepares the package without contacting Oldbook',t=>{
 const f=fixture(t),result=f.run(['--dry-run']);assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/nothing uploaded or installed/);assert.deepEqual(f.calls(),[]);assert.deepEqual(fs.readdirSync(f.temporary),[]);
});

test('failed upload cannot run the installer, and a failed install is reported',t=>{
 const upload=fixture(t),failedUpload=upload.run([],{DEPLOY_TEST_FAIL_UPLOAD:'1'});assert.equal(failedUpload.status,8);assert.deepEqual(upload.calls().map(call=>call.tool),['ssh','scp']);assert.deepEqual(fs.readdirSync(upload.temporary),[]);
 const install=fixture(t),failedInstall=install.run([],{DEPLOY_TEST_FAIL_INSTALL:'1'});assert.equal(failedInstall.status,9);assert.deepEqual(fs.readdirSync(install.temporary),[]);
});
