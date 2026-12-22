import {profileDetails,displayRating,displayGain,readOffice,scoutSummaryNode} from './player-ratings.js';
import {windowText} from './role-capacity.js';
import {localTime as when} from './club-time.js';
import {preference,destination} from './manager-context.js';
import {scoreFor} from './club-calendar.js';
import {startFriendly} from './club-workspace.js';
import {playerForm,formTable,formOptions} from './club-form.js';
import {portrait} from './player-art.js';
import {clubNavigation} from './club-navigation.js';
import {signatureSkills,signingTier} from './recruit-profiles.js';
import {withBar,skillLine} from './rating-bar.js';
import {marketPath,squadPath,trainingPath,linkedSquad,plannerPath} from './squad-links.js';

const $=id=>document.getElementById(id);
const wallet=document.body.dataset.wallet;
const selection=preference(wallet);
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const link=(text,href,accent=false)=>Object.assign(el('a',text),{href,className:'action'+(accent?' accent':'')});
const pretty=text=>text.replace(/[A-Z]/g,c=>' '+c).replace(/^./,c=>c.toUpperCase());
const number=n=>n.toLocaleString('en-GB');
let club,player,now;

function matchStatus(p){
  const t=club.squad,s=t.sheet;
  if(p.unavailable)return pretty(p.unavailable);
  if(!t.active)return 'Preview';
  if(!s || s.neutral || s.result)return 'Available';
  if(s.receipt)return s.receipt.xi.includes(p.id)?'Submitted XI':'Reserve';
  return s.xi.some(x=>x.id===p.id)?'Suggested XI':'Available';
}
function list(){
  if(!club)return;
  const body=$('rows'),query=$('search').value.trim().toLowerCase(),pos=$('position').value;
  body.replaceChildren();
  const kind=$('form-view').value;
  const drafted=!!club.squad.recruitment?.season;
  const headers=kind?['Pos','Player','Apps','Min','Avg rating']:['Pos','Player','Age',drafted?'Skills / 100':'Ability','Matchday'];
  $('fields').replaceChildren(...headers.map(h=>el('th',h)));
  $('form-description').hidden=!kind;
  $('roster').classList.toggle('ratings',!!kind);
  const rows=kind?formTable(club,kind):club.squad.players.map(player=>({player}));
  for(const {player:p,apps,minutes,rating} of rows){
    const search=p.draftAttributes?[p.name,p.profile,signingTier(p.recruitmentBB)].join(' '):p.name;
    if((pos && p.position!==pos) || !search.toLowerCase().includes(query))continue;
    const row=document.createElement('tr');
    const button=el('button',p.name);
    button.type='button';
    button.setAttribute('aria-controls','profile');
    if(p.id===player?.id){
      row.className='current';
      button.setAttribute('aria-current','true');
    }
    button.onclick=()=>{
      player=p;
      history.replaceState(null,'',squadPath(club.id,p.id));
      showProfile();list();
      $('profile').focus({preventScroll:true});
      if(matchMedia('(max-width:850px)').matches)$('profile').scrollIntoView();
    };
    const cell=document.createElement('td');cell.append(button);
    if(p.draftAttributes)cell.append(el('small',p.profile));
    const values=kind?[apps,minutes,rating===null?'—':rating.toFixed(1)]:[p.age,p.abilityRange?.join('–')??p.ability,matchStatus(p)];
    row.append(el('td',p.position),cell,...values.map(v=>el('td',v)));
    if(!kind && drafted){
      const skills=signatureSkills(p);
      const focus=row.cells[3];
      focus.className='focus-skills';
      focus.replaceChildren(...skills.map(({label,score})=>skillLine(label,score)));
      if(p.assessment)focus.prepend(scoutSummaryNode(p));
      if(!skills.length)focus.textContent='—';
      if(!p.unavailable && club.squad.rolePlan)
        row.cells[4].textContent=club.squad.rolePlan.xi.includes(p.id)?'Saved XI':'Reserve';
    }else if(!kind)withBar(row.cells[3],p.abilityRange,1000);
    body.append(row);
  }
  $('count').textContent=body.rows.length+' of '+club.squad.players.length+' players · '+club.squad.academy.length+' academy reserves';
}
function showProfile(){
  const box=$('profile'),p=player;
  box.replaceChildren();
  box.classList.toggle('selected',new URLSearchParams(location.hash.slice(1)).has('player'));
  const back=el('button','← All players');
  back.className='back';back.onclick=()=>{
    history.replaceState(null,'',squadPath(club.id));
    box.classList.remove('selected');
    $('search').value='';$('position').value='';list();
    $('search').focus();
  };
  box.append(back);
  if(!p){
    box.append(el('h2','Player unavailable'),el('p','Select a player from the current squad.'));
    return;
  }
  const labels={GK:'Goalkeeper',DF:'Defender',MF:'Midfielder',FW:'Forward'};
  if(p.draftAttributes)box.append(portrait(p.id));
  box.append(el('small',labels[p.position]+' · Age '+p.age+' · '+matchStatus(p)),el('h2',p.name));
  if(p.draftAttributes){
    const hero=el('div','');hero.className='signing';
    hero.append(el('strong',p.profile),el('span',signingTier(p.recruitmentBB)));
    const skills=el('div','');
    for(const {label,score} of signatureSkills(p))skills.append(skillLine(label,score));
    hero.append(skills);
    box.append(hero);
  }
  if(p.profileRatings)box.append(profileDetails(p,{expanded:true}));
  const info=document.createElement('dl');
  const stat=(name,value,range)=>info.append(el('dt',name),withBar(el('dd',value),range,1000));
  stat('Current ability',(p.abilityRange?.join('–')??p.ability)+' / 1,000',p.abilityRange);
  stat('Scouted potential',p.range?.join('–')??'Unscouted',p.range);
  if(p.draftAttributes){
    stat('Recruitment cost',number(p.recruitmentBB)+' test BB');
  }
  stat('Annual wage',number(p.wage)+' test BB');
  if(p.grantClaimBB)stat('Treasury claim',number(p.grantClaimBB)+' test BB');
  else if(p.fee)stat('Signing fee',number(p.fee)+' test BB');
  const plan=club.squad.rolePlan;
  if(plan){
    stat('Saved '+plan.formation,plan.xi.includes(p.id)?'Starting XI':'Reserve');
    for(const role of plan.promises.filter(r=>r.id===p.id))stat('Draft role',pretty(role.role)+' · '+windowText(role));
  }
  const sale=club.market?.sales.find(o=>o.player===p.id);
  if(sale)stat('Transfer listing',sale.selected?'Buyer selected':sale.responses?sale.responses+' interested':'Open');
  box.append(info,el('small',p.grantClaimBB?'Startup grant · Demo registration only':p.kind==='club-bound'?'Club-bound · No transfer or loan':'Tradeable title · Subject to registration checks'));
  if(p.resale){
    const details=el('details','');
    details.append(el('summary','How much would my club keep on resale?'));
    for(const {price,independent:s,connected} of p.resale){
      details.append(el('p','Sale at '+number(price)+' BB · Treasury '+number(s.recovered)+' · Club '+number(s.sellerProceeds)));
      if(s.writtenOff)details.append(el('p','Independent buyer · '+number(s.writtenOff)+' BB written off without debt or a ban. Connected buyer · '+number(connected.carried)+' BB follows the player.'));
    }
    details.append(el('p','A sale never refills your grant. Wages remain due separately. Suspected collusion requires review and an appeal route.'));
    box.append(details);
  }
  const bar=document.createElement('div');bar.className='squad-tools';
  if(club.squad.active && p.trainingId)bar.append(link('Train this player',trainingPath(club.id,p.trainingId),true));
  if(club.squad.active)bar.append(link('Plan role',plannerPath(club.id,p.id)),link('Transfer status',marketPath(club.id,p.id)));
  if(!club.squad.active)bar.append(link('Squad options',destination(club,'squad')));
  if(club.squad.sheet && !club.squad.sheet.neutral)bar.append(link('Team sheet',destination(club,'squad')));
  box.append(bar,playerForm(club,p.id));
  if(!p.unavailable || p.trainingId){
    if(!p.profileRatings){
      const stats=document.createElement('dl');
      for(const [skill,score] of Object.entries(p.attributes)){
        const dd=document.createElement('dd'),meter=document.createElement('meter');
        meter.min=0;meter.max=100;meter.value=displayRating(score);meter.setAttribute('aria-hidden','true');
        dd.append(meter,String(displayRating(score)));
        stats.append(el('dt',pretty(skill)),dd);
      }
      box.append(el('h3','Match attributes'),el('small','Out of 100 · Current training included'),stats);
    }
    for(const [skill,gain] of Object.entries(p.skillGains??{})){
      const change=displayGain(gain);
      box.append(el('p',pretty(skill)+' · +'+change+' from focused training'));
    }
  }
  const identity=document.createElement('details');
  identity.append(el('summary','Player identity'),el('p','Player ID · '+p.id));
  if(p.mint)identity.append(el('p','Title mint · '+p.mint));
  box.append(identity);
}
function actions(){
  const team=club.squad,s=team.sheet,box=$('fixture');
  const title=s?'vs '+s.opponent:team.active?'Squad ready':'Starter squad preview';
  const note=!s?(team.active?'No team sheet due.':'Activate your squad in Club office.'):
    s.result?'Full time · '+(scoreFor(s)):
    now>=s.deadline?'Team sheet locked':(s.receipt?'Sheet received · Revise by ':'Lineup due ')+when(s.deadline);
  const heading=document.createElement('div');
  heading.append(el('strong',title),document.createTextNode(note));
  const create=el('button','Play club friendly');
  create.onclick=async()=>{
    create.disabled=true;
    try{
      await startFriendly(club.id);
    }catch{
      $('status').textContent='Could not open the friendly. Check Club office for an existing fixture before retrying.';
      create.disabled=false;
    }
  };
  box.replaceChildren(heading);
  if(team.active)box.append(create);
  box.append(link(s?'Review team sheet':'Squad options',destination(club,'squad'),true));
}
async function refresh(){
  if($('refresh').disabled)return;
  $('refresh').disabled=true;
  $('workspace').hidden=true;
  club=player=null;
  for(const id of ['profile','team-nav','rows','fixture','count'])$(id).replaceChildren();
  document.querySelector('.club-nav a[aria-current]').href='/squad.html';
  document.querySelector('.club-nav a[href^="/club.html"]').href='/club.html';
  $('club').textContent='Club squad';
  $('status').textContent='Loading your squad…';
  try{
    const res=await fetch('/api/office',{cache:'no-store'});
    if(res.status===401){location.reload();return;}
    if(!res.ok)throw Error('Could not load your squad. Please refresh.');
    const data=readOffice(await res.json());
    if(data.wallet!==wallet){location.reload();return;}
    const found=linkedSquad(data,new URLSearchParams(location.hash.slice(1)),selection.read());
    if(!found){
      $('status').replaceChildren('No available squad for this club and wallet. ',link('Open club office','/club.html'));
      return;
    }
    ({club,player}=found);now=data.now;
    $('search').placeholder=club.squad.recruitment?.season?'Name, role or tier':'Player name';
    selection.set(club.id);
    $('club').textContent=club.name+' · '+club.role;
    document.querySelector('.club-nav a[aria-current]').href=squadPath(club.id);
    clubNavigation($('team-nav'),club,squadPath);
    formOptions($('form-view'),club);
    actions();showProfile();list();
    $('status').textContent='';
    $('workspace').hidden=false;
  }catch{$('status').textContent='Could not load your squad. Please refresh.';}
  finally{$('refresh').disabled=false;}
}
$('search').oninput=list;
$('position').onchange=list;
$('form-view').onchange=list;
$('refresh').onclick=refresh;
addEventListener('pageshow',e=>{if(e.persisted)refresh();});
addEventListener('hashchange',refresh);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
refresh();
