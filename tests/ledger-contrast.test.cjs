const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../ledger.html'),'utf8');
const helpers=html.slice(html.indexOf('    function paletteRgb('),html.indexOf('    function syncInningsInk('));
const context=vm.createContext({});vm.runInContext(helpers,context);
const ratio=(a,b)=>{const x=context.rgbLuminance(a),y=context.rgbLuminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
const tint=(rgb,seal)=>rgb.map((channel,i)=>channel*.95+seal[i]*.05);
test('Innings ink preserves palette hue and meets AA on plain and selection-tinted backgrounds',()=>{
  let checked=0;
  for(let hue=0;hue<360;hue+=15)for(const saturation of [5,25,30,70])for(const lightness of [3,8,14,82,88,94]){
    const background=[hue,saturation,lightness];
    for(const accentLight of [20,45,85,92]){
      const accent=[(hue+135)%360,80,accentLight],css=context.accessibleInningsInk(background,accent);
      const parts=css.match(/hsl\(([\d.]+), ([\d.]+)%, ([\d.]+)%\)/);assert(parts,css);
      assert.equal(Number(parts[1]),hue);assert.equal(Number(parts[2]),saturation);
      const ink=context.paletteRgb(...parts.slice(1).map(Number)),paper=context.paletteRgb(...background),seal=context.paletteRgb(...accent);
      const minimum=lightness<=14?7:4.5;
      assert(ratio(ink,paper)>=minimum,`${background}: plain contrast`);
      assert(ratio(tint(ink,seal),tint(paper,seal))>=minimum,`${background}: selected contrast`);
      if(lightness>=82)assert(Number(parts[3])<lightness,'Light palettes keep darker ink');
      checked++;
    }
  }
  assert.equal(checked,2304);
});
test('grid and recorded paths meet contrast across normal, striped and hovered palette surfaces',()=>{
  let checked=0;
  for(let hue=0;hue<360;hue+=15)for(const saturation of [5,25,30,70])for(const lightness of [3,8,14,82,88,94])for(const accentHue of [(hue+90)%360,(hue+210)%360]){
    const dark=lightness<50,background=[hue,saturation,lightness],accent=[accentHue,70,dark?85:30],foreground=[hue,30,dark?88:12];
    const paper=context.paletteRgb(...background),seal=context.paletteRgb(...accent),text=context.paletteRgb(...foreground);
    const surfaces=[paper,paper.map((v,i)=>v*.95+text[i]*.05),paper.map((v,i)=>v*.88+seal[i]*.12)];
    for(const [target,minimum] of [[3.15,3],[4.6,4.5]]){
      const css=context.accessibleChartInk(background,accent,foreground,target),match=css.match(/hsl\(([\d.]+), ([\d.]+)%, ([\d.]+)%\)/);
      const ink=match?context.paletteRgb(...match.slice(1).map(Number)):css==='#ffffff'?[1,1,1]:[0,0,0];
      for(const surface of surfaces)assert(ratio(ink,surface)>=minimum,`${background}: ${css} at ${minimum}`);
    }
    checked++;
  }
  assert.equal(checked,1152);
});
