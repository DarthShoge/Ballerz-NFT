import {withBar} from './rating-bar.js';
import {profileDetails,readScout,skillText,starsText,potentialText} from './player-ratings.js';
import {staffPanel,scoutBrief} from './assistant.js';
import {advice,budget,choose,costs,highSlots,lineup as shapeLayout,money,poolFor as allocate,preset,spent,squad,tactics,tiers} from './recruitment-rules.js';
import {signClubAction} from './club-workspace.js';
import {portrait} from './player-art.js';
import {explorePool} from './pool-browser.js';
import {badges} from './recruitment-rules.js';
import {uniform} from './club-kit.js';
import {crest,clubBadge} from './coast-badge.js';

const $=id=>document.getElementById(id);
const el=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const undo=[];

let state,params,stock,formationSlots,high,club,data,slot=9,tier=1,busy=false;
const lineup=shape=>shapeLayout(shape,formationSlots);
const poolFor=pair=>allocate(stock,pair);
function recover(message){
  document.querySelector('dialog[open]')?.close();
  document.querySelector('main').hidden=true;
  const retry=el('a','Reload saved squad');
  retry.href='/recruit.html';
  const league=el('a','Return to league');
  league.href='/division.html';
  $('warning').hidden=false;
  $('warning').replaceChildren(message+' ',retry,' · ',league);
}
async function request(url,body){
  const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  if(response.status===401)location.reload();
  if(!response.ok)throw Error('Unavailable');
  return response.json();
}
async function start(){
  data=await request('/api/office');
  if(data.wallet!==document.body.dataset.wallet)throw Error();
  club=data.clubs.find(c=>c.role==='owner' && c.squad?.recruitment?.pending && !c.frozen);
  if(!club){location.replace('/division.html');return;}
  const draft=await request('/api/division/draft');
  ({state,params,pool:stock,formationSlots}=draft);
  stock.flat(2).forEach(readScout);
  high=highSlots(stock);
  $('staff').replaceChildren(staffPanel(data,club));
  document.querySelector('.prospects').hidden=!high.length;
  $('club').textContent=club.name;
  tier=Math.floor(state.picks[slot]/3);
  render();
  document.querySelector('main').hidden=false;
}
const label=k=>({aerial:'Heading',offBall:'Off the ball',workRate:'Work rate',firstTouch:'First touch',oneOnOnes:'One on ones'}[k]??k[0].toUpperCase()+k.slice(1));
const rate=(p,k)=>Math.round(5*p.attributes[k]);
const position={GK:'Goalkeeper',LB:'Left back',RB:'Right back',LCB:'Left centre-back',RCB:'Right centre-back',LM:'Left midfield',RM:'Right midfield',LCM:'Left central midfield',RCM:'Right central midfield',LS:'Left striker',RS:'Right striker',DF:'Defender',MF:'Midfielder',FW:'Forward'};
Object.assign(position,{CM:'Central midfield',LDM:'Left holding midfield',RDM:'Right holding midfield',LW:'Left wing',RW:'Right wing',AM:'Attacking midfield',ST:'Striker'});
const stars=p=>p.filter(n=>n>=6).length;


async function commit(action,keep=true){
  if(busy)return false;
  busy=true;
  const main=document.querySelector('main');
  main.inert=true;
  try{
    const next=await request('/api/division/draft',{club:club.id,version:params.version,action});
    if(action.type==='select'){
      if(keep)undo.push({picks:state.picks,shape:state.shape});
      else undo.pop();
    }
    ({state,params}=next);
    club.squad.version=params.version;
    if(action.type!=='shortlist')tier=Math.floor(state.picks[slot]/3);
    $('save').textContent='Saved to your club';
    render();
    return true;
  }catch{
    recover('The draft may have changed. Check the saved squad before trying again.');
    return false;
  }finally{busy=false;main.inert=false;}
}
function select(picks,shape=state.shape){
  return commit({type:'select',picks,shape});
}
function shirt(p){
  const player=el('button','', 'player');
  if(club.identity){
    player.append(uniform(club.identity,p.position==='GK'?'Keeper':'Home',p.number));
    return player;
  }
  const fill=p.position==='GK'?'#a5d5ee':p.cost===costs[2]?'#daff76':p.cost===costs[1]?'#ffcb58':'#fff9dc';
  const shirt=$('kit').content.cloneNode(true);
  shirt.querySelector('path').setAttribute('fill',fill);
  shirt.querySelector('text').textContent=p.number;
  player.append(shirt);
  return player;
}

for(const badge of badges){
  const b=el('button',badge);
  const svg=crest(null,badge);
  svg.removeAttribute('data-club-badge');
  b.prepend(svg);
  b.onclick=async()=>{
    if(params.badge===badge)return;
    if(await commit({type:'badge',badge}))b.focus({preventScroll:true});
  };
  $('badge-options').append(b);
}
function render(){
  clubBadge(params.badge,club.identity);
  $('colours').hidden=!!club.identity;
  if(club.identity)$('club').previousElementSibling.replaceWith(crest());
  $('badge-preview').replaceChildren(crest());
  $('badge-name').textContent=params.badge;
  for(const [i,b] of Array.from($('badge-options').children).entries())b.setAttribute('aria-pressed',String(params.badge===badges[i]));
  const {shape,picks,swap,game}=state;
  const {lines,xi,bench,slots}=lineup(shape);
  const pool=poolFor(swap),team=squad(pool,picks);
  $('shape').value=shape;
  $('shapeName').textContent=shape;
  $('advice').textContent=advice[shape];
  $('exhibit').textContent=game?'Exhibition report':'Exhibition · 1 left';
  $('swap').disabled=!!swap;
  $('swap').textContent=swap?'Swap used':'Swap potential';
  $('prospects').textContent=team.flatMap((p,i)=>p.band===3?[p.name+' ('+slots[i]+')']:[]).join(' · ');
  $('remaining').textContent=money(budget-spent(picks));
  $('stars').textContent=stars(picks)+' / 2 cornerstones';
  $('meter').replaceChildren(...Array.from({length:10},(_,i)=>el('i','',i<(budget-spent(picks))/costs[1]?'on':'')));
  $('preset').value=['free','finish','spread','back'].find(k=>String(preset(k,shape))===String(picks))??'';
  $('undo').disabled=!undo.length;
  $('xi').replaceChildren();$('bench').replaceChildren();
  function display(i,line){
    const p=team[i],surname=p.name.split(' ')[1];
    const name=team.some(q=>q!==p&&q.name.split(' ')[1]===surname)?p.name[0]+'. '+surname:surname;
    const label=slots[i]+' · '+name;
    const b=line?shirt(p):el('button');
    if(line){
      b.append(el('b',label),el('em',p.role));
      if(p.cost)b.append(el('span',p.cost/1000+'k','price'));
      line.append(b);
    }else{b.append(el('span',slots[i]),name+(p.cost?' '+p.cost/1000+'k':''));$('bench').append(b);}
    if(p.band===3)b.append(el('strong','★','star'));
    b.classList.toggle('active',slot===i);
    b.setAttribute('aria-pressed',String(i===slot));
    b.setAttribute('aria-label',slots[i]+' '+p.name+' '+p.role+' '+money(p.cost)+(p.band===3?' high potential':''));
    b.onclick=()=>{slot=i;tier=Math.floor(picks[i]/3);render();if(innerWidth<=920)$('panel').scrollIntoView({block:'start'});};
  }
  for(const indices of lines){
    const line=el('div','','line');$('xi').append(line);
    indices.forEach(i=>display(i,line));
  }
  bench.forEach(i=>display(i,null));
  $('xi').classList.toggle('five',lines.length===5);

  $('slot').textContent=(xi.includes(slot)?'Starting XI':'Substitutes')+' / '+slots[slot]+' · '+team[slot].name+' · '+money(team[slot].cost);
  $('position').textContent=position[slots[slot]];
  $('tiers').replaceChildren(...tiers.map((name,i)=>{
    const btn=el('button',name,i===tier?'active':'');
    btn.append(el('span',costs[i]?money(costs[i]):'Free'));
    btn.setAttribute('aria-pressed',String(tier===i));
    btn.onclick=()=>{tier=i;render();};return btn;
  }));
  const options=pool[slot][tier];
  const keys=[...new Set(options.flatMap(p=>p.keys.slice(0,2)))];
  const current=team[slot];
  const net=costs[tier]-current.cost,remaining=budget-spent(picks)-net;
  const now=el('div');
  now.append(el('strong',current.name+' · '+current.role),el('span','Your pick · '+money(current.cost)));
  const summary=remaining<0?money(-remaining)+' short':
    tier===2 && stars(picks)>=2 && current.cost!==costs[2]?'Both cornerstone places filled':
    (net<0?'Return '+money(-net):net>0?'Spend '+money(net):'Same cost')+' · '+money(remaining)+' left';
  $('incumbent').replaceChildren(portrait(current.id),now,el('span',summary));
  $('shortlist').replaceChildren(...options.map((p,j)=>{
    const selected=p.id===team[slot].id,next=choose(picks,slot,tier*3+j);
    const card=el('article','','card'+(selected?' selected':''));
    card.tabIndex=-1;
    if(state.pins?.includes(slot*9+tier*3+j))card.append(el('small','Shortlisted','pin'));
    card.append(portrait(p.id),el('div',p.role,'cap'),el('h3',p.name),el('div','Age '+p.age,'age'));
    for(const [name,n] of [['Technical',p.assessment.technical],['Potential',p.assessment.potential]]){
      const row=el('div',name+' '+(name==='Potential'?potentialText(p.assessment):starsText(n)),'scout-stars');
      const [lo,hi]=p.assessment.potentialStars;
      if(name==='Potential')withBar(row,p.assessment.potentialStars,5);
      row.setAttribute('aria-label',name+' estimate '+(name==='Potential'&&lo<hi?lo+' to '+hi:n)+' out of 5');
      card.append(row);
    }
    for(const k of keys){
      const v=rate(p,k),best=Math.max(...options.map(other=>rate(other,k)));
      const row=el('div',label(k),'stat');
      const delta=v-rate(current,k);
      const value=el('b',skillText(p,k,v),v===best?'best':v<45?'low':'');
      if(!selected&&!p.assessment.ranges&&!current.assessment.ranges){
        const diff=el('span',delta>0?'+'+delta:delta<0?'−'+Math.abs(delta):'=',delta<0?'down':'up');
        diff.title='Compared with '+current.name;
        value.append(diff);
      }
      row.append(withBar(value,p.assessment.ranges?.[k]));card.append(row);
    }
    const pick=el('button',selected?'Selected':!next?'Unavailable':'Draft '+p.name.split(' ')[1]);
    pick.disabled=!next||selected;
    pick.onclick=()=>select(next);
    card.append(pick);if(p.profileRatings)card.append(profileDetails(p));return card;
  }));
  const p=team[slot];
  const available=budget-spent(picks)+p.cost;
  const brief=scoutBrief(options,p.keys.slice(0,2));
  document.querySelector('.scout-brief')?.remove();
  if(brief)$('incumbent').after(el('p',brief,'intro scout-brief'));
  $('hint').textContent=tier===2&&stars(picks)>=2&&p.cost!==costs[2]?'Both cornerstone places are filled. Replace one with a cheaper player first.':

    available<costs[tier]?'You need '+money(costs[tier]-available)+' more. Choose a cheaper player elsewhere or change tier.':
    tier===0?'Skills are estimated out of 100. Match minutes and completed individual training narrow the ranges. Stars estimate technical skill and potential.':
    'Figures show each skill out of 100 and the difference from '+p.name+'. Compare '+label(p.keys[0]).toLowerCase()+' and '+label(p.keys[1]).toLowerCase()+' before changing your pick.';
}
function inspect(i,n){
  slot=i;tier=Math.floor(n/3);render();
  const card=$('shortlist').children[n%3];
  card.focus({preventScroll:true});
  card.scrollIntoView({block:'center'});
}
$('top').onclick=()=>$('pitch').scrollIntoView({block:'center'});
const directory=explorePool($('directory'),{
  read:()=>({pool:poolFor(state.swap),picks:state.picks,pins:state.pins??[],layout:lineup(state.shape)}),
  save:pins=>commit({type:'shortlist',pins}),
  inspect
});
$('browse').onclick=()=>{if(!busy)directory();};
$('preset').onchange=e=>select(preset(e.target.value,state.shape));
$('shape').onchange=e=>select(state.picks,e.target.value);
$('undo').onclick=()=>{if(undo.length)commit({type:'select',...undo.at(-1)},false);};
for(const button of document.querySelectorAll('[data-cancel]'))button.onclick=()=>button.closest('dialog').close();

for(const [key,name] of Object.entries(tactics))$('style').add(new Option(name,key));
const pair=()=>[Number($('from').value),Number($('to').value)];
function preview(){
  const before=squad(poolFor(null),state.picks),after=squad(poolFor(pair()),state.picks);
  $('preview').replaceChildren(...pair().map(i=>{
    const row=el('p',before[i].name+' · ');
    const estimate=p=>withBar(el('span',p.assessment.forecastRange.join('–')),p.assessment.forecastRange,1000);
    row.append(estimate(before[i]),' → ',estimate(after[i]));
    return row;
  }));
}
$('swap').onclick=()=>{
  const {slots,xi}=lineup(state.shape),team=squad(poolFor(null),state.picks);
  $('from').replaceChildren();$('to').replaceChildren();
  team.forEach((p,i)=>{
    const prefix=xi.includes(i)?'':'Bench · ';
    $(high.includes(i)?'from':'to').add(new Option(prefix+slots[i]+' · '+p.name,String(i)));
  });
  $(high.includes(slot)?'from':'to').value=String(slot);
  preview();$('exchange').showModal();
};
$('from').onchange=$('to').onchange=preview;
async function submitDialog(id,action){
  const dialog=$(id);
  dialog.inert=true;
  try{return await commit(action);}
  finally{dialog.inert=false;}
}
for(const dialog of document.querySelectorAll('dialog'))dialog.oncancel=e=>{if(busy)e.preventDefault();};
$('apply').onclick=async()=>{
  if(await submitDialog('exchange',{type:'swap',pair:pair()}))$('exchange').close();
};
function showExhibition(){
  const {game}=state;
  $('kick').hidden=$('exStyle').hidden=!!game;
  $('fixture').textContent=club.name+' v Harbour Vale'+' · '+(game?.shape??state.shape);
  const out=$('report');
  if(!game){
    out.replaceChildren(el('p','Harbour Vale field a slightly weaker practice side. Play once before confirming. You can still change your squad afterwards. This match gives no rewards or league points.'));
    return;
  }
  const report=game;
  const squadForGame=squad(poolFor(null),game.picks);
  const changed=game.shape!==state.shape||String(game.picks)!==String(state.picks);
  out.replaceChildren(el('h3',(report.kind?'Abandoned · ':'Full time · ')+(report.score?.join(' – ')??'No score')),
    el('p',tactics[game.tactic]+' · '+money(spent(game.picks))+' spent · Exhibition played'),
    el('p','Shots '+report.shots.join(' – ')+' · Expected goals '+report.xg.map(n=>n.toFixed(2)).join(' – ')),
    el('p',changed?'You’ve changed the draft since kick-off. This report shows the original XI.':'Starting XI at kick-off'));
  const {xi,slots,bench}=lineup(game.shape);
  if(!report.appearances){
    out.append(el('p',xi.map(i=>squadForGame[i].name).join(' · ')));
    return;
  }
  out.append(el('p','Trial ratings out of 10. These minutes do not count towards promises or the league. Select a name to compare alternatives without changing your picks.'));
  const lines=el('div','','exhibition-lines');
  for(const i of [...xi,...bench]){
    const p=squadForGame[i],r=report.appearances.find(a=>a.playerId===p.id);
    if(i===bench[0])lines.append(el('h3','Substitutes'));
    const row=el('button'),info=el('span');
    info.append(el('b',slots[i]+' · '+p.name),el('span',money(p.cost)+(game.picks[i]!==state.picks[i]?' · Replaced in draft':'')));
    if(r){
      const count=(n,word)=>n+' '+word+(n===1?'':'s');
      const detail=p.position==='GK'?count(r.saves,'save'):p.position==='DF'?count(r.regains,'regain'):
        p.position==='MF'?count(r.chancesCreated,'chance')+' created':count(r.shots,'shot');
      info.append(el('span',r.minutes+' min · '+detail+
        (r.goals?' · '+count(r.goals,'goal'):'')+(r.assists?' · '+count(r.assists,'assist'):'')));
    }
    row.type='button';
    row.append(portrait(p.id),info,el('b',r?r.rating.toFixed(1):'Unused'));
    row.onclick=()=>{$('friendly').close();inspect(i,game.picks[i]);};
    lines.append(row);
  }
  out.append(lines);
}
$('exhibit').onclick=()=>{showExhibition();$('friendly').showModal();};
$('kick').onclick=async()=>{
  $('kick').disabled=true;
  if(await submitDialog('friendly',{type:'play',tactic:$('style').value})){
    showExhibition();
    const result=$('report').querySelector('h3');
    result.tabIndex=-1;result.focus();$('friendly').scrollTop=0;
  }
  $('kick').disabled=false;
};

$('review').onclick=()=>{
  const {shape,picks,game,swap}=state;
  const {xi,slots,bench}=lineup(shape),team=squad(poolFor(swap),picks);
  const table=el('table');
  for(const i of [...xi,...bench]){
    const p=team[i],row=el('tr');
    row.append(el('td',slots[i]),el('td',p.name+(p.band===3?' ★':'')),el('td',money(p.cost)));
    if(i===bench[0]){
      const divider=el('tr'),title=el('th','Substitutes');title.colSpan=3;
      divider.append(title);table.append(divider);
    }
    table.append(row);
  }
  $('summaryTitle').textContent=club.name;
  $('details').replaceChildren(el('p',(club.identity?.initials??params.badge)+' · '+shape+' · '+stars(picks)+' / 2 cornerstones'),table,
    el('h3','Total · '+money(spent(picks))),el('p',money(budget-spent(picks))+' expires. No wallet funds are spent.'),
    el('p',(high.length?(swap?'Swap used · ':'Swap unused · '):'')+(game?'Exhibition played':'Exhibition unused')),
    el('p','On resale the treasury recovers each paid player’s cost first. You keep the excess. Independent sales clear any shortfall without debt. With connected clubs the unpaid claim follows the player.'),
    el('p','Signing locks your 18 players. Free players stay club-bound. No tradeable titles are issued in this demo.'));
  $('signing').textContent='';
  $('summary').showModal();
};
$('confirm').onclick=async()=>{
  if(busy)return;
  busy=true;
  $('summary').querySelectorAll('button').forEach(b=>b.disabled=true);
  $('signing').textContent='Review the squad and total in Solflare.';
  try{
    await signClubAction(data,club,'squadDraft',params);
    location.replace('/division.html');
  }catch(e){
    recover(e.message || 'Check whether your squad was saved.');
  }
};
start().catch(()=>recover('Recruitment is unavailable. Check your club registration.'));
