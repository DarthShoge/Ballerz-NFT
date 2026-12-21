import {GAME_WEEK_MS} from './world-clock.js';
import {requireClub as check} from './club-names.js';
import {instructions,filters,quote} from '../public/staff-terms.js';
import {technicalSkills} from './training-load.js';
import {draw} from './recruitment-pool.js';
import {careerFor,squadImpression} from './coach-careers.js';
import {assessment} from './scout-view.js';
import {publicProfile} from './player-development.js';

// #272. Local pricing study. This allowance has no wallet or treasury entry.
const allowance=1000;
const directory=[
  ['silva','Rui Silva','Assistant manager','Fast transitions','4-3-3','High',350,'Compare two attacking options'],
  ['patel','Maya Patel','First team coach','Keep the ball','4-2-3-1','Low',250,'Plan a focused session'],
  ['diallo','Amadou Diallo','Scout','Recruit for depth','4-4-2','Low',150,'Identify a position to scout'],
  ['walker','Jo Walker','Youth coach','Develop from within','4-3-3','Medium',300,'Review a young prospect'],
  ['bellini','Marco Bellini','Tactical analyst','Compact defence','4-4-2','Low',200,'Review your last three results'],
  ['reed','Tessa Reed','Fitness coach','Rotate the squad','4-2-3-1','Low',150,'Check recent workload'],
  ['santos','Inês Santos','Director of football','Plan succession','4-3-3','Medium',400,'Check succession in your oldest position']
].map(([id,name,role,style,shape,risk,fee,job])=>({id,name,role,style,shape,risk,fee,job}));

export function staffFunds({income=allowance,wages=0,restricted=0,arrears=0,cap=allowance}={}){
  if(![income,wages,restricted,arrears,cap].every(n=>Number.isSafeInteger(n)&&n>=0)||arrears)return 0;
  return Math.max(0,Math.min(cap,income-wages-restricted));
}
const held=o=>o.cancelled || o.followup?0:o.maximum-o.fee;
// Keep receipts for audit. Drop private recommendations and authority once
// the appointment expires or its owner changes.
export function retireOrders(team,now,transfer=false){
  for(const o of team.staffOrders??[]){
    if(!transfer && o.week+GAME_WEEK_MS>now && team.recruitment?.season===o.season)continue;
    if(transfer && o.week+GAME_WEEK_MS>now)o.cancelled??=now;
    delete o.proof;delete o.report;delete o.choices;
    if(o.followup)o.followup=true;
  }
}
const mine=(o,owner,epoch)=>o.owner===owner && o.epoch===epoch;
// #305. Grade and fee are a single server offer. Senior never silently
// discloses exact skills. The bot requires a separate, explicit choice.
function scoutPackages(qualification){
  switch(qualification){
    case 'Trainee':return [{coverage:'mid',fee:150},{coverage:'good',fee:300}];
    case 'Qualified':return [{coverage:'good',fee:150}];
    case 'Senior':return [{coverage:'good',fee:150},{coverage:'generational',fee:500}];
    default:return [];
  }
}
export function activeScout(t,owner,epoch,start,now){
  if(!t.active || !t.recruitment?.receipt || now<start)return;
  const weekStart=start+Math.floor((now-start)/GAME_WEEK_MS)*GAME_WEEK_MS;
  const order=t.staffOrders?.find(o=>o.id==='diallo' && o.season===t.recruitment.season &&
    o.week===weekStart && o.at>=weekStart && o.at<=now && o.ref && o.report && !o.cancelled && mine(o,owner,epoch));
  if(!order?.scouting)return;
  const {coverage,qualification}=order.scouting;
  if(!scoutPackages(qualification).some(x=>x.coverage===coverage))return;
  return {grade:coverage,qualification,end:weekStart+GAME_WEEK_MS};
}
export function specialistDesk(t,owner,epoch,start,now,players,history,funds={},careerData){
  if(!t.active || !t.recruitment?.receipt || now<start)return;
  const week=start+Math.floor((now-start)/GAME_WEEK_MS)*GAME_WEEK_MS;
  const end=week+GAME_WEEK_MS;
  const orders=t.staffOrders??[];
  if(orders.some(o=>o.week>week))return;
  const current=orders.filter(o=>o.week===week && o.season===t.recruitment.season);
  const spent=current.reduce((n,o)=>n+o.fee+(o.followup?o.fee:0),0);
  const reserved=current.reduce((n,o)=>n+held(o),0);
  const cap=t.staffCap??allowance;
  const limit=staffFunds({...funds,cap});
  const available=Math.max(0,limit-spent-reserved);
  const fit=players.filter(p=>!p.unavailable && p.assessment);
  const matches=history.filter(g=>!g.ruling && g.score).slice(0,3);
  const evidence={
    silva:fit.filter(p=>p.position==='FW').length+' available forwards',
    patel:fit.filter(p=>p.position==='MF').length+' available midfielders',
    diallo:fit.length+' available against a 4-4-2',
    walker:fit.filter(p=>p.age<=23 && p.assessment.potential).length+' assessed prospects aged 23 or under',
    bellini:matches.length+' recent results',
    reed:matches.length+' recent team sheets',
    santos:fit.length+' available players by age and position'
  };
  const blocked={
    silva:fit.filter(p=>p.position==='FW').length<2 && 'Need two forwards',
    patel:!fit.length && 'Need an available player',
    walker:!fit.some(p=>p.age<=23 && p.assessment.potential) && 'Need a prospect',
    bellini:!matches.length && 'Play a match first',
    reed:!matches.some(g=>g.players.some(line=>line.minutes>0 && fit.some(p=>p.id===line.id))) && 'Need recent minutes'
  };
  const offers=directory.map(person=>{
    const receipt=current.find(o=>o.id===person.id);
    const career=careerFor(person.id,orders,owner,epoch,now,careerData);
    const packages=person.id==='diallo'?scoutPackages(career.qualification):null;
    const terms={version:String(t.version),season:t.recruitment.season,specialist:person.id,
      name:person.name,job:person.job,fee:String(person.fee),week:String(week),end:String(end),
      ...(packages && {coverage:packages[0].coverage,qualification:career.qualification}),
      ...instructions,maximum:String(person.fee)};
    const permitted=receipt && mine(receipt,owner,epoch);
    const status=receipt?(permitted?(receipt.cancelled?'Cancelled':'Delivered'):'Booked'):person.fee>available?'Over budget':
      !fit.length?'No available players':blocked[person.id]||'Available';
    return {...person,terms,status,evidence:evidence[person.id],
      career,...(packages && {packages}),
      ...(permitted && {report:receipt.report,delivered:receipt.at,followup:receipt.followup,
        contract:{id:receipt.ref,duty:receipt.duty,fee:receipt.fee,maximum:receipt.maximum,scouting:receipt.scouting,
          reserved:held(receipt),due:receipt.due,cancelled:receipt.cancelled,updated:receipt.updated}})};
  });
  const completed=current.length+current.filter(o=>o.followup).length;
  const archive=orders.filter(o=>o.week<week && mine(o,owner,epoch)).slice(-14).map(o=>({
    id:o.id,at:o.at,earned:o.fee*(o.followup?2:1),released:o.followup?0:o.maximum-o.fee,ref:o.ref
  }));
  const service={contracts:current.length,requested:current.length+current.filter(o=>o.due).length,
    completed,released:current.filter(o=>o.cancelled&&!o.followup).reduce((n,o)=>n+o.maximum-o.fee,0),
    averageFee:completed?Math.round(spent/completed):0,modelCalls:0,automaticRetries:0};
  return {allowance:limit,cap,spent,reserved,available,week,end,offers,archive,completed,service,
    paused:!!funds.arrears,
    targets:fit.filter(p=>p.draftAttributes||p.drafted).map(p=>({id:p.id,name:p.name,skills:technicalSkills(p.position)}))};
}

// Advice is based only on information already visible to the club.
// Never use the simulation profile or development ceiling to rank a player.
function reportFor(id,players,history,terms,t){
  const fit=players.filter(p=>!p.unavailable && p.assessment);
  const latest=history.filter(g=>!g.ruling && g.score).slice(0,3);
  const minutes=p=>latest.reduce((n,g)=>n+(g.players.find(x=>x.id===p.id)?.minutes??0),0);
  const technical=(a,b)=>b.assessment.technical-a.assessment.technical;
  const attacking=fit.filter(p=>p.position==='FW').sort(technical);
  const positions=['GK','DF','MF','FW'];
  const count=pos=>fit.filter(p=>p.position===pos).length;
  const brief=(text,...people)=>({text,players:people.map(p=>({id:p.id,name:p.name})),
    ...(latest.length && ['bellini','reed','patel'].includes(id) && {
      sources:latest.map(({kind,fixture,score,opponent})=>({kind,fixture,score,opponent}))})});
  check(fit.length,'No eligible players. No fee charged.');
  switch(id){
    case 'silva':{
      check(attacking.length>=2,'Two available forwards are needed. No fee charged.');
      const [a,b]=attacking;
      return brief('Try '+a.name+' up front with '+b.name+' rotating in. Their technical estimates are '+
        a.assessment.technical+'/5 and '+b.assessment.technical+'/5. Check finishing before confirming the XI.',a,b);
    }
    case 'patel':{
      const p=terms.player?fit.find(x=>x.id===terms.player):fit.filter(x=>x.position==='MF').sort(technical).at(-1);
      check(p,'No available midfielder. No fee charged.');
      const load=minutes(p);
      check(load<=Number(terms.minutes),'Workload exceeds the signed limit. No session or fee.');
      return {...brief(p.name+' · '+terms.skill+' · '+load+' recent minutes of '+terms.minutes+
        ' allowed. '+(terms.rest==='0'?'No reserved rest day.':'Rest on day '+terms.rest+'.')+
        ' Keep existing bookings and rest around fixtures.',p),skill:terms.skill};
    }
    case 'diallo':{
      const required={GK:1,DF:4,MF:4,FW:2};
      const pos=positions.sort((a,b)=>(count(a)-required[a])-(count(b)-required[b]))[0];
      const role=terms.position==='any'?(terms.role==='any'?pos:'any'):terms.position;
      // Historical shortlist only. Never return the pool's internal profile or forecast.
      const shortlist=draw(t.id,t.forecastKey).flat(2).filter(p=>(role==='any'||p.position===role) &&
        (terms.role==='any'||p.role===terms.role) && p.age<=Number(terms.age) &&
        p.cost<=Number(terms.budget) && (terms.trait==='any'||p.keys.slice(0,2).includes(terms.trait)) &&
        !players.some(x=>x.id===p.id)).sort((a,b)=>a.cost-b.cost||a.age-b.age).slice(0,3)
        .map(p=>{
          const {name,age,role,cost,keys}=p;
          const {technical,potentialStars}=assessment({...p,profileRatings:publicProfile(p,true)},terms.coverage);
          return {name,age,role,cost,traits:keys.slice(0,2),technical,potentialStars};
        });
      const focus=role==='any'?'Scout '+terms.role+'. ':'Scout '+role+' cover. You have '+count(role)+
        ' available for '+required[role]+' places in a 4-4-2. ';
      return {...brief(focus+(shortlist.length?'Coast draft matches by lowest cost then age.':'No Coast draft matches. Relax a filter.')+
        ' Low confidence. Historical prices only. Current availability is unknown.'),shortlist};
    }
    case 'walker':{
      const p=fit.filter(x=>x.age<=23 && x.assessment.potential).sort((a,b)=>
        b.assessment.potential-a.assessment.potential || a.age-b.age)[0];
      check(p,'No eligible prospect aged 23 or under. No fee charged.');
      return brief('Consider a development role for '+p.name+', age '+p.age+'. Estimated potential '+
        p.assessment.potentialStars.join('–')+'/5. Review again after a focused session.',p);
    }
    case 'bellini':{
      check(latest.length,'Play a match before ordering analysis. No fee charged.');
      const against=latest.reduce((n,g)=>n+g.score[1],0);
      const rival=latest[0].opponent;
      const sample=latest.filter(g=>g.opponent===rival);
      const danger=sample.reduce((n,g)=>n+g.score[1],0);
      return brief('Across '+latest.length+' recent matches you conceded '+against+'. Against '+rival+
        ' you conceded '+danger+' in '+sample.length+'. '+(sample.length<3?'Low':'Moderate')+' confidence. '+
        (danger>=sample.length?'Try a more compact midfield in practice.':'Keep your defensive shape and test an extra runner in practice.'));
    }
    case 'reed':{
      const p=fit.sort((a,b)=>minutes(b)-minutes(a))[0];
      check(minutes(p)>0,'No recent minutes to assess. No fee charged.');
      const cover=fit.filter(x=>x.position===p.position && minutes(x)<minutes(p)).sort((a,b)=>minutes(a)-minutes(b))[0];
      return brief(p.name+' played '+minutes(p)+' minutes across the last '+latest.length+
        ' matches. '+(cover?'Consider '+cover.name+' ('+minutes(cover)+' minutes) for rotation.':'No lighter cover in position.')+
        ' Preserve locked assignments and signed sheets.',p,...(cover?[cover]:[]));
    }
    case 'santos':{
      const p=fit.sort((a,b)=>b.age-a.age)[0];
      const cover=fit.filter(x=>x.position===p.position && x.age<p.age).sort(technical)[0];
      return brief(p.name+' is '+p.age+'. '+(cover?'Trial '+cover.name+' as younger '+p.position+' cover.':
        'No younger '+p.position+' is available. Add that position to your recruitment brief.'),p,...(cover?[cover]:[]));
    }
    default:check(false);
  }
}

export function bookSpecialist(t,desk,params,owner,epoch,now,players,history,proof){
  const offer=desk?.offers.find(o=>o.id===params.specialist);
  check(offer?.status==='Available' && ['job','week'].includes(params.term) &&
    ['advise','prepare','delegate'].includes(params.duty) &&
    (params.duty!=='delegate'||offer.id==='patel' && params.player),'Choose a supported duty.');
  const choices={...instructions,term:params.term,duty:params.duty};
  if(offer.packages){
    check(offer.packages.some(x=>x.coverage===params.coverage),'Choose an available scouting package.');
    choices.coverage=params.coverage;
  }
  const keys=offer.id==='diallo'?['position','role','age','budget','trait']:offer.id==='patel'?['minutes','rest']:[];
  for(const key of keys){
    check(filters[key].includes(params[key]));
    choices[key]=params[key];
  }
  if(offer.id==='patel' && params.player){
    const target=desk.targets.find(p=>p.id===params.player);
    check(target?.skills.includes(params.skill),'Choose a current player and eligible training focus.');
    choices.player=params.player;choices.skill=params.skill;
  }
  const expected=quote(offer,choices);
  const maximum=Number(expected.maximum);
  check(maximum<=desk.available && Object.entries(expected).every(([k,v])=>params[k]===v),
    'Staff terms changed or unavailable. Refresh the Staff Room.');
  const report=reportFor(offer.id,players,history,params,t);
  if(params.duty==='prepare')report.draft=prepare(offer.id,report);
  const bundle=params.term==='week';
  const due=now+Math.floor((desk.end-now)/2);
  check(!bundle || due-now>=60000,'Too late for two reports this week.');
  // Delivery and the test debit share the signed office transaction.
  (t.staffOrders??=[]).push({id:offer.id,season:t.recruitment.season,owner,epoch,week:desk.week,
    ...(offer.packages && {scouting:{coverage:expected.coverage,qualification:expected.qualification}}),
    fee:bundle?maximum/2:maximum,maximum,at:now,report,due:bundle?due:null,squadStars:squadImpression(players),
    ref:proof?.order.nonce,choices,duty:params.duty,...(params.duty==='delegate' && {proof})});
}

function prepare(id,report){
  const names=report.players.map(p=>p.name).join(' / ');
  switch(id){
    case 'patel':return 'One focused session · '+names+' · '+report.skill;
    case 'walker':return 'Development review · '+names+' · trial a focused session';
    case 'diallo':return 'Watch list · '+(report.shortlist.map(p=>p.name).join(', ')||'adjust filters');
    case 'bellini':return 'Practice game · 4-4-2 · '+report.text;
    case 'reed':return 'Rotation review · '+names;
    case 'santos':return 'Succession review · '+names;
    case 'silva':return 'Starter / reserve · '+names;
  }
}
export function changeStaff(t,desk,p,owner,epoch,now,players,history){
  check(desk && String(desk.week)===p.week,'Refresh your weekly staff statement.');
  if(p.cap!==undefined){
    check(/^(0|[1-9][0-9]{0,3})$/.test(p.cap) && Number(p.cap)<=allowance &&
      Number(p.cap)>=desk.spent+desk.reserved,'Cover delivered work and reservations before lowering the cap.');
    t.staffCap=Number(p.cap);return;
  }
  const o=t.staffOrders?.find(o=>o.week===desk.week && o.season===t.recruitment.season &&
    o.ref===p.ref && mine(o,owner,epoch));
  check(o && !o.cancelled,'This contract is no longer active.');
  if(p.operation==='cancel'){o.cancelled=now;delete o.proof;return;}
  check(p.operation==='collect' && held(o)>0 && now>=o.due && desk.spent+desk.reserved<=desk.allowance,
    'Follow-up not due or spending paused.');
  o.followup=reportFor(o.id,players,history,o.choices,t);
  if(o.duty==='prepare')o.followup.draft=prepare(o.id,o.followup);
  o.updated=now;
}
