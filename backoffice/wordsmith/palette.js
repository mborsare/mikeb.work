// Palette system copied from ledger.html; shares ledger.palette.v1.

    function paletteRgb(h,s,l){
      s/=100;l/=100;
      const a=s*Math.min(l,1-l);
      return [0,8,4].map(n=>{const k=(n+h/30)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1));});
    }
    function rgbLuminance(rgb){
      const linear=rgb.map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
      return .2126*linear[0]+.7152*linear[1]+.0722*linear[2];
    }
    function paletteLuminance(h,s,l){return rgbLuminance(paletteRgb(h,s,l));}
    function accessibleInningsInk(background,accent){
      const page=paletteRgb(...background),seal=paletteRgb(...accent),target=rgbLuminance(paletteRgb(...background))<.179?7:4.55;
      const mix=(ink,paper)=>ink.map((channel,index)=>channel*.95+paper[index]*.05);
      const ratio=(a,b)=>{const x=rgbLuminance(a),y=rgbLuminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
      // The selection tint covers both ink and paper; check both rendered states.
      for(const direction of [-1,1]){
        for(let step=0;step<=400;step++){
          const light=Math.max(0,Math.min(100,background[2]+direction*step/4));
          const ink=paletteRgb(background[0],background[1],light);
          if(ratio(ink,page)>=target&&ratio(mix(ink,seal),mix(page,seal))>=target)return `hsl(${background[0]}, ${background[1]}%, ${light}%)`;
          if(light===0||light===100)break;
        }
      }
      return rgbLuminance(page)>.179?'#000000':'#ffffff';
    }
    function accessibleChartInk(background,accent,foreground,minimum=3.15){
      const page=paletteRgb(...background),seal=paletteRgb(...accent),ink=paletteRgb(...foreground);
      const mix=(color,alpha)=>page.map((channel,index)=>channel*(1-alpha)+color[index]*alpha);
      const surfaces=[page,mix(ink,.05),mix(seal,.12)];
      const luminances=surfaces.map(rgbLuminance),direction=rgbLuminance(page)<.179?1:-1;
      for(let step=0;step<=400;step++){
        const light=Math.max(0,Math.min(100,background[2]+direction*step/4)),candidate=paletteRgb(background[0],background[1],light),level=rgbLuminance(candidate);
        if(luminances.every(surface=>(Math.max(level,surface)+.05)/(Math.min(level,surface)+.05)>=minimum))return `hsl(${background[0]}, ${background[1]}%, ${light}%)`;
        if(light===0||light===100)break;
      }
      return direction===1?'#ffffff':'#000000';
    }
    function randomizeInningsTilt(){document.documentElement.style.setProperty('--innings-tilt',((Math.random()*8)-4).toFixed(2)+'deg');}
    function syncInningsInk(){
      const style=document.documentElement.style;
      const parts=key=>style.getPropertyValue(key).match(/hsl\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*\)/)?.slice(1).map(Number);
      const background=parts('--bg'),accent=parts('--seal');
      style.setProperty('--innings-ink',background&&accent?accessibleInningsInk(background,accent):'var(--aaa-text)');
      const foreground=parts('--text');
      style.setProperty('--chart-grid',background&&accent&&foreground?accessibleChartInk(background,accent,foreground):'var(--aaa-text)');
      style.setProperty('--chart-reference-ink',background&&accent&&foreground?accessibleChartInk(background,accent,foreground,4.6):'var(--aaa-text)');
    }
    function accessibleHighlightLightness(accent,background,ink=[background[0],0,background[2]<50?90:10]){
      const page=paletteRgb(...background),text=paletteLuminance(...ink),direction=background[2]<50?-1:1;
      const mix=(color,surface,alpha)=>color.map((c,i)=>c*alpha+surface[i]*(1-alpha));
      const surfaces=[page,mix(paletteRgb(...ink),page,.05),mix(paletteRgb(...accent),page,.12)];
      let light=accent[2];
      for(;;){
        const fill=paletteRgb(accent[0],accent[1],light);
        const passes=surfaces.every(surface=>{
          const luminance=rgbLuminance(mix(fill,surface,.125));
          return (Math.max(text,luminance)+.05)/(Math.min(text,luminance)+.05)>=4.5;
        });
        if(passes||light===0||light===100)return light;
        light=Math.max(0,Math.min(100,light+direction));
      }
    }
    function actionHue(gainHue,lossHue,paperHue){
      const distance=(a,b)=>Math.abs(((a-b+540)%360)-180);
      const reserved=[gainHue,lossHue,paperHue,(paperHue+180)%360];
      let best=0,score=-1;
      for(let h=0;h<360;h+=5){const next=Math.min(...reserved.map(other=>distance(h,other)));if(next>score){score=next;best=h;}}
      return best;
    }
    function separateStoredActionInk(){
      const style=document.documentElement.style;
      const parts=key=>style.getPropertyValue(key).match(/hsl\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*\)/)?.slice(1).map(Number);
      const gain=parts('--gain'),loss=parts('--loss'),bg=parts('--bg'),seal=parts('--seal'),ink=parts('--text');
      if(!gain||!loss||!bg||!seal||!ink)return false;
      const hue=actionHue(gain[0],loss[0],bg[0]);
      if(hue===seal[0])return false;
      style.setProperty('--seal',`hsl(${hue}, ${seal[1]}%, ${seal[2]}%)`);
      style.setProperty('--sort-bg',`hsl(${hue}, ${seal[1]}%, ${accessibleHighlightLightness([hue,seal[1],seal[2]],bg,ink)}%)`);
      return true;
    }
    function applyRandomPalette() {
      const root = document.documentElement;
      const r = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
      const hsl = (h, s, l) => `hsl(${h}, ${s}%, ${l}%)`;

      const wild = Math.random() < 0.25;

      const hue = r(0, 360);
      const dark = Math.random() < 0.6;
      const bgLight = dark ? r(3, 14) : r(82, 94);
      root.style.colorScheme = dark ? 'dark' : 'light';
      const pairs=[[280,165],[210,28],[48,235],[320,185],[165,290],[24,250],[55,310]];
      const pair=pairs[r(0,pairs.length-1)];if(Math.random()<.5)pair.reverse();
      root.style.setProperty('--gain',hsl(pair[0],75,dark?78:28));
      root.style.setProperty('--loss',hsl(pair[1],75,dark?78:28));
      root.style.setProperty('--red','var(--loss)');

      const bgSat = wild ? r(30, 70) : r(5, 25);
      const textSat = wild ? r(30, 60) : r(5, 20);

      root.style.setProperty('--bg', hsl(hue, bgSat, bgLight));
      const textLight=dark ? r(88,96) : r(4,12);
      root.style.setProperty('--text', hsl(hue,textSat,textLight));

      // softer, belonging stamp
      root.style.setProperty(
        '--stamp',
        bgLight < 50
          ? hsl((hue + 180) % 360, 30, 70)
          : hsl((hue + 180) % 360, 30, 30)
      );

      const sealHue = actionHue(pair[0],pair[1],hue);
      const sealSat = dark ? (wild ? r(50, 90) : r(30, 50)) : (wild ? r(40, 80) : r(25, 45));
      const sealLight = dark ? r(85, 92) : r(20, 30);
      root.style.setProperty('--seal', hsl(sealHue, sealSat, sealLight));
      const highlightLight=accessibleHighlightLightness([sealHue,sealSat,sealLight],[hue,bgSat,bgLight],[hue,textSat,textLight]);
      root.style.setProperty('--sort-bg', hsl(sealHue,sealSat,highlightLight));
      root.style.setProperty('--sort-text', hsl(hue,textSat,textLight));

      root.style.setProperty(
        '--aaa-text',
        bgLight < 50 ? '#ffffff' : '#000000'
      );
      root.style.setProperty(
        '--toast-bg',
        bgLight < 50 ? '#ffffff' : '#000000'
      );
      root.style.setProperty(
        '--toast-text',
        bgLight < 50 ? '#000000' : '#ffffff'
      );
      syncInningsInk();randomizeInningsTilt();
    }

    const paletteKeys=['--gain','--loss','--red','--bg','--text','--stamp','--seal','--sort-bg','--sort-text','--aaa-text','--toast-bg','--toast-text'];
    function storePalette(){try{const style=document.documentElement.style;localStorage.setItem('ledger.palette.v1',JSON.stringify({scheme:style.colorScheme,colors:Object.fromEntries(paletteKeys.map(key=>[key,style.getPropertyValue(key)]))}));}catch{}}
    let paletteRestored=false;
    try{const saved=JSON.parse(localStorage.getItem('ledger.palette.v1')||'null');if(saved&&['light','dark'].includes(saved.scheme)&&paletteKeys.every(key=>typeof saved.colors?.[key]==='string'&&saved.colors[key])){const style=document.documentElement.style;style.colorScheme=saved.scheme;for(const key of paletteKeys)style.setProperty(key,saved.colors[key]);paletteRestored=true;}}catch{}
    if(!paletteRestored){applyRandomPalette();storePalette();}else if(separateStoredActionInk()){storePalette();}
    syncInningsInk();
    if(paletteRestored)randomizeInningsTilt();
