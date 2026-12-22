import {GAME_WEEK_MS as week} from './world-clock.js';
import {requireClub as check} from './club-names.js';
import {payrollCap} from '../public/staff-market-rules.js';
import {responseTerms} from '../public/staff-welfare.js';

const clamp=n=>Math.min(100,Math.max(0,n));

// Only an active contract can be amended. Do not consume payroll promised
// to a different hire before this term ends.
function raiseRoom(staff,person){
  const work=[...staff.contracts,...staff.incoming,...staff.bids];
  const times=[staff.now,...work.filter(x=>x.starts>staff.now && x.starts<person.ends).map(x=>x.starts)];
  return Math.min(...times.map(at=>payrollCap-work.filter(x=>x.starts<=at && at<x.ends)
    .reduce((sum,x)=>sum+x.wage,0)));
}

export function staffWelfare(db){
  db.exec(`CREATE TABLE IF NOT EXISTS staff_contacts(
    contract INTEGER NOT NULL REFERENCES staff_contracts(number),event TEXT NOT NULL,
    player TEXT NOT NULL,actor TEXT NOT NULL,at INTEGER NOT NULL,period INTEGER NOT NULL,
    PRIMARY KEY(contract,event,player,period)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS staff_responses(
    contract INTEGER NOT NULL REFERENCES staff_contracts(number),version INTEGER NOT NULL,
    actor TEXT NOT NULL,at INTEGER NOT NULL,choice TEXT NOT NULL,request TEXT NOT NULL,
    oldWage INTEGER NOT NULL,newWage INTEGER NOT NULL,PRIMARY KEY(contract,version)
  ) STRICT;`);
  const contact=db.prepare("INSERT OR IGNORE INTO staff_contacts VALUES(?,'assignment',?,?,?,?)");
  const history=db.prepare(`SELECT h.* FROM staff_contacts h JOIN staff_contracts c ON c.number=h.contract
    WHERE c.club=? AND c.candidate=? AND c.starts>=? ORDER BY h.at`);
  const replies=db.prepare(`SELECT r.* FROM staff_responses r JOIN staff_contracts c ON c.number=r.contract
    WHERE c.club=? AND c.candidate=? AND c.starts>=? ORDER BY r.at,r.version`);
  const leadership=db.prepare("SELECT coalesce(nullif(json_extract(doc,'$.manager'),''),json_extract(doc,'$.owner')) leader FROM office_clubs WHERE id=?");
  const promised=db.prepare(`SELECT 1 FROM staff_bids WHERE source=? AND outcome IS NULL
    UNION ALL SELECT 1 FROM staff_contracts WHERE candidate=? AND starts=? LIMIT 1`);
  const log=db.prepare('INSERT INTO staff_responses VALUES(?,?,?,?,?,?,?,?)');

  function work(person,ids,actor,now){
    for(const id of ids)contact.run(person.contract,id,actor,now,Math.floor((now-person.starts)/week));
  }

  function view(id,staff,squad){
    const {leader}=leadership.get(id);
    const roster=new Map([...squad.players,...squad.academy].map(p=>[p.id,p.name]));
    const now=staff.now,people={};
    for(const p of staff.contracts){
      const since=p.ends-staff.service[p.id]*week;
      const contacts=history.all(id,p.id,since);
      const responses=replies.all(id,p.id,since);
      const current=responses.filter(r=>String(r.contract)===p.contract);
      const last=current.at(-1);
      const meeting=current.findLast(r=>r.choice==='meet');
      const decline=current.findLast(r=>r.choice==='decline');
      const recentMeeting=meeting && now-meeting.at<week;
      const recentDecline=decline && now-decline.at<week;
      const links=new Map();
      let trust=50;
      for(const row of contacts){
        if(row.actor===leader)trust+=5;
        if(!roster.has(row.player))continue;
        const bond=links.get(row.player)??{player:row.player,name:roster.get(row.player),strength:40};
        bond.strength=clamp(bond.strength+(row.event==='gain'?20:10));
        links.set(row.player,bond);
      }
      for(const r of responses)if(r.actor===leader)trust+=r.choice==='decline'?-15:10;
      trust=clamp(trust);
      const idle=Math.floor((now-Math.max(p.starts,contacts.at(-1)?.at??0))/week);
      const value=staff.offers.find(x=>x.id===p.id).wage;
      const underpaid=p.wage<value && (now-p.starts>=week || value>=p.wage+100);
      const overlooked=idle>=2 && !recentMeeting;
      const wantsOut=overlooked || (underpaid && decline && !recentDecline);
      const request=recentDecline?'':wantsOut?'release':underpaid?'raise':'';
      const bondPoints=[...links.values()].reduce((sum,x)=>sum+(x.strength-40)/5,0);
      const mood=clamp(70+Math.round((trust-50)/4)+Math.min(12,bondPoints)-
        Math.min(60,idle*18)-(underpaid?28:0)+(recentMeeting?15:0)-(recentDecline?12:0));
      const happiness=Math.min(mood,wantsOut?35:underpaid?49:100);
      const locked=!!promised.get(p.contract,p.id,p.ends);
      people[p.id]={trust,happiness,links:[...links.values()],idle,request,
        version:current.length,canMeet:!recentMeeting,locked,requestedWage:value,
        canRaise:value-p.wage<=raiseRoom(staff,p),last:last?.choice??'',
        renewal:happiness>=80?4:happiness<40?-2:0,
        reason:recentDecline?'Request declined. We can revisit this next game week.':
          overlooked?'I need regular assignments. I would like to leave.':
          wantsOut?'My pay concern is unresolved. I would like to leave.':
          underpaid?'My pay is below my market rate. Please review my contract.':
          recentMeeting?'Thanks for making time for me.':
          idle?'I would like more responsibility.':'I am happy with my role.'};
    }
    return people;
  }

  function respond(id,p,site,actor,now){
    const member=site.staff.contracts.find(x=>x.contract===p.contract);
    check(member,'This staff member has left.');
    const state=site.people[member.id];
    const terms=responseTerms(member,state,p.choice);
    check(Object.entries(terms).every(([k,v])=>p[k]===v),'Staff circumstances changed. Review again.');
    if(p.choice==='meet')check(state.canMeet && leadership.get(id).leader===actor);
    else{
      check(state.request && (p.choice==='decline' || p.choice===state.request));
      if(p.choice==='raise'){
        check(state.canRaise,'Weekly payroll is already committed.');
        db.prepare("UPDATE staff_contracts SET terms=json_set(terms,'$.wage',?) WHERE number=?")
          .run(state.requestedWage,p.contract);
      }
      if(p.choice==='release'){
        check(!state.locked,'An existing offer or contract prevents early release.');
        db.prepare('UPDATE staff_contracts SET ends=? WHERE number=?').run(now,p.contract);
      }
    }
    log.run(p.contract,state.version+1,actor,now,p.choice,state.request,member.wage,Number(terms.newWage));
  }
  return {work,view,respond};
}
