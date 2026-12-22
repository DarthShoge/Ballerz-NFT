import {renderReport,recentResults,reportPath} from './club-form.js';
import {workspace,signClubAction,startFriendly} from './club-workspace.js';
import {destination} from './manager-context.js';
import {clubNavigation} from './club-navigation.js';
import {matchesPath} from './squad-links.js';
import {renderCalendar,scoreFor,resumeFriendly,friendlyPath,friendlyStatus} from './club-calendar.js';
import {localTime} from './club-time.js';

const $=id=>document.getElementById(id);
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const link=(text,href)=>Object.assign(el('a',text),{href,className:'action'});
$('refresh').onclick=()=>location.reload();

function status(text){
  $('status').textContent=text;
  $('status').scrollIntoView({block:'nearest'});
}
async function run(action){
  $('content').inert=true;
  status('Preparing your match…');
  try{await action();}
  catch(e){
    $('content').hidden=true;
    status(e.message+' Refresh to check saved changes.');
  }
}
function render({data,club}){
  const {squad,friendlies,matches}=club;
  const {sheet,rolePlan}=squad;
  $('club').textContent=club.name+' · '+club.role;
  clubNavigation($('links'),club,matchesPath);
  const params=new URLSearchParams(location.hash.slice(1));
  if(params.has('fixture') || params.has('kind')){
    $('overview').hidden=true;
    $('status').textContent='';
    $('content').hidden=false;
    return;
  }
  const next=$('next-game');
  const title=el('h2',sheet?'vs '+sheet.opponent:'No fixture due');
  title.id='opponent';
  next.append(el('small',sheet?.neutral?'Neutral qualifier':sheet?.computer?'Opening cup':'Competitive fixtures'),title);
  if(sheet){
    const locked=data.now>=sheet.deadline;
    const note=sheet.result?'Full time · '+scoreFor(sheet):locked?'Team sheet locked':
      (sheet.receipt?'Submitted · Revise by ':'Submit by ')+localTime(sheet.deadline);
    next.append(el('p',note));
    if(sheet.neutral)next.append(el('p','Qualifiers use temporary squads.'));
    const played=sheet.result && squad.history?.find(g=>g.fixture===sheet.fixture && g.report);
    const target=played?reportPath(club.id,played.report,sheet.fixture):destination(club,'squad');
    next.append(link(sheet.result?'See result':locked?'See locked team':sheet.receipt?'Review selection':'Pick team',target));
  }
  $('selection').textContent=rolePlan?'Saved XI · '+rolePlan.formation+' · '+rolePlan.promises.length+(rolePlan.promises.length===1?' draft role':' draft roles'):
    squad.planStale?'Availability changed. Review your XI in Role planner.':'Choose your starting XI in Match centre.';
  $('play').onclick=()=>run(()=>startFriendly(club.id));
  const resume=resumeFriendly(matches);
  if(resume){
    $('resume').href=friendlyPath(resume);
    if(resume.phase==='live' || resume.phase==='half-time')$('resume').textContent='Return to live match';
    $('resume').hidden=false;
    $('resume').after(el('p','vs '+(resume.opponent??'Eastport Rovers · AI')+' · '+friendlyStatus(resume)));
  }
  recentResults($('recent'),club);
  renderCalendar($('calendar'),data,club);
  const candidates=data.clubs.filter(c=>c.id!==club.id && !['owner','manager'].includes(c.role) &&
    !friendlies.some(f=>f.opponent===c.id));
  $('rival').append(new Option('Select a club',''),...candidates.map(c=>new Option(c.name+' · @'+c.handle,c.id)));
  const rival=params.get('rival');
  if(candidates.some(c=>c.id===rival))$('rival').value=rival;
  if(!candidates.length){
    $('invite').hidden=true;
    $('invitations').append(el('p','No other clubs available to invite.'));
  }
  function sign(action,id,ticket){
    const other=data.clubs.find(c=>c.id===id);
    if(!other)return;
    run(async()=>{
      status('Review the friendly invitation in Solflare.');
      await signClubAction(data,club,action,{opponent:id,handle:other.handle,revision:String(other.rev),...(ticket && {ticket})});
      location.reload();
    });
  }
  $('invite').onsubmit=e=>{e.preventDefault();sign('friendlyInvite',$('rival').value);};
  for(const f of friendlies){
    const box=el('article',''),actions=el('div','');
    actions.className='desk-actions';
    function action(text,key){
      const b=el('button',text);
      b.className=key==='friendlyAccept'?'primary':'secondary';
      b.onclick=()=>sign(key,f.opponent,f.ticket);actions.append(b);
    }
    if(f.incoming)action('Accept friendly','friendlyAccept');
    action(f.incoming?'Decline':'Cancel invitation','friendlyDismiss');
    box.append(el('strong',f.name+' · @'+f.handle),el('p',(f.incoming?'Received':'Sent')+' · Expires '+localTime(f.expires)),actions);
    $('invitations').append(box);
  }
  $('status').textContent='';
  $('content').hidden=false;
  if(rival)($('rival').value?$('rival'):$('invitations')).scrollIntoView({block:'center'});
}
addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
addEventListener('hashchange',()=>location.reload());
try{
  const ctx=await workspace();
  render(ctx);
  await renderReport($('report'),ctx.club,ctx.data.wallet,new URLSearchParams(location.hash.slice(1)));
}catch(e){status(e.message);}
