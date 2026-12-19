/* Shared rules for Wordsmith. No DOM or network dependencies. */
(function(root){
'use strict';
const VALUES={A:1,B:3,C:3,D:2,E:1,F:4,G:2,H:4,I:1,J:8,K:5,L:1,M:3,N:1,O:1,P:3,Q:10,R:1,S:1,T:1,U:1,V:4,W:4,X:8,Y:4,Z:10,'?':0};
const COUNTS={A:9,B:2,C:2,D:4,E:12,F:2,G:3,H:2,I:9,J:1,K:1,L:4,M:2,N:6,O:8,P:2,Q:1,R:6,S:4,T:6,U:4,V:2,W:2,X:1,Y:2,Z:1,'?':2};
const PREMIUM=Array(225).fill('');
const squares={TW:[[0,0],[0,7],[0,14],[7,0],[7,14],[14,0],[14,7],[14,14]],DW:[[1,1],[2,2],[3,3],[4,4],[7,7],[10,10],[11,11],[12,12],[13,13],[1,13],[2,12],[3,11],[4,10],[10,4],[11,3],[12,2],[13,1]],TL:[[1,5],[1,9],[5,1],[5,5],[5,9],[5,13],[9,1],[9,5],[9,9],[9,13],[13,5],[13,9]],DL:[[0,3],[0,11],[2,6],[2,8],[3,0],[3,7],[3,14],[6,2],[6,6],[6,8],[6,12],[7,3],[7,11],[8,2],[8,6],[8,8],[8,12],[11,0],[11,7],[11,14],[12,6],[12,8],[14,3],[14,11]]};
for(const [kind,coords] of Object.entries(squares))for(const [r,c] of coords)PREMIUM[r*15+c]=kind;
function shuffle(a,random=Math.random){for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function create(random=Math.random){const bag=shuffle(Object.entries(COUNTS).flatMap(([l,n])=>Array(n).fill(l)),random);return {board:Array(225).fill(null),bag,racks:[bag.splice(0,7),bag.splice(0,7)],scores:[0,0],turn:0,version:0,history:[],scoreless:0,finished:false};}
function evaluate(state,placements,dictionary){
 if(state.finished)throw Error('This game has finished.');
 if(!Array.isArray(placements)||!placements.length||placements.length>7)throw Error('Place one to seven tiles.');
 const board=state.board.slice(),used=new Set(),fresh=new Set();
 for(const p of placements){if(!p||!Number.isInteger(p.index)||p.index<0||p.index>=225||board[p.index]||!Number.isInteger(p.rack)||used.has(p.rack))throw Error('That placement is not available.');const l=state.racks[state.turn][p.rack];if(!l)throw Error('That tile is not in your rack.');const letter=l==='?'?p.letter:l;if(!/^[A-Z]$/.test(letter||''))throw Error('Choose a letter for the blank.');board[p.index]={letter,blank:l==='?'};used.add(p.rack);fresh.add(p.index);}
 const indices=[...fresh],sameRow=indices.every(i=>Math.floor(i/15)===Math.floor(indices[0]/15)),sameCol=indices.every(i=>i%15===indices[0]%15);
 if(!sameRow&&!sameCol)throw Error('Place your tiles in one row or column.');
 const delta=sameRow?1:15,sorted=indices.sort((a,b)=>a-b);
 for(let i=sorted[0];i<=sorted.at(-1);i+=delta)if(!board[i])throw Error('Leave no gaps between tiles.');
 if(!state.board.some(Boolean)){if(!fresh.has(112))throw Error('Your first word must cover the center star.');}
 else if(!indices.some(i=>neighbors(i).some(j=>state.board[j])))throw Error('Connect your word to a tile on the board.');
 const words=[],seen=new Set();
 for(const i of indices)for(const d of [1,15]){let start=i;while(previous(start,d)!==null&&board[previous(start,d)])start=previous(start,d);const cells=[];let j=start;while(j!==null&&board[j]){cells.push(j);j=next(j,d);}if(cells.length<2||seen.has(cells.join(',')))continue;seen.add(cells.join(','));let subtotal=0,multiplier=1;for(const cell of cells){const tile=board[cell],bonus=fresh.has(cell)?PREMIUM[cell]:'';subtotal+=(tile.blank?0:VALUES[tile.letter])*(bonus==='DL'?2:bonus==='TL'?3:1);multiplier*=bonus==='DW'?2:bonus==='TW'?3:1;}const word=cells.map(cell=>board[cell].letter).join('');if(dictionary&&!dictionary.has(word.toLowerCase()))throw Error(word+' is not in the word list.');words.push({word,score:subtotal*multiplier,cells});}
 if(!words.length)throw Error('Make a word of at least two letters.');
 const bingo=placements.length===7?50:0;return {board,words,score:words.reduce((n,w)=>n+w.score,0)+bingo,bingo,used:[...used]};
}
function previous(i,d){if(d===1)return i%15?i-1:null;return i>=15?i-15:null;}
function next(i,d){if(d===1)return i%15<14?i+1:null;return i<210?i+15:null;}
function neighbors(i){return [previous(i,1),next(i,1),previous(i,15),next(i,15)].filter(j=>j!==null);}
function apply(state,action,dictionary,random=Math.random,actor=state.turn){
 const s=JSON.parse(JSON.stringify(state));if(s.finished)throw Error('This game has finished.');if(![0,1].includes(actor))throw Error('Invalid player.');if(action.kind!=='resign'&&actor!==s.turn)throw Error('It is your opponent’s turn.');const player=actor;let entry={player,kind:action.kind,score:0,at:new Date().toISOString()};
 if(action.kind==='play'){const result=evaluate(s,action.placements,dictionary);s.board=result.board;s.scores[player]+=result.score;s.racks[player]=s.racks[player].filter((_,i)=>!result.used.includes(i));s.racks[player].push(...s.bag.splice(0,7-s.racks[player].length));entry={...entry,score:result.score,words:result.words.map(w=>w.word),placements:action.placements.map(p=>({index:p.index,...s.board[p.index]})),bingo:result.bingo};s.scoreless=result.score===0?s.scoreless+1:0;}
 else if(action.kind==='swap'){if(s.bag.length<7)throw Error('You need at least seven tiles in the bag to exchange.');if(!Array.isArray(action.tiles)||!action.tiles.length||new Set(action.tiles).size!==action.tiles.length||action.tiles.some(i=>!Number.isInteger(i)||!s.racks[player][i]))throw Error('Choose tiles to exchange.');const returned=action.tiles.map(i=>s.racks[player][i]);s.racks[player]=s.racks[player].filter((_,i)=>!action.tiles.includes(i));s.racks[player].push(...s.bag.splice(0,returned.length));s.bag.push(...returned);shuffle(s.bag,random);entry.count=returned.length;s.scoreless++;}
 else if(action.kind==='pass')s.scoreless++;
 else if(action.kind==='resign'){s.finished=true;s.winner=1-player;}
 else throw Error('Unknown move.');
 s.version++;s.turn=1-player;s.history.push(entry);
 if(!s.finished&&((s.bag.length===0&&s.racks[player].length===0)||s.scoreless>=6)){
 const leftovers=s.racks.map(r=>r.reduce((n,l)=>n+VALUES[l],0));s.scores=s.scores.map((n,i)=>n-leftovers[i]);if(!s.racks[player].length)s.scores[player]+=leftovers[1-player];s.finished=true;s.winner=s.scores[0]===s.scores[1]?null:s.scores[0]>s.scores[1]?0:1;s.history.push({kind:'settlement',deductions:leftovers,at:new Date().toISOString()});
 }return s;
}
const api={VALUES,COUNTS,PREMIUM,shuffle,create,evaluate,apply};if(typeof module!=='undefined')module.exports=api;else root.Wordsmith=api;
})(typeof globalThis!=='undefined'?globalThis:this);
