import {friendlyPath} from './club-calendar.js';
import {destination} from './manager-context.js';
import {squadPath} from './squad-links.js';

const $=id=>document.getElementById(id);
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const link=(text,href)=>Object.assign(el('a',text),{href});
const current=()=>Number($('round').value);
const seat='manager';
let saved,opening=false;
const name=id=>id===seat?saved.club?.name??'Your club':saved.teams.find(t=>t.id===id).name;
function receipt(row){
  const line=el('div',row.round?'Round '+row.round+' · ':'Season draw · ');
  line.append(row.slot?Object.assign(link('Finalized ↗','https://explorer.solana.com/tx/'+row.signature+'?cluster=devnet'),
    {target:'_blank',rel:'noopener noreferrer'}):'Awaiting finality');
  const details=document.createElement('details');
  details.append(el('summary','Receipt data'),el('pre','SHA-256 '+row.hash+'\n'+row.payload));
  line.append(details);
  return line;
}
function games(){
  const round=current();
  $('games').replaceChildren(...saved.games.filter(g=>g.round===round).map(g=>{
    const row=document.createElement('div');
    if(g.sides.includes(seat))row.className='ours';
    const score=el('strong',g.final?(g.final.score?.join('–')??'Abd'):'v');
    if(g.fixture)score.replaceChildren(link(g.final?score.textContent:'Open',friendlyPath({id:g.fixture})));
    row.append(el('span',name(g.sides[0])),score,el('span',name(g.sides[1])));
    return row;
  }));
  $('proof').replaceChildren(...saved.receipts.filter(r=>!r.round || r.round===round).map(receipt));
}

async function open(){
  if(opening)return;
  opening=true;
  const {season,completed}=saved;
  $('actions').replaceChildren('Opening match centre…');
  try{
    const reply=await fetch('/api/division',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({season,round:completed+1})});
    if(!reply.ok)throw Error();
    const {fixture}=await reply.json();
    location.assign(friendlyPath({id:fixture}));
  }catch{
    $('notice').textContent='Could not open this fixture. Refresh to recover your saved match.';
    $('actions').replaceChildren(link('Reload league','/division.html'));
  }
}

function render(data){
  const {completed,table,club,fixture}=data;
  const round=completed+1;
  const change=saved?.completed!==completed;
  saved=data;
  const action=$('actions');
  action.replaceChildren();
  function lead(stage,title,guide){
    $('stage').textContent=stage;
    $('opponent').textContent=title;
    $('guide').textContent=guide;
  }
  if(!club){
    lead('Step 1 of 2','Register your club',data.recruitment?'Choose a name, register in Solflare, then recruit 18 players with 1,000,000 test BB. Your season waits for you.':'Choose a new name, reserve it and sign the registration in Solflare. Your place in the draw is saved.');
    action.append(link('Choose a name','/club.html#registration'));
  }else if(club.frozen){
    lead('Club office',club.name,'Resolve the pending change before selecting a team.');
    action.append(link('Check club',destination(club)));
  }else if(!club.active && data.recruitment){
    lead('Step 2 of 2 · Recruitment',club.name,'Choose your 18 players. Your recruitment allowance is 1,000,000 test BB.');
    action.append(link('Resume recruitment','/recruit.html'));
  }else if(!club.active){
    lead('Step 2 of 2',club.name,'Choose “Use free squad” to activate your players. Return via Devnet league at the top of the page.');
    action.append(link('Choose your squad',destination(club,'squad')));
  }else if(completed===18){
    lead('Final standings · 18 played',name(table[0].club)+' win the league',club.name+' finished in position '+(table.findIndex(t=>t.club===seat)+1)+'. Select any round below to revisit the result.');
  }else{
    const game=data.games.find(g=>g.round===round && g.sides.includes(seat));
    lead('Round '+round+' of 18 · '+(game.sides[0]===seat?'Home':'Away'),game.sides.map(name).join(' v '),
      'Pick your XI and lock your team sheet. The other four matches play at full time. Your next round waits for you.');
    action.append(fixture?link('Resume match',friendlyPath({id:fixture})):Object.assign(el('button','Pick team'),{onclick:open}));
  }
  if(club?.active)action.append(link('View squad',squadPath(club.id)));
  $('table').replaceChildren(...table.map((t,i)=>{
    const row=document.createElement('tr');
    if(t.club===seat)row.className='ours';
    row.append(...[i+1,name(t.club),t.played,t.won,t.drawn,t.lost,t.gd,t.points].map(v=>el('td',v)));
    return row;
  }));
  if(change)$('round').value=String(completed || 1);
  games();
  $('season').hidden=false;
}
$('round').append(...Array.from({length:18},(_,i)=>new Option('Round '+(i+1),String(i+1))));
$('round').onchange=games;
async function refresh(){
  try{
    const reply=await fetch('/api/division');
    if(reply.status===401){location.reload();return;}
    if(!reply.ok)throw Error();
    const data=await reply.json();
    if(opening)return;
    if(JSON.stringify(saved)!==JSON.stringify(data))render(data);
    $('notice').textContent='';
  }catch{
    $('notice').textContent='Season unavailable. Checking your saved game again shortly…';
  }finally{if(!opening)setTimeout(refresh,5000);}
}
if($('division-link'))refresh();
else $('notice').textContent='The Coast League runs on its own playtest server. Open your saved league link to continue.';
