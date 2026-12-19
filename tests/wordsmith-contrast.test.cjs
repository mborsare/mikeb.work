const {test}=require('node:test'),assert=require('node:assert/strict');

test('tile lettering stays AA across palettes, active states and translucent pickup backgrounds',
 {skip:!process.env.WORDSMITH_PLAYWRIGHT_MODULE},async()=>{
 const {chromium}=require(process.env.WORDSMITH_PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({headless:true,executablePath:process.env.WORDSMITH_BROWSER_EXECUTABLE});
 try{
  const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true});
  await page.goto((process.env.WORDSMITH_BROWSER_URL||'http://127.0.0.1:9091')+'/wordsmith.html');
  await page.waitForFunction(()=>game?.board&&dictionary!==null);
  await page.waitForSelector('#session-loader',{state:'detached'});
  const report=await page.evaluate(()=>{
   game.board[97]={letter:'C',blank:false};render();
   const root=document.documentElement,savedStyle=root.getAttribute('style'),savedRandom=Math.random;
   const fixture=document.createElement('div');fixture.className='aa-fixture';fixture.style.cssText='position:fixed;left:-2000px;top:0;width:200px;height:200px';
   const letter='<span class="letter">A</span><span class="points">1</span>';
   fixture.innerHTML='<style>.aa-fixture *,.aa-fixture *::before{animation:none!important;transition:none!important}.aa-fixture .tile-ghost{position:absolute}</style>'+
    '<button class="rack-tile" disabled>'+letter+'</button><button class="rack-tile exchange">'+letter+'</button>'+
    '<button class="table-tile">'+letter+'</button><button class="table-tile exchange">'+letter+'</button>'+
    '<div class="tile-ghost"><div class="tile-ghost-face">'+letter+'</div></div>'+
    '<div class="tile-ghost is-lifted"><div class="tile-ghost-face">'+letter+'</div></div>';
   document.body.append(fixture);
   const board=document.getElementById('board'),boardClass=board.className,pending=board.children[0],pendingClass=pending.className,pendingHTML=pending.innerHTML,occupied=board.children[97],occupiedClass=occupied.className,play=document.getElementById('play'),playDisabled=play.disabled,playAria=play.getAttribute('aria-disabled');
   pending.innerHTML=letter;play.disabled=false;play.setAttribute('aria-disabled','false');
   const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d',{willReadFrequently:true});
   const rgb=css=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=css;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3);};
   const luminance=rgb=>rgb.map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
   const ratio=(ink,fill)=>{const a=luminance(ink),b=luminance(fill);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);};
   let minimum=Infinity,worst='',checks=0,seed=41507;
   const check=(ink,fill,label)=>{const value=ratio(ink,fill);checks++;if(value<minimum){minimum=value;worst=label;}if(value<4.5)throw Error(label+' has '+value.toFixed(3)+':1 contrast');};
   const nodeCheck=(node,label,pseudo=null)=>check(rgb(getComputedStyle(node.querySelector('.letter')).color),rgb(getComputedStyle(node,pseudo).backgroundColor),label);
   Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
   try{
    for(let palette=0;palette<80;palette++){
     applyRandomPalette();syncTileContrast();board.classList.remove('is-planning');
     pending.className='cell pending';nodeCheck(pending,'pending','::before');
     pending.classList.add('word-preview');nodeCheck(pending,'draft highlight','::before');
     pending.className='cell pending';board.classList.add('is-planning');nodeCheck(pending,'off-turn plan','::before');board.classList.remove('is-planning');
     occupied.className='cell occupied word-peek';nodeCheck(occupied,'played word highlight','::before');occupied.className='cell occupied';nodeCheck(occupied,'committed tile','::before');
     for(const selector of ['.rack-tile','.rack-tile.exchange','.table-tile','.table-tile.exchange'])nodeCheck(fixture.querySelector(selector),selector);
     if(getComputedStyle(fixture.querySelector('.rack-tile:disabled')).opacity!=='1')throw Error('Disabled rack letters faded');
     nodeCheck(fixture.querySelector('.tile-ghost:not(.is-lifted) .tile-ghost-face'),'held tile','::before');
     const lifted=fixture.querySelector('.is-lifted .tile-ghost-face'),liftStyle=getComputedStyle(lifted,'::before'),alpha=Number(liftStyle.opacity),fill=rgb(liftStyle.backgroundColor),ink=rgb(getComputedStyle(lifted.querySelector('.letter')).color);
     if(getComputedStyle(lifted).opacity!=='1')throw Error('Lifted lettering is translucent');
     for(const underlay of [0,255])check(ink,fill.map(x=>Math.round(x*alpha+underlay*(1-alpha))),'lift over '+underlay);
     pending.className='cell drop-target';check(rgb(getComputedStyle(pending,'::after').color),rgb(getComputedStyle(pending).backgroundColor),'landing preview');
     pending.className='cell pending drop-target';check(rgb(getComputedStyle(pending,'::after').color),rgb(getComputedStyle(pending,'::before').backgroundColor),'pending landing preview');
     const playFill=rgb(getComputedStyle(play).backgroundColor),accent=rgb(getComputedStyle(fixture.querySelector('.tile-ghost-face'),'::before').backgroundColor);
     if(playFill.some((x,i)=>x!==accent[i]))throw Error('Play lost its solid accent fill');
     check(rgb(getComputedStyle(play).color),playFill,'Play label');
    }
    return {palettes:80,checks,minimum,worst};
   }finally{
    Math.random=savedRandom;root.setAttribute('style',savedStyle);fixture.remove();pending.className=pendingClass;pending.innerHTML=pendingHTML;occupied.className=occupiedClass;board.className=boardClass;play.disabled=playDisabled;play.setAttribute('aria-disabled',playAria);
   }
  });
  console.log('Tile letter AA:',JSON.stringify(report));assert(report.minimum>=4.5);
 }finally{await browser.close();}
});
