const {test}=require('node:test'),assert=require('node:assert/strict');

test('forgiving touch drops, crossword definitions, and 150ms feedback',
 {skip:!process.env.WORDSMITH_PLAYWRIGHT_MODULE},async()=>{
 const {chromium}=require(process.env.WORDSMITH_PLAYWRIGHT_MODULE),browser=await chromium.launch({headless:true,executablePath:process.env.WORDSMITH_BROWSER_EXECUTABLE});
 try{
  const context=await browser.newContext({viewport:{width:375,height:812},isMobile:true,hasTouch:true}),page=await context.newPage();
  let view={phase:'playing',id:'drop-zones',me:0,turn:0,version:0,players:[{name:'Mike'},{name:'Ashley'}],board:Array(225).fill(null),rack:['C','A','T','E','R','S','?'],rackCounts:[7,7],bagCount:86,scores:[0,0],history:[]};
  await page.addInitScript(()=>{window.EventSource=class{addEventListener(){}close(){}};});
  await page.route('**/api/wordsmith**',route=>route.fulfill({json:view}));
  await page.goto((process.env.WORDSMITH_BROWSER_URL||'http://127.0.0.1:9091')+'/wordsmith.html?private');await page.waitForFunction(()=>game?.phase==='playing'&&dictionary!==null);await page.waitForSelector('#session-loader',{state:'detached'});
  const cdp=await context.newCDPSession(page);
  async function reset(table=false){await page.evaluate(onTable=>{resetDraft();if(onTable)tableTiles=[{rack:0,x:70,y:12}];render();},table);await page.waitForTimeout(170);}
  async function drag(source,x,y){const rect=await page.locator(source).boundingBox(),from={x:rect.x+rect.width/2,y:rect.y+rect.height/2};await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});for(let step=1;step<=12;step++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:from.x+(x-from.x)*step/12,y:from.y+(y-from.y)*step/12}]});await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));const target=await page.evaluate(()=>tileDrag?.target?.rack?'rack':tileDrag?.target?.table?'table':tileDrag?.target?.index!==undefined?'board':null);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});return target;}
  // The entire rack and its nearby edges accept returns, including its former dead bands.
  for(const edge of ['top','bottom','below','left']){
   await reset(true);const rack=await page.locator('#rack').boundingBox();
   const x=edge==='left'?Math.max(2,rack.x-18):rack.x+24,y=edge==='top'?rack.y+2:edge==='bottom'?rack.y+rack.height-2:edge==='below'?rack.y+rack.height+18:rack.y+rack.height/2;
   assert.equal(await drag('.table-tile[data-rack="0"]',x,y),'rack',edge+' rack return missed');
   assert.equal(await page.locator('.table-tile').count(),0);assert.equal(await page.locator('.rack-tile:not(.used)').count(),7);
   const timings=await page.locator('.rack-tile[data-rack="0"] .tile-face').evaluate(node=>node.getAnimations().map(animation=>animation.effect.getTiming().duration));assert(timings.includes(150),'Rack return has no landing animation');
  }
  // Table edges clamp to usable space instead of bouncing an otherwise good drop away.
  for(const edge of ['left','right','above','bottom']){
   await reset();const table=await page.locator('#tile-table').boundingBox();
   const x=edge==='left'?Math.max(2,table.x-18):edge==='right'?Math.min(373,table.x+table.width+18):table.x+100,y=edge==='above'?table.y-12:edge==='bottom'?table.y+table.height+12:table.y+table.height/2;
   assert.equal(await drag('.rack-tile[data-rack="0"]',x,y),'table',edge+' table drop missed');assert.equal(await page.locator('.table-tile').count(),1);await page.waitForTimeout(170);
   const placed=await page.locator('.table-tile').boundingBox();assert(placed.x>=table.x-.1&&placed.x+placed.width<=table.x+table.width+.1);assert(placed.y>=table.y-.1&&placed.y+placed.height<=table.y+table.height+.1);
  }
  // A near miss over occupied squares finds a nearby open square even at fit zoom.
  await reset();const crowded=Array(225).fill(null);for(const index of [96,97,98,111,112,113,126,127,128])crowded[index]={letter:'A',blank:false};view={...view,version:1,board:crowded};await page.evaluate(()=>refresh());
  const occupied=await page.locator('[data-index="112"]').boundingBox();assert.equal(await drag('.rack-tile[data-rack="0"]',occupied.x+occupied.width/2,occupied.y+occupied.height/2+26),'board');assert.equal(await page.locator('.cell.pending').count(),1);const landed=Number(await page.locator('.cell.pending').getAttribute('data-index'));assert(![96,97,98,111,112,113,126,127,128].includes(landed));
  await reset();view={...view,version:2,board:Array(225).fill(null)};await page.evaluate(()=>refresh());
  const corner=await page.locator('[data-index="0"]').boundingBox();assert.equal(await drag('.rack-tile[data-rack="0"]',Math.max(2,corner.x-6),corner.y+corner.height/2+26),'board');assert.equal(await page.locator('[data-index="0"].pending').count(),1);
  await reset();
  // One play forming CAT, ACT and ATE shows all three definitions, primary first.
  const base=Array(225).fill(null);for(const [index,letter] of [[96,'A'],[126,'T'],[98,'A'],[128,'E']])base[index]={letter,blank:false};
  view={...view,version:3,board:base};await page.evaluate(()=>refresh());await page.evaluate(()=>{draft=[{rack:0,index:111},{rack:1,index:112},{rack:2,index:113}];render();});
  await page.waitForFunction(()=>document.querySelectorAll('.definition-entry').length===3);assert.deepEqual(await page.locator('.definition-entry strong').allTextContents(),['CAT','ACT','ATE']);
  const complete=base.slice();for(const [index,letter] of [[111,'C'],[112,'A'],[113,'T']])complete[index]={letter,blank:false};
  view={...view,version:4,board:complete,history:[{kind:'play',player:1,score:20,at:new Date().toISOString(),words:['CAT','ACT','ATE'],placements:[{index:111,letter:'C'},{index:112,letter:'A'},{index:113,letter:'T'}]}]};await page.evaluate(()=>{resetDraft();});await page.evaluate(()=>refresh());
  await page.waitForFunction(()=>document.querySelectorAll('.definition-entry').length===3);const crossing=await page.locator('[data-index="111"]').boundingBox();await page.touchscreen.tap(crossing.x+crossing.width/2,crossing.y+crossing.height/2);await page.waitForFunction(()=>document.querySelectorAll('.definition-entry').length===2);assert.deepEqual(await page.locator('.definition-entry strong').allTextContents(),['CAT','ACT']);
  await page.setViewportSize({width:375,height:724});await page.waitForTimeout(100);assert.equal(await page.locator('#draft-definition').evaluate(node=>getComputedStyle(node).overflowY),'auto');assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),true);await page.screenshot({path:'/tmp/wordsmith-crossword-definitions.png'});
  // Each shuffle visibly moves tiles; banners use their own brief entrance.
  const oldOrder=await page.evaluate(()=>order.slice());await page.locator('#shuffle').click();assert.notDeepEqual(await page.evaluate(()=>order.slice()),oldOrder);assert(await page.locator('.rack-tile:not(.used)').first().evaluate(node=>node.getAnimations().some(animation=>animation.effect.getTiming().duration===150)));
  await page.evaluate(()=>flash('Animation check'));await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));assert(await page.locator('#flash').evaluate(node=>node.getAnimations().some(animation=>animation.effect.getKeyframes().length===3&&animation.effect.getTiming().duration===150)));
  await page.waitForTimeout(180);await page.emulateMedia({reducedMotion:'reduce'});await page.locator('#shuffle').click();assert.equal(await page.locator('.rack-tile:not(.used)').first().evaluate(node=>node.getAnimations().length),0);
 }finally{await browser.close();}
});
