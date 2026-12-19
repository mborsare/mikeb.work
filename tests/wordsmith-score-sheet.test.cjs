const {test}=require('node:test'),assert=require('node:assert/strict');

test('score sheet keeps both players running totals, including live moves and final deductions',
 {skip:!process.env.WORDSMITH_PLAYWRIGHT_MODULE},async()=>{
 const {chromium}=require(process.env.WORDSMITH_PLAYWRIGHT_MODULE),browser=await chromium.launch({headless:true,executablePath:process.env.WORDSMITH_BROWSER_EXECUTABLE});
 try{
  const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true});
  await page.goto((process.env.WORDSMITH_BROWSER_URL||'http://127.0.0.1:9091')+'/wordsmith.html');await page.waitForFunction(()=>game?.board&&dictionary!==null);await page.waitForSelector('#session-loader',{state:'detached'});
  await page.evaluate(()=>{game={...game,me:0,turn:0,players:[{name:'Mike'},{name:'Ashley'}],scores:[10,6],history:[{kind:'play',player:0,words:['CAT'],score:10},{kind:'play',player:1,words:['CATS'],score:6},{kind:'pass',player:0,score:0},{kind:'swap',player:1,score:0,count:2}]};render();});await page.locator('#score').click();
  const totals=()=>page.locator('#score-history li').evaluateAll(rows=>rows.map(row=>[...row.querySelectorAll('.running-total .score-total')].map(node=>Number(node.textContent))));
  assert.deepEqual(await totals(),[[10,6],[10,6],[10,6],[10,0]]);assert.equal(await page.locator('#history-other').textContent(),'Ashley');assert.equal(await page.locator('#score-totals').count(),0);assert.equal(await page.locator('#score-title').textContent(),'Game state');
  await page.evaluate(()=>{game.history.push({kind:'play',player:0,words:['AA'],score:3});game.scores=[13,6];render();});assert.equal(await page.locator('#score-sheet').evaluate(node=>node.open),true);assert.deepEqual((await totals())[0],[13,6]);assert.equal(await page.locator('#score-history li').count(),5);assert.equal(await page.locator('#score-history li').first().locator('.running-total').first().locator('.score-delta').textContent(),'+3');assert.equal(await page.locator('#score-history li').first().locator('.move-info .score-delta,.move-info .move-score').count(),0);assert.equal(await page.locator('.move-info').first().evaluate(node=>getComputedStyle(node).textAlign),'center');const history=await page.locator('#score-history').boundingBox(),actions=await page.locator('#details').boundingBox();assert(actions.y>=history.y+history.height);
  await page.evaluate(()=>{game.history.push({kind:'settlement',deductions:[3,4]});game.scores=[10,2];game.phase='finished';game.winner=0;render();});assert.deepEqual((await totals()).slice(0,2),[[10,2],[13,6]]);assert.match(await page.locator('#score-history li').first().textContent(),/Rack deductions/);await page.screenshot({path:'/tmp/wordsmith-score-gutters.png'});
  await page.evaluate(()=>{game.me=1;render();});assert.equal(await page.locator('#history-other').textContent(),'Mike');assert.deepEqual((await totals()).slice(0,2),[[2,10],[6,13]]);assert.equal(await page.locator('#score-totals').count(),0);
 }finally{await browser.close();}
});
