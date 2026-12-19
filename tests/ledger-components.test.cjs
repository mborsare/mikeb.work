// Run with Node and Playwright installed: node --test tests/ledger-components.test.cjs
// Optional: LEDGER_PLAYWRIGHT_MODULE and LEDGER_BROWSER_EXECUTABLE select local tooling.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {chromium}=require(process.env.LEDGER_PLAYWRIGHT_MODULE||'playwright');
const html=fs.readFileSync(path.join(__dirname,'../ledger.html'),'utf8');
let browser,server,base;
before(async()=>{
  server=http.createServer((request,response)=>{
    const baseline=request.url==='/baseline'&&process.env.LEDGER_BASELINE;
    response.setHeader('Content-Type','text/html; charset=utf-8');
    response.end(baseline?fs.readFileSync(process.env.LEDGER_BASELINE):html);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  base=`http://127.0.0.1:${server.address().port}`;
  browser=await chromium.launch({headless:true,...(process.env.LEDGER_BROWSER_EXECUTABLE?{executablePath:process.env.LEDGER_BROWSER_EXECUTABLE}:{})});
});
after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve));});
async function open(options={}){
  const context=await browser.newContext({viewport:{width:1280,height:900},...options});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base);await page.waitForFunction(()=>document.querySelectorAll('#record-list>li').length>0);
  return {context,page,errors};
}
async function snapshot(page){
  return page.evaluate(()=>({
    count:document.querySelector('#table-count').textContent,
    totals:document.querySelector('.ledger-totals').textContent.replace(/\s+/g,' ').trim(),
    records:[...document.querySelectorAll('.trade-record')].map(card=>({key:card.dataset.recordKey,values:card.querySelector('.record-values').textContent,paths:[...card.querySelectorAll('.sparkline-line:not(.replay-ghost)')].map(p=>p.getAttribute('d'))})),
    plot:[...document.querySelectorAll('#net-sparklines .sparkline-line')].map(p=>p.getAttribute('d')),
  }));
}
test('components preserve ledger data, chart paths, totals and unique DOM hooks',async()=>{
  const {context,page,errors}=await open();
  try{
    const tags=['height-roller','ledger-popover','ledger-stat','replay-transport','ledger-chart','ledger-trade','ledger-sessions','ledger-accounts','trade-hit-picker'];
    assert(await page.evaluate(tags=>tags.every(tag=>!!customElements.get(tag)),tags));
    assert.equal(await page.locator('height-roller').count(),2);
    const ids=await page.locator('[id]').evaluateAll(nodes=>nodes.map(n=>n.id));assert.equal(new Set(ids).size,ids.length);
    assert((await page.locator('ledger-trade').count())>0);
    if(process.env.LEDGER_BASELINE){
      const old=await context.newPage();await old.goto(base+'/baseline');await old.waitForFunction(()=>document.querySelectorAll('#record-list>li').length>0);
      assert.deepEqual(await snapshot(page),await snapshot(old));await old.close();
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('both rollers stretch, drag, reset, exceed former limits and restore saved sizes',async()=>{
  const {context,page,errors}=await open();
  try{
    for(const id of ['summary-density','row-density']){
      const knob=page.locator('#'+id),roller=page.locator(`height-roller[control-id="${id}"]`),reset=roller.locator('.height-reset');
      await knob.scrollIntoViewIfNeeded();const rect=await knob.boundingBox();assert(rect.width>900,`${id} fills its parent`);
      await knob.focus();for(let i=0;i<20;i++)await page.keyboard.press('ArrowRight');
      assert(Number(await knob.getAttribute('aria-valuenow'))>275);assert.match(await roller.locator('#'+id+'-value').textContent(),/^\d+%$/);
      await page.reload();await page.waitForSelector('#'+id);assert(Number(await page.locator('#'+id).getAttribute('aria-valuenow'))>275);
      await page.locator(`height-roller[control-id="${id}"] .height-reset`).click();assert.equal(await page.locator('#'+id).getAttribute('aria-valuenow'),'100');
      await page.locator('#'+id).focus();for(let i=0;i<15;i++)await page.keyboard.press('ArrowLeft');assert(Number(await page.locator('#'+id).getAttribute('aria-valuenow'))<52);
      await page.keyboard.press('Home');assert.equal(await page.locator('#'+id).getAttribute('aria-valuenow'),'100');
      await page.locator('#'+id).hover();const box=await page.locator('#'+id).boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+36,box.y+box.height/2,{steps:4});await page.mouse.up();assert(Number(await page.locator('#'+id).getAttribute('aria-valuenow'))>100,JSON.stringify({id,box,state:await page.locator('#'+id).evaluate(n=>({value:n.getAttribute('aria-valuenow'),target:document.elementFromPoint(n.getBoundingClientRect().x+n.clientWidth/2,n.getBoundingClientRect().y+n.clientHeight/2)?.outerHTML.slice(0,180)}))}));
      await page.locator(`height-roller[control-id="${id}"] .height-reset`).click();
    }
    // Reconnecting a component must neither duplicate controls nor bind events twice.
    await page.evaluate(()=>{const node=document.querySelector('height-roller');const parent=node.parentNode,next=node.nextSibling;node.remove();parent.insertBefore(node,next);});
    await page.locator('#summary-density').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#summary-density').getAttribute('aria-valuenow'),'120');
    assert.equal(await page.locator('height-roller[control-id="summary-density"] .height-reset').count(),1);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('inline hit choices save and clear without opening trade details',async()=>{
  const {context,page,errors}=await open();
  try{
    let mark=page.locator('.hit-mark').first();
    const markBox=await mark.boundingBox(),gripBox=await page.locator('.row-grip').first().boundingBox();assert(gripBox.x>markBox.x);assert(Math.abs(markBox.y-gripBox.y)<5);
    await mark.click();
    const popup=page.locator('ledger-popover.hit-popover:popover-open');
    assert.deepEqual(await popup.locator('button').allTextContents(),['1B · Single','2B · Double','3B · Triple','HR · Home Run','K · Strikeout','BB · Walk','Unmarked']);
    await popup.getByRole('button',{name:'1B · Single',exact:true}).click();assert.equal(await mark.textContent(),'1B');assert.equal(await page.locator('#trade-dialog').evaluate(n=>n.open),false);
    await page.reload();await page.waitForSelector('.hit-mark');mark=page.locator('.hit-mark').first();assert.equal(await mark.textContent(),'1B');
    for(const [name,value] of [['2B · Double','2B'],['3B · Triple','3B'],['HR · Home Run','HR'],['K · Strikeout','K'],['BB · Walk','BB'],['Unmarked','⚾']]){
      await mark.click();await page.locator('ledger-popover.hit-popover:popover-open').getByRole('button',{name,exact:true}).click();assert.equal(await mark.textContent(),value);
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('account and session selection, sorting, reordering and innings toggle still work',async()=>{
  const {context,page,errors}=await open();
  try{
    const count=await page.locator('#record-list>li').count();
    await page.locator('#account-trigger').click();await page.locator('#account-filters').getByRole('button',{name:'None',exact:true}).click();assert.equal(await page.locator('#record-list>li').count(),0);
    await page.locator('#account-filters').getByRole('button',{name:'All',exact:true}).click();assert.equal(await page.locator('#record-list>li').count(),count);await page.keyboard.press('Escape');
    await page.locator('#session-filters [data-session-date]').first().click();assert.equal(await page.locator('#record-list>li').count(),0);await page.locator('#session-filters [data-all-sessions]').click();assert.equal(await page.locator('#record-list>li').count(),count);
    await page.locator('#toggle-summary-chart').click();assert.equal(await page.locator('#summary-chart').isVisible(),false);assert.equal(await page.locator('#toggle-summary-chart .eye-slash').count(),1);await page.locator('#toggle-summary-chart').click();assert.equal(await page.locator('#summary-chart').isVisible(),true);
    await page.locator('[data-sort-key="netPnl"]').click();assert.equal(await page.locator('[data-sort-key="netPnl"]').getAttribute('aria-pressed'),'true');
    const first=await page.locator('.trade-record').first().getAttribute('data-record-key');await page.locator('.row-grip').first().focus();await page.keyboard.press('ArrowDown');assert.equal(await page.locator('.trade-record').nth(1).getAttribute('data-record-key'),first);
    await page.reload();await page.waitForSelector('.trade-record');assert.equal(await page.locator('.trade-record').nth(1).getAttribute('data-record-key'),first);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('trade details, replay transport, loop and text dimming still work',async()=>{
  const {context,page,errors}=await open();
  try{
    await page.locator('.record-button').first().click();const dialog=page.locator('#trade-dialog');assert(await dialog.evaluate(n=>n.open));
    assert.equal(await dialog.locator('ledger-chart').count(),1);assert.equal(await dialog.locator('trade-hit-picker').count(),1);assert((await dialog.locator('ledger-stat').count())>0);
    const transport=dialog.locator('replay-transport');assert.equal(await transport.locator('button').count(),5);
    await transport.getByRole('button',{name:'Fast forward to end',exact:true}).click();await transport.getByRole('button',{name:'Rewind to beginning',exact:true}).click();await transport.getByRole('button',{name:'Play',exact:true}).click();await transport.getByRole('button',{name:'Pause',exact:true}).click();
    await dialog.getByRole('button',{name:'Loop trade replays',exact:true}).click();assert.equal(await dialog.locator('[data-loop-replays]').getAttribute('aria-pressed'),'true');
    await dialog.locator('[data-dim-trade-text]').click();assert(await page.locator('body').evaluate(n=>n.classList.contains('trade-text-dimmed')));assert.equal(await page.locator('.ledger-totals').evaluate(n=>getComputedStyle(n).opacity),'0.1');await page.keyboard.press('Escape');assert.equal(await dialog.evaluate(n=>n.open),false);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('mobile chart permits native scrolling, pickers fit and totals stick',async()=>{
  const {context,page,errors}=await open({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
    assert.equal(await page.locator('.summary-bleed').evaluate(n=>getComputedStyle(n).touchAction),'pan-y pinch-zoom');
    await page.locator('#summary-density').evaluate(n=>{n.focus();for(let i=0;i<15;i++)n.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));});
    const chart=page.locator('.summary-bleed');assert((await chart.boundingBox()).height>844);
    const client=await context.newCDPSession(page);await page.evaluate(()=>scrollTo(0,300));
    const y=await page.evaluate(()=>scrollY);await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:190,y:650}]});
    for(let step=1;step<=8;step++){await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:190,y:650-step*45}]});await page.waitForTimeout(20);}
    await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(200);assert((await page.evaluate(()=>scrollY))>y+100);assert.equal(await page.locator('.timeline-brush').isVisible(),false);
    await page.locator('.hit-mark').first().tap();const popup=page.locator('.hit-popover:popover-open'),box=await popup.boundingBox();assert(box.x>=0&&box.x+box.width<=390);await popup.getByRole('button',{name:'HR · Home Run',exact:true}).tap();assert.equal(await page.locator('.hit-mark').first().textContent(),'HR');
    await page.locator('.trade-record').nth(8).scrollIntoViewIfNeeded();assert(Math.abs((await page.locator('.sticky-ledger-overview').boundingBox()).y)<2);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('trade charts have no background grid or added horizontal guides at any height',async()=>{
  const {context,page,errors}=await open();
  try{
    const plot=page.locator('.trade-path-preview .chart-plot').first();
    const style=()=>plot.evaluate(n=>({size:getComputedStyle(n).backgroundSize,image:getComputedStyle(n).backgroundImage,height:n.getBoundingClientRect().height}));
    const before=await style();assert.equal(await plot.locator('..').evaluate(n=>getComputedStyle(n).marginTop),'0px');assert.equal(await page.locator('#net-sparklines figcaption').count(),0);assert.equal(before.image,'none');assert.equal(await page.locator('.trade-level-guides line').count(),0);
    await page.locator('#row-density').evaluate(n=>{n.focus();for(let i=0;i<10;i++)n.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));});
    const after=await style();assert.equal(await plot.locator('..').evaluate(n=>getComputedStyle(n).marginTop),'0px');assert.equal(after.size,before.size);assert(after.height>before.height);
    assert.equal(await page.locator('.summary-bleed').evaluate(n=>getComputedStyle(n).backgroundImage),'none');
    await page.locator('.record-button').first().click();assert.equal(await page.locator('#trade-dialog .chart-plot').evaluate(n=>getComputedStyle(n).backgroundImage),'none');assert.equal(await page.locator('#trade-dialog .trade-level-guides line').count(),0);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('imports and marks survive reload; Clear requires confirmation and cancels outside',async()=>{
  const {context,page,errors}=await open();
  try{
    const sample=await page.locator('#ledger-session-sample').textContent();
    await page.locator('#files').setInputFiles({name:'component-check.jsonl',mimeType:'application/json',buffer:Buffer.from(sample)});
    await page.waitForFunction(()=>document.querySelector('#ledger-onboarding').hidden&&document.querySelectorAll('#record-list>li').length>0);
    const count=await page.locator('#record-list>li').count();
    await page.locator('.hit-mark').first().click();await page.locator('.hit-popover:popover-open').getByRole('button',{name:'K · Strikeout',exact:true}).click();
    await page.reload();await page.waitForSelector('.hit-mark');assert.equal(await page.locator('#record-list>li').count(),count);assert.equal(await page.locator('.hit-mark').first().textContent(),'K');
    const choices=page.locator('#clear-action-choices');
    await page.locator('#clear-files').click();assert.equal(await page.locator('#record-list>li').count(),count);assert(await choices.isVisible());
    await choices.getByRole('button',{name:'Cancel clear',exact:true}).click();assert.equal(await choices.isVisible(),false);assert.equal(await page.locator('#record-list>li').count(),count);
    await page.locator('#clear-files').click();await page.mouse.click(2,2);assert.equal(await choices.isVisible(),false);assert.equal(await page.locator('#record-list>li').count(),count);
    await page.locator('#clear-files').click();await page.keyboard.press('Escape');assert.equal(await choices.isVisible(),false);
    await page.locator('#clear-files').focus();await page.keyboard.press('Enter');assert(await choices.isVisible());
    await choices.getByRole('button',{name:'Confirm clear',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('#record-list>li').length===0);
    await page.reload();await page.waitForFunction(()=>document.querySelector('#ledger-onboarding')&&!document.querySelector('#ledger-onboarding').hidden);assert.equal(await page.locator('#record-list>li').count(),0);
    assert.equal(await page.locator('#time-filter').isVisible(),false);assert.equal(await page.locator('#open-files').isVisible(),false);assert.equal(await page.locator('#clear-files').isVisible(),false);assert.equal(await page.locator('#add-own').isVisible(),true);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('Play brings offscreen charts into view, reveals hidden charts, and leaves visible charts in place',async()=>{
  const {context,page,errors}=await open();
  try{
    await page.emulateMedia({reducedMotion:'reduce'});
    const play=page.locator('replay-transport[data-transport-scope="list"] [data-transport="play"]');
    const visible=()=>page.evaluate(()=>[...document.querySelectorAll('#record-list .trade-sparkline')].some(n=>{const box=n.getBoundingClientRect();return box.height>0&&box.bottom>0&&box.top<innerHeight-80;}));
    await page.locator('#summary-density').evaluate(n=>{n.focus();for(let i=0;i<6;i++)n.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));});
    await page.evaluate(()=>scrollTo(0,0));assert.equal(await visible(),false);await play.click();assert.equal(await visible(),true);
    const position=await page.evaluate(()=>scrollY);await play.click();assert.equal(await page.evaluate(()=>scrollY),position);
    await page.locator('#toggle-event-charts').click();await page.evaluate(()=>scrollTo(0,0));await play.click();assert.equal(await visible(),true);assert.equal(await page.locator('body').evaluate(n=>n.classList.contains('event-charts-hidden')),false);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('palette changes refresh the centered Innings tilt and contrast ink',async()=>{
  const {context,page,errors}=await open();
  try{
    const angles=new Set();
    for(let i=0;i<4;i++){
      const style=await page.locator('#summary-density-label').evaluate(n=>{const label=getComputedStyle(n);return {content:n.textContent,size:label.fontSize,tilt:document.documentElement.style.getPropertyValue('--innings-tilt'),ink:document.documentElement.style.getPropertyValue('--innings-ink')};});
      assert.equal(style.content,'The game');assert.equal(style.size,'10px');assert(style.ink.startsWith('hsl('));assert(Math.abs(parseFloat(style.tilt))<=4);angles.add(style.tilt);
      await page.locator('#toggle-ledger-actions').click();
    }
    assert(angles.size>1);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('Events visibility stays consistent through repeated clicks, palette changes and reloads',async()=>{
  for(const mobile of [false,true]){
    const {context,page,errors}=await open(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{});
    try{
      for(let i=0;i<12;i++){
        const button=page.locator('#toggle-summary-chart');
        if(mobile)await button.tap();else await button.click();
        const expanded=await button.getAttribute('aria-expanded');
        assert.equal(await page.locator('#summary-chart').isVisible(),expanded==='true');
        assert.match(await button.getAttribute('aria-label'),/the game$/);
        if(i===3||i===8)await page.locator('#toggle-ledger-actions').click();
      }
      await page.locator('#toggle-summary-chart').click();assert.equal(await page.locator('#summary-chart').isVisible(),false);
      await page.reload();await page.waitForSelector('#toggle-summary-chart');assert.equal(await page.locator('#summary-chart').isVisible(),false);
      await page.locator('#toggle-summary-chart').click();assert.equal(await page.locator('#summary-chart').isVisible(),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});
test('ledger intersections show constant-size points and snap the chart crosshair to both axes',async()=>{
  const {context,page,errors}=await open();
  try{
    await page.locator('.summary-bleed').scrollIntoViewIfNeeded();
    assert((await page.locator('.ledger-intersection').count())>0);
    const point=await page.locator('.ledger-intersection').evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect(),p=n.closest('.chart-plot').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2,width:b.width,plot:{x:p.x,y:p.y,width:p.width,height:p.height}};}).find(p=>p.x>20&&p.x<innerWidth-30&&p.y>60&&p.y<innerHeight-100));
    assert(point);assert.equal(point.width,18);
    await page.mouse.move(point.x+6,point.y+4);
    await page.waitForSelector('.time-rail .ledger-crosshair.is-snapped');
    assert.equal(await page.locator('.time-rail .cross-time').isVisible(),false);
    assert.equal(await page.locator('.time-rail .cross-value').isVisible(),true);assert.match(await page.locator('.time-rail .cross-value').textContent(),/r$/);
    assert.equal(await page.locator('.time-rail .ledger-crosshair').evaluate(n=>getComputedStyle(n).overflow),'hidden');
    const cursor=await page.locator('.time-rail .ledger-crosshair').evaluate(n=>{const box=n.getBoundingClientRect();return {x:box.left+parseFloat(n.style.getPropertyValue('--cross-x'))/100*box.width,y:box.top+parseFloat(n.style.getPropertyValue('--cross-y'))/100*box.height};});
    const snapped=await page.locator('.ledger-intersection').evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};}));
    assert(snapped.some(p=>Math.abs(cursor.x-p.x)<2&&Math.abs(cursor.y-p.y)<2),JSON.stringify({cursor,point}));
    await page.mouse.move(2,2);await page.waitForSelector('.ledger-crosshair.viewport-crosshair:visible');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('masthead keeps a 48px logo and adjacent inline Add/Clear on desktop and mobile',async()=>{
  for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
    const {context,page,errors}=await open({viewport});
    try{
      const logo=await page.locator('.ledger-wordmark-art').boundingBox(),add=await page.locator('#open-files').boundingBox(),clear=await page.locator('#clear-files').boundingBox();
      assert.equal(logo.height,48);assert(add.x>logo.x+logo.width);assert(clear.x>add.x+add.width);assert(Math.abs(add.y+add.height/2-clear.y-clear.height/2)<2);assert(clear.x+clear.width<=viewport.width);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});
test('game cursor and zoom drag cover empty graphic space above the short SVG',async()=>{
  const {context,page,errors}=await open();
  try{
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.locator('#summary-density').focus();for(let i=0;i<10;i++)await page.keyboard.press('ArrowLeft');
    await page.locator('.time-range').scrollIntoViewIfNeeded();
    const rail=await page.locator('.time-rail').boundingBox(),svg=await page.locator('.summary-bleed').boundingBox();assert(rail.height>svg.height);
    const x=rail.x+rail.width*.3,y=rail.y+8;assert(y<svg.y);
    await page.mouse.move(x,y);await page.waitForSelector('.time-rail .ledger-crosshair:visible');
    const cursor=await page.locator('.time-rail .ledger-crosshair').boundingBox();assert(Math.abs(cursor.height-rail.height)<1);assert.equal(await page.locator('.ledger-crosshair.viewport-crosshair').count(),0);
    assert(Math.abs(rail.width-svg.width)<2);
    await page.mouse.down();await page.mouse.move(x+rail.width*.25,y,{steps:5});assert.equal(await page.locator('.timeline-brush').isVisible(),true);await page.mouse.up();
    await page.waitForFunction(()=>!document.querySelector('#time-reset').hidden);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('guide ink remains palette-aware with 15 percent previews',async()=>{
  const {context,page,errors}=await open();
  try{
    const check=()=>page.locator('.trade-record').first().evaluate(n=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d');
      const rgb=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3).map(x=>x/255);};
      const luminance=rgb=>rgb.map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
      const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
      const root=getComputedStyle(document.documentElement),base=rgb(root.getPropertyValue('--bg')),grid=rgb(root.getPropertyValue('--chart-grid'));
      return [...document.querySelectorAll('.trade-record')].slice(0,2).map(card=>{
        const color=getComputedStyle(card).backgroundColor,paper=/rgba\(.* 0\)|rgba\(0, 0, 0, 0\)/.test(color)?base:rgb(color),ghost=rgb(getComputedStyle(card.querySelector('.replay-ghost')).color);
        return {grid:contrast(grid,paper),path:contrast(ghost,paper),opacity:getComputedStyle(card.querySelector('.replay-ghost')).opacity,image:getComputedStyle(card.querySelector('.chart-plot')).backgroundImage};
      });
    });
    for(let i=0;i<8;i++){
      await page.locator('#toggle-ledger-actions').click();
      for(const row of [0,1]){
        await page.locator('.trade-record').nth(row).hover();
        for(const result of await check()){assert(result.grid>=3,JSON.stringify(result));assert.equal(result.opacity,'0.15');assert.equal(result.image,'none');}
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('clicking a game point scrolls to its at-bat without opening details or zooming',async()=>{
  const {context,page,errors}=await open();
  try{
    await page.emulateMedia({reducedMotion:'reduce'});
    const dot=page.locator('button.ledger-intersection').first(),key=await dot.getAttribute('data-at-bat-key');
    await dot.scrollIntoViewIfNeeded();const point=await dot.boundingBox();await page.mouse.click(point.x+point.width/2,point.y+point.height/2);
    const target=page.locator('.trade-record').filter({has:page.locator('.record-button:focus')});
    assert.equal(await target.getAttribute('data-record-key'),key);
    const box=await target.boundingBox();assert(box.y<900&&box.y+box.height>0);assert.equal(await page.locator('#trade-dialog').evaluate(n=>n.open),false);
    assert.equal(await page.locator('#time-reset').evaluate(n=>n.hidden),true);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
test('scale percentages sit beside Reset and range handles fade only behind the R readout',async()=>{
  const {context,page,errors}=await open();
  try{
    for(const id of ['summary-density','row-density']){
      await page.locator('#'+id).focus();await page.keyboard.press('ArrowRight');
      const control=page.locator(`height-roller[control-id="${id}"]`),value=await control.locator('#'+id+'-value').boundingBox(),reset=await control.locator('.height-reset').boundingBox(),knob=await control.locator('#'+id).boundingBox();
      assert(value.x>=knob.x+knob.width);assert(reset.x>=value.x+value.width);
      await control.locator('.height-reset').click();
    }
    await page.locator('.time-range').scrollIntoViewIfNeeded();
    const input=await page.locator('#time-end').boundingBox(),rail=await page.locator('.time-rail').boundingBox();
    await page.mouse.move(rail.x+rail.width*.3,input.y+input.height/2);
    await page.waitForFunction(()=>document.querySelector('#time-end').classList.contains('r-label-overlap'));
    assert.equal(await page.locator('.time-rail .cross-value').evaluate(n=>getComputedStyle(n).opacity),'1');
    await page.mouse.move(2,2);await page.waitForFunction(()=>!document.querySelector('#time-end').classList.contains('r-label-overlap'));
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('at-bat charts fill their row height without a separate top lane',async()=>{
  const {context,page,errors}=await open();
  try{
    for(let size=0;size<2;size++){
      const box=await page.locator('.trade-record.has-event-chart').first().evaluate(card=>{const row=card.getBoundingClientRect(),chart=card.querySelector('.chart-frame').getBoundingClientRect();return {top:chart.top-row.top,bottom:row.bottom-chart.bottom,margin:getComputedStyle(card.querySelector('.chart-frame')).marginTop};});
      assert(box.top<=5,JSON.stringify(box));assert(box.bottom<=5,JSON.stringify(box));assert.equal(box.margin,'0px');
      await page.locator('#row-density').focus();for(let i=0;i<5;i++)await page.keyboard.press('ArrowRight');
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});
