import {localTime as date} from './club-time.js';
import {renderCalendar,scoreFor,resumeFriendly,friendlyPath,friendlyStatus} from './club-calendar.js';
import {recruitmentStep} from './recruitment.js';
import {renderFinances} from './club-finances.js';
import {clubNavigation} from './club-navigation.js';
import {marketPath,squadPath,matchesPath} from './squad-links.js';
import {homeState,preference,destination,inboxTasks} from './manager-context.js';
import {visitScope,visit,briefing} from './manager-brief.js';

const $=id=>document.getElementById(id);
const selection=preference(document.body.dataset.wallet);
const money=value=>value.toLocaleString('en-GB')+' test BB';
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const link=(text,href)=>Object.assign(el('a',text),{href});
function row(parent,title,body,href,optional=false){
  const box=document.createElement('article');
  if(optional)box.className='optional';
  box.append(href?link(title,href):el('strong',title),el('p',body));
  parent.append(box);
}
const modes=[...$('view').querySelectorAll('button')];
function setMode(brief){
  document.querySelector('.home').classList.toggle('brief',brief);
  modes.forEach((b,i)=>b.setAttribute('aria-pressed',String(brief===(i===0))));
}
modes.forEach((b,i)=>b.onclick=()=>{
  setMode(i===0);
  try{localStorage.setItem('ballerz.brief',String(i===0));}catch{/* This visit only. */}
});
try{setMode(localStorage.getItem('ballerz.brief')==='true');}catch{/* Use detailed view. */}
async function render(data){
  const {clubs,club:c,state,title,tag,url}=homeState(data,selection.read());
  const scope=await visitScope(data,c);
  const since=visit(scope,data.now,false);
  const brief=briefing(data,c,since);
  $('important').replaceChildren(...brief.deadlines.map(n=>link(n.label,n.href)));
  $('changes').replaceChildren();
  if(since && brief.updates.length)$('changes').append(el('strong','Since your last visit'),...brief.updates.map(u=>link(u.label,u.href)));
  const {hold}=data;
  clubNavigation($('team-nav'),c);
  $('practice-roles').hidden=!!c;
  if(c)selection.set(c.id);
  const team=c?.squad,sheet=team?.sheet;
  const deadline=hold && date(hold.expires);
  const instructions={
    new:['New manager','Reserve a name, then confirm it in Solflare to register your club.','Choose a name'],
    review:['Name under review','Your club is not registered yet. Keep this name under review until '+deadline+' or choose an available suggestion to start sooner.','View reservation'],
    reserved:['Name reserved','Confirm by '+deadline+' to register this club. Your name is only reserved until you sign.','Finish registration'],
    invitation:['Invitation','Check the proposed role or ownership change before accepting.','Review invitation'],
    frozen:['Club changes paused','An ownership change is pending. Check the handover and recovery deadlines.','Review change'],
    reviewRename:['Rename under review','Your current name stays in place while the new name is reviewed.','Check rename'],
    rename:['Rename pending','Confirm the new name by '+deadline+' or keep your current name.','Review rename'],
    staff:['Club appointment','Manage your responsibilities in the club office.','View responsibilities'],
    choose:['Club registered','Start with a free squad of 18 players and 12 academy reserves.','Choose your squad'],
    waiting:['Club registered','The owner can activate the first squad in the club office.','View squad options'],
    lineup:['Team sheet due','Choose your XI against '+sheet?.opponent+' by '+date(sheet?.deadline)+'.','Pick your team'],
    submitted:['Team sheet received','You can change your XI until '+date(sheet?.deadline)+'.','Review team sheet'],
    locked:['Team sheet locked','The submission deadline has passed. Refresh after the match for the result.','View fixture'],
    result:['Match complete','Your latest match against '+sheet?.opponent+' has finished.','View result'],
    active:['First team','Review your players, academy reserves and upcoming matches.','Manage squad']
  };
  const recruiting=team?.recruitment?.pending && state==='choose';
  if(recruiting)instructions.choose=['Coast League','Build your squad with 1,000,000 test BB. Your choices save automatically.','Resume recruitment'];
  const league=$('division-link') && team?.active && !c.frozen;
  const [label,guide,action]=league?['Coast League','Your league is saved on this computer. View the table and play your next match.','Open Devnet league']:instructions[state];
  const squadNav=document.querySelector('.club-nav a[data-team]');
  squadNav.hidden=!team || c.frozen;
  document.querySelector('.club-nav a[href^="/club.html"]').href=c?destination(c):'/club.html';
  if(team && !c.frozen)squadNav.href=team.active?squadPath(c.id):destination(c,'squad');
  $('role').textContent=[label,tag].filter(Boolean).join('  /  ');
  $('identity').textContent=title;
  $('guidance').textContent=guide;
  $('next').href=league?'/division.html':recruiting?'/recruit.html':url;
  $('next').textContent=action;
  $('next').setAttribute('aria-label',action);
  $('switch').replaceChildren();
  if(clubs.length>1){
    const picker=document.createElement('select');
    picker.setAttribute('aria-label','Current club');
    for(const item of clubs)picker.add(new Option(item.name+' · '+item.role,item.id));
    picker.onchange=()=>{selection.set(picker.value);refresh();};
    $('switch').append(picker);
  }
  const summary=$('summary'),messages=$('messages');
  summary.replaceChildren();messages.replaceChildren();
  $('heading').textContent=c?'Club overview':'Registration';
  if(!c){
    const pending=state==='review',reserved=state==='reserved';
    row(summary,'01   Choose a name',pending?'Open your reservation to review a different name or wait for a decision.':reserved?'Reserved until '+deadline:'Use a suggestion or enter your own.');
    row(summary,'02   Register your club',reserved?'Ready for your signature.':'Confirm the reservation with your connected wallet.');
    row(summary,'03   Pick your squad',$('division-link')?'Prepare your first team for the Coast League.':'Prepare your first team for the opening cup.');
  }else{
    if(team && !c.frozen){
      if(brief.result)row(summary,'Last result',brief.result.label,brief.result.href);
      const match=resumeFriendly(c.matches);
      if(match)row(summary,'Resume friendly vs '+(match.opponent??'Eastport Rovers'),friendlyStatus(match),friendlyPath(match));
      if(team.active)row(summary,'Players',team.players.length+' registered · '+team.academy.length+' academy reserves');
      else row(summary,'First team','No active squad yet',destination(c,'squad'));
      if(team.active){
        const plan=team.rolePlan;
        row(summary,'Team plan',plan?plan.formation+' · '+plan.promises.length+(plan.promises.length===1?' planned role':' planned roles'):
          team.planStale?'Availability changed. Review your XI in Role planner.':'Open Role planner to save an XI and plan minutes or training.',null,true);
        const sellable=team.players.filter(p=>p.mint && p.kind!=='club-bound').length;
        row(summary,'Recruitment',sellable?sellable+' titled players · '+(c.market?.sales.length??0)+' listed':
          'Your players stay with the club. Use the transfer market to compare prospects and save a shortlist.',null,true);
      }
      if(sheet)row(summary,'vs '+sheet.opponent,sheet.result?scoreFor(sheet):
        'Lineup deadline · '+date(sheet.deadline),destination(c,'squad'));
      else row(summary,'Fixtures','No team sheet due.',destination(c));
      if(team.draw){
        const step=recruitmentStep(team,data.now,c.role==='owner');
        row(summary,'Recruitment · '+step.title,step.note,destination(c,'recruit'));
      }else if(team.active)row(summary,'Explore recruitment','Compare prospects and the full cost of a funded squad.',destination(c,'recruit'),true);
      if(team.incoming==='banned' && !c.cash)row(summary,'Transfer ban','The owner must settle overdue wages before bringing in players.',destination(c));
      if(team.incoming==='awaiting reconciliation')row(summary,'Transfers paused','Waiting for the completed wage years to be reconciled.',destination(c,'wallet'));
    }
    if(c.wallet && !c.frozen)row(summary,'Club finances',money(c.wallet.unrestricted)+' received · '+money(c.wallet.reserved)+' reserved','#finance',true);
    if(!c.frozen && c.cash?.arrears)row(summary,'Unpaid wages',money(c.cash.arrears)+' outstanding. Incoming transfers are blocked.',destination(c,'wallet'));
    if(!team || c.frozen)row(summary,'Club office','View your role and permissions.',destination(c));
    if(!clubs.some(item=>item.role==='owner'))row(summary,hold?'Your name reservation':'Register your own club',
      hold?hold.name+' · '+date(hold.expires):'Keep your existing appointment.','/club.html#registration');
  }
  for(const o of c?.market?.sales??[]){
    const player=c.squad.players.find(p=>p.id===o.player);
    if(player && o.responses)row(messages,(o.selected?'Buyer selected':'Purchase interest')+' · '+player.name,
      (o.selected?'Separate settlement required':o.responses+' interested')+' · Closes '+date(o.until),marketPath(c.id,o.player));
  }
  for(const o of c?.market?.requests??[])if(o.selected)row(messages,'Your club was selected · '+o.name,
    'Settlement pending · Closes '+date(o.until),marketPath(c.id,null,o.listing));
  if(c && !c.frozen)for(const invite of c.friendlies??[]){
    if(invite.incoming)row(messages,'Friendly invitation · '+invite.name,'Respond by '+date(invite.expires),matchesPath(c.id));
  }
  for(const task of inboxTasks(data))row(messages,task.label,task.body,task.href);
  for(const notice of data.notices)row(messages,date(notice.at),notice.body);
  if(!messages.childElementCount)row(messages,'No new notices','Registration updates and invitations will appear here.');
  renderCalendar($('calendar'),data,c);
  renderFinances($('finance'),data,c);
  $('dashboard').hidden=false;
  if(!document.hidden)visit(scope,data.now,true);
  return brief.deadlines.map(d=>d.at);
}
let timer;
async function refresh(){
  if($('refresh').disabled)return;
  clearTimeout(timer);
  $('refresh').disabled=true;
  $('dashboard').hidden=true;
  document.querySelector('.club-nav a[data-team]').hidden=true;
  document.querySelector('.club-nav a[href^="/club.html"]').href='/club.html';
  $('switch').replaceChildren();
  $('status').textContent='Checking your club registration…';
  try{
    const res=await fetch('/api/office',{cache:'no-store'});
    if(res.status===401){location.reload();return;}
    if(!res.ok)throw Error();
    const data=await res.json();
    if(data.wallet!==document.body.dataset.wallet){location.reload();return;}
    const due=await render(data);
    $('status').textContent='';
    const events=[...due,data.hold?.expires,...data.clubs.flatMap(c=>[c.squad?.sheet?.deadline,c.squad?.sheet?.kickoff,
      c.squad?.draw?.closes,c.squad?.draw?.approvalUntil,c.cash?.expires*1000])];
    const next=Math.min(...events.filter(time=>time>data.now));
    if(Number.isFinite(next))timer=setTimeout(refresh,Math.min(2147483647,Math.max(1000,next-data.now+300)));
  }catch{
    $('status').textContent='Could not check your club. Refresh to try again before registering.';
  }finally{$('refresh').disabled=false;}
}
$('refresh').onclick=refresh;
addEventListener('pageshow',e=>{if(e.persisted)refresh();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
refresh();
