import {connectLoanWallet} from './loan-wallet.js';
import {preference,trainingTeam} from './manager-context.js';
import {weekMessage} from './week-message.js';
import {linkedTraining,squadPath,trainingPath} from './squad-links.js';

const $=id=>document.getElementById(id);
const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const when=t=>new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const skill=k=>k==='firstTouch'?'First touch':k[0].toUpperCase()+k.slice(1);
const describe=p=>p.name+' · '+skill(p.skill);
const current=()=>data.teams.find(t=>t.id===$('teams').value);
const selected=id=>current().players.find(p=>p.mint===$(id).value);
let data,busy=false,loading=false;
function choices(id,options){
  const old=$(id).value;
  $(id).replaceChildren(...options.map(([value,label])=>new Option(label,value)));
  if(options.some(([v])=>v===old))$(id).value=old;
}
function target(id,s){
  const p=selected(id);
  return p?{mint:p.mint,name:p.name,proof:p.proof,skill:$(s).value}:null;
}
function playerLabel(p){
  return [p.name,p.position,p.remaining+' left'].join(' · ');
}
function update(){
  const p=selected('player');
  const team=current().id;
  $('profile-link').hidden=!p.playerId;
  if(p.playerId){
    const club=team.slice('office:'.length);
    if(location.hash)preference(data.wallet).set(club);
    $('profile-link').href=squadPath(club,p.playerId);
    history.replaceState(null,'',trainingPath(club,p.mint));
  }else if(location.hash)history.replaceState(null,'',location.pathname);
  choices('skill',p.skills.map(s=>[s,skill(s)]));
  choices('backup',[['','Release slot if unavailable'],...current().players.filter(q=>q!==p && q.remaining && !q.absence)
    .map(q=>[q.mint,playerLabel(q)])]);
  const b=selected('backup');
  $('condition').textContent=[p.ability===null?'Unassessed':'Ability '+p.ability+' / 1,000',
    p.absence?'Unavailable · '+p.absence:'Available for training'].join(' · ');
  $('other').hidden=!b;
  choices('alternative',(b?.skills??[]).map(s=>[s,skill(s)]));
  const text=[describe(target('player','skill')),b?'Backup · '+describe(target('backup','alternative')):'',
    $('repeat').checked?'Repeats until stopped or control changes.':'This week only.'];
  if(!current().available)text.push('No club sessions left.');
  if(!p.remaining)text.push('This player has no sessions left.');
  if(p.absence && !b)text.push('Will skip if still unavailable.');
  if(p.ability===null)text.push('Workload only until a verified assessment arrives.');
  $('summary').textContent=text.filter(Boolean).join(' — ');
  $('save').disabled=busy || !current().available || !p.remaining;
}
function render(mint){
  const t=current();
  $('until').textContent='Week ends '+when(data.end);
  $('left').textContent=t.available+' / 6';
  $('meter').replaceChildren(...Array.from({length:6},(_,i)=>Object.assign(node('span',''),{className:i<t.available?'free':''})));
  $('trained').textContent=t.trained+' / '+t.players.length;
  choices('player',t.players.map(p=>[p.mint,playerLabel(p)]));
  if(mint)$('player').value=mint;
  update();
  $('plans').replaceChildren();
  if(!t.plans.length)$('plans').append(node('p','No plans saved. Team training continues.'));
  for(const p of t.plans){
    const entry=node('article',''),button=node('button',p.repeat?'Stop plan':'Cancel session');
    button.className='secondary';
    button.onclick=()=>sign({action:'stop',id:p.id});
    entry.append(node('strong',describe(p.primary)),node('p',p.repeat?'Every game week':'This week only'));
    if(p.backup)entry.append(node('p','Backup · '+describe(p.backup)));
    entry.append(button);$('plans').append(entry);
  }
  $('report').replaceChildren();
  if(!t.report.length)$('report').append(node('p','Your focused sessions will appear here.'));
  for(const r of t.report){
    const entry=node('article','');
    entry.append(node('small',r.week===data.week?'This week':'Last week'),node('p',r.name+' · '+r.note));
    if(r.status==='completed')entry.append(node('strong',skill(r.skill)+' · '+r.weight+'%'),
      node('p',r.gain===null?'Workload recorded. Waiting for a verified ability reading.':
        'Skill +'+(r.skillGain/1000).toFixed(3)+' · Ability +'+(r.gain/1000).toFixed(3)));
    if(r.status==='reserved')entry.append(node('p',skill(r.skill)+' · Due from '+when(r.createdAt+data.delay)));
    $('report').append(entry);
  }
}
async function api(body){
  const r=await fetch('/api/training',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  const result=await r.json();
  if(!r.ok)throw Error(result.error||'Refresh your training report.');
  return result;
}
async function refresh(message=''){
  data=await api();
  if(data.wallet!==document.body.dataset.wallet){location.reload();return;}
  const options=new URLSearchParams(location.hash.slice(1));
  const linked=linkedTraining(data.teams,options);
  if((options.has('club') || options.has('player')) && !linked){
    data.teams=[];
    $('workspace').hidden=true;
    $('empty').hidden=false;
    $('status').textContent='';
    $('reason').textContent='This player is unavailable to this wallet for training. Check your registered squad.';
    return;
  }
  $('status').textContent=message;
  $('empty').hidden=!!data.teams.length;
  $('workspace').hidden=!data.teams.length;
  if(!data.teams.length){
    $('reason').textContent=data.open?'Register a club and choose “Use free squad”, or sign in as the manager of an active squad.':'Training opens when your season starts.';
    return;
  }
  const club=preference(data.wallet).read();
  const preferred=trainingTeam(data.teams,club);
  const existing=$('teams').value;
  choices('teams',data.teams.map(t=>[t.id,t.label]));
  if(linked){
    $('teams').value=linked.team.id;
    render(linked.player.mint);
    return;
  }
  if(!existing && preferred)$('teams').value=preferred;
  if((existing && existing!==$('teams').value) || (!existing && club && !preferred))
    $('status').textContent='Your selected squad is unavailable. Check the squad below before making a plan.';
  render();
}
async function sign(action){
  if(busy || loading)return;
  busy=true;
  const order={...action,origin:location.origin,wallet:data.wallet,epoch:data.epoch,team:current().id,week:data.week,expires:Date.now()+90000};
  document.querySelectorAll('#workspace button,#workspace select,#repeat').forEach(e=>e.disabled=true);
  $('status').textContent='Review the training message in Solflare. No tokens move.';
  try{
    const wallet=await connectLoanWallet();
    const bytes=await wallet.sign(new TextEncoder().encode(weekMessage(order)));
    await api({order,signature:btoa(String.fromCharCode(...bytes))});
    await refresh(order.action==='book'?'Session reserved.':'Plan stopped. Completed training is unchanged.');
  }catch(e){$('status').textContent=e.message;}
  finally{
    busy=false;
    document.querySelectorAll('#workspace button,#workspace select,#repeat').forEach(e=>e.disabled=false);
    if(data.teams.length)update();
  }
}
$('teams').onchange=()=>{
  const id=current().id;
  if(id.startsWith('office:'))preference(data.wallet).set(id.slice('office:'.length));
  render();
};
addEventListener('hashchange',reload);
$('plan').onchange=update;
$('plan').onsubmit=e=>{
  e.preventDefault();
  sign({action:'book',id:crypto.randomUUID(),primary:target('player','skill'),
    backup:target('backup','alternative'),repeat:$('repeat').checked});
};
function reload(){
  if(busy || loading)return;
  loading=true;
  refresh().catch(e=>{$('status').textContent=e.message;}).finally(()=>{loading=false;});
}
$('refresh').onclick=reload;
reload();
setInterval(()=>{
  if(!document.hidden && data?.teams.length && (Date.now()>=data.end ||
    current().report.some(r=>r.status==='reserved') || current().trained<current().players.length))reload();
},15000);
