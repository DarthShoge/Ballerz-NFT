import {destination,inboxTasks} from './manager-context.js';
import {squadPath,plannerPath,matchesPath,trainingPath} from './squad-links.js';
import {friendlyPath} from './club-calendar.js';
import {reportPath} from './club-form.js';
import {localTime} from './club-time.js';
import {namedPlayer,selectionStory} from './selection-story.js';

const seat='manager';
export const rounds=[3,6,8,11,13,16,18];
const day=86400000;

// A suggested pace only. No kickoff, payment or forfeit follows this clock.
export function weekPlan(start,now,completed){
  const today=Math.max(1,Math.floor((now-start)/day)+1);
  const target=rounds[Math.min(today,7)-1];
  return {today,target,remaining:Math.max(0,target-completed)};
}
export function ordinal(n){
  return n+(['th','st','nd','rd'][n]??'th');
}
export function deskModel(league,office,training){
  const {completed,teams,table}=league;
  const club=office.clubs.find(c=>c.role==='owner' && c.id===league.club?.id);
  if(!league.recruitment || !!league.club!==!!club || (club &&
    (club.frozen!==league.club.frozen || !!club.squad?.active!==league.club.active)))
    throw Error('Club changed. Reload your desk.');
  const ready=!!club?.squad?.active && !club.frozen;
  const receipt=ready?club.squad.recruitment:null;
  if(ready && receipt?.season!==league.season)throw Error('Check your registration.');
  const title=club?.name??office.hold?.name??'Coast League';
  const name=id=>id===seat?club?.name??'Your club':teams.find(t=>t.id===id).name;
  const calendar=league.games.filter(g=>g.sides.includes(seat)).map(g=>{
    const home=g.sides[0]===seat,opponent=g.sides[Number(home)];
    const score=g.final?.score;
    const result=!g.final?null:!score?'–':score[0]===score[1]?'D':(score[0]>score[1])===home?'W':'L';
    return {...g,home,opponentId:opponent,opponent:name(opponent),names:g.sides.map(name),result,
      line:g.sides.map(name).join(' '+(score?.join('–')??(g.final?'abd.':'v'))+' ')};
  }).sort((a,b)=>a.round-b.round);
  const next=calendar[completed],last=calendar[completed-1];
  const entry=table.findIndex(t=>t.club===seat);
  const position=entry+1, points=table[entry].points;
  const work=ready?training?.teams.find(t=>t.id==='office:'+club.id):null;
  const pace=ready?weekPlan(receipt.at,office.now,completed):null;
  const news=inboxTasks(office).map((task,i)=>({...task,id:'office-'+i,icon:'Inbox'}));
  const add=(id,icon,label,body,href)=>news.push({id,icon,label,body,href});
  const plan=club?.squad?.rolePlan;
  const unavailable=ready?club.squad.players.filter(p=>p.unavailable):[];
  const report=g=>club.form?.find(r=>r.kind==='division' && r.fixture===g.fixture);
  const matchUrl=g=>report(g)?reportPath(club.id,'division',g.fixture):friendlyPath({id:g.fixture});
  let headline,summary,action,href,feature,tag='Coast League';
  const choose=(h,s,a,u)=>{headline=h;summary=s;action=a;href=u;};
  if(!club){
    const hold=office.hold;
    if(hold)choose(hold.ticket?'Your name is under review':'Make it official',
      hold.ticket?'Check the name decision or choose an alternative.':'Confirm your reservation by '+localTime(hold.expires)+' to enter the draft room.',
      'Review registration','/club.html#registration');
    else choose('What will you call your club?',
      'Nine clubs are waiting. Choose a name, recruit 18 players with 1,000,000 test BB and take them through a home and away season.',
      'Choose a name','/club.html#registration');
  }else if(club.frozen){
    choose('Review the handover','Club decisions are paused until the ownership change is resolved.','Open club office',destination(club));
  }else if(!ready){
    choose('Who gets the shirt?','Compare recruits, try a formation and play one exhibition before signing. Your picks save as you go.',
      'Open recruitment','/recruit.html');
  }else{
    if(next)tag=next.opponent+' · '+(next.home?'Home':'Away')+' · Round '+next.round;
    if(!next)choose(position===1?'Champions of the Coast':ordinal(position)+' in the Coast League',
      'You finished with '+points+' points from 18 matches. Review the table and your final run of form.',
      'View final table','/division.html');
    else if(next.fixture)choose('Back to the match',
      'Your fixture against '+next.opponent+' is already open. Return to the saved team sheet or live match.',
      'Resume match',friendlyPath({id:next.fixture}));
    else if(club.squad.planStale || unavailable.some(p=>plan?.xi.includes(p.id)))choose('Who steps in?',
      'Your saved XI needs a change. Check player availability and the alternatives before picking your team.',
      'Review starters',plannerPath(club.id));
    else choose(completed?'How will you face '+next.opponent+'?':'Who starts the opener?',
      (last?'After the '+({W:'win',D:'draw',L:'defeat'}[last.result]??'match')+' against '+last.opponent+', ': 'Your first match is '+(next.home?'at home to ':'away to ')+next.opponent+'. ')+
      (last?'will you keep your shape or change the XI?':'Review your '+(plan?.formation??'starting XI')+' and pick the team.'),
      'Pick team','/division.html');
    for(const [i,p] of unavailable.entries())add('absence-'+completed+'-'+i,'Squad',p.name+' unavailable',p.unavailable,squadPath(club.id,p.id));
    if(last){
      if(action==='Pick team'){
        const story=selectionStory(club,league.record,calendar,completed);
        if(story){
          headline=story.headline;summary=story.summary;
          feature=namedPlayer(club,story.player);
        }
      }
      const star=report(last)?.players.find(p=>p.playerOfTheMatch);
      const winner=namedPlayer(club,star?.id);
      if(winner)add('star-'+completed,'Result',winner.name+' named player of the match',
        'Round '+completed+' · '+star.minutes+' minutes',squadPath(club.id,star.id));
      add('round-'+completed,'Fixtures',last.line,'Round '+completed+' · View match report',matchUrl(last));
    }
    if(work){
      const recent=work.report[0];
      if(recent)add('report-'+recent.createdAt+'-'+recent.status+'-'+work.report.length,'Training',recent.name+' · Training report',
        recent.backupUsed?'Trained in place of '+recent.plannedName:recent.note,
        recent.trainingId?trainingPath(club.id,recent.trainingId):'/weekly.html');
      if(work.available)add('practice-'+training.week+'-'+work.available,'Training',work.available+' focused sessions available',
        'Development coach · Plan training','/weekly.html');
    }
    if(plan)add('plan-'+plan.savedAt,'Tactics',plan.formation+' on the team sheet','Review roles and playing time',plannerPath(club.id));
    add('recruit','Squad','Your 18 signings','Recruitment · '+receipt.spentBB.toLocaleString('en-GB')+' test BB spent',squadPath(club.id));
    for(const g of calendar.slice(0,Math.max(0,completed-1)).reverse())
      add('round-'+g.round,'Fixtures',g.line,'Round '+g.round+' · Match report',matchUrl(g));
  }
  const count=new Map();
  for(const n of office.notices??[]){
    const i=count.get(n.at)??0;
    count.set(n.at,i+1);
    add('notice-'+n.at+'-'+i,'Press',n.body,'Club office · '+localTime(n.at),'/club.html#alerts');
  }
  const lock=!ready||!next?null:league.sheetLocked?'Team sheet locked · Match in progress':
    next.fixture && league.sheetLocked!==false?'Check the team sheet in Match centre':'Team sheet locks when you confirm the XI';
  return {title,club,ready,receipt,tag,headline,summary,action,href,feature,news,pace,work,next,last,calendar,lock,
    position,points,table:table.map(row=>({...row,name:name(row.club)})),completed,
    lastUrl:ready && last?matchUrl(last):null,history:ready?matchesPath(club.id):null};
}
