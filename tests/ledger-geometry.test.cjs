const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../ledger.html'),'utf8');
const source=html.slice(html.indexOf('  function ledgerIntersections('),html.indexOf('  class LedgerChart'));
const context=vm.createContext({});vm.runInContext(source,context);
test('horizontal guides mark every crossing and deduplicate shared event vertices',()=>{
  const points=context.ledgerIntersections([[0,0],[1,10],[2,0]],[{minute:1,net:10},{minute:2,net:0},{minute:.5,net:5}]);
  assert(points.some(p=>p.time===.5&&p.net===5));assert(points.some(p=>p.time===1.5&&p.net===5));
  assert.equal(points.filter(p=>p.time===1&&p.net===10).length,1);
  const flat=context.ledgerIntersections([[0,5],[1,5],[2,5]],[{minute:1,net:5}]);assert.equal(flat.length,1);
});
test('snapping uses two axes and a fixed pixel radius independent of chart dimensions',()=>{
  const points=[{x:.2,y:.3,time:1,net:5},{x:.8,y:.7,time:2,net:10}];
  assert.equal(context.nearestLedgerPoint(points,.207,.306,1000,300)?.net,5);
  assert.equal(context.nearestLedgerPoint(points,.23,.3,1000,300),null);
  assert.equal(context.nearestLedgerPoint(points,.207,.306,3000,900),null);
  assert.equal(context.nearestLedgerPoint(points,.202,.302,3000,900)?.net,5);
});

test('Y snapping uses only existing levels and a constant pixel threshold',()=>{
  const levels=[{y:.2,net:10},{y:.5,net:0},{y:.8,net:-10}];
  assert.equal(context.nearestLedgerLevel(levels,.215,300)?.net,10);
  assert.equal(context.nearestLedgerLevel(levels,.3,300),null);
  assert.equal(context.nearestLedgerLevel(levels,.215,900),null);
  assert.equal(context.nearestLedgerLevel([],0,300),null);
});

test('rolling median suppresses isolated spikes while preserving times and entry/exit values',()=>{
  const input=[[0,0],[1,2],[2,2],[3,100],[4,2],[5,2],[6,7]],copy=JSON.stringify(input);
  const smooth=context.medianTradeSamples(input);
  assert.equal(smooth[3][1],2);assert.equal(smooth[0][1],0);assert.equal(smooth.at(-1)[1],7);
  assert(smooth.length<=15);assert(smooth.every(point=>input.some(original=>original[0]===point[0])));assert.equal(JSON.stringify(input),copy);
});

test('dense jagged samples produce only broad median anchors',()=>{
  const input=Array.from({length:200},(_,i)=>[i,i*.1+(i%2?2:-2)]),smooth=context.medianTradeSamples(input);
  assert.equal(smooth.length,15);assert.equal(smooth[0][0],0);assert.equal(smooth.at(-1)[0],199);
});
