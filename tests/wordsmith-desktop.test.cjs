const {test}=require('node:test'),assert=require('node:assert/strict');

test('desktop table fills the rack-to-footer space and accepts tiles near its bottom',
 {skip:!process.env.WORDSMITH_PLAYWRIGHT_MODULE},async()=>{
 const {chromium}=require(process.env.WORDSMITH_PLAYWRIGHT_MODULE),browser=await chromium.launch({headless:true,executablePath:process.env.WORDSMITH_BROWSER_EXECUTABLE});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:1400}});
  await page.goto((process.env.WORDSMITH_BROWSER_URL||'http://127.0.0.1:9091')+'/wordsmith.html');await page.waitForFunction(()=>game?.board&&dictionary!==null);await page.waitForSelector('#session-loader',{state:'detached'});
  const table=await page.locator('#tile-table').boundingBox(),actions=await page.locator('#rack-actions').boundingBox(),footer=await page.locator('.footer').boundingBox();assert(table.height>350,'Desktop table remains artificially capped');assert(table.y>=actions.y+actions.height);assert(Math.abs(footer.y-table.y-table.height)<=8,'Unused vertical space below the table');
  const source=await page.locator('.rack-tile').first().boundingBox();await page.mouse.move(source.x+source.width/2,source.y+source.height/2);await page.mouse.down();await page.mouse.move(table.x+100,table.y+table.height-40,{steps:15});await page.mouse.up();await page.waitForSelector('.table-tile');await page.waitForFunction(()=>document.querySelector('.table-tile').getAnimations().length===0);
  const placed=await page.locator('.table-tile').boundingBox();assert(placed.y>table.y+250,'Lower table area rejected a tile');assert(placed.y+placed.height<=table.y+table.height+.1);await page.screenshot({path:'/tmp/wordsmith-desktop-full-table.png'});
  await page.setViewportSize({width:1280,height:950});await page.waitForFunction(()=>{const table=document.getElementById('tile-table').getBoundingClientRect(),footer=document.querySelector('.footer').getBoundingClientRect();return Math.abs(footer.top-table.bottom)<=8&&table.height>=tableTileSize(table.width);});assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),true);
 }finally{await browser.close();}
});
