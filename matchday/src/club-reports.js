import {requireClub as check} from './club-names.js';

// Manager-facing history only. No link to wage, development, contractual
// evidence or payment tables. Keep the kickoff names and the actual minutes,
// including added time. Do not infer appearances from a submitted XI.
const counters=['minutes','goals','assists','saves','shots','chancesCreated','completedPasses','passes','regains'];
const stats=['possession','shots','onTarget','xg','completedPasses','saves','corners','fouls'];
const count=n=>Number.isSafeInteger(n) && n>=0;
const kinds=['friendly','cup','league'];

export function matchReport(fixture,kind,at,teams,plans,result,side){
  check(kinds.includes(kind) && count(at) && (side===0 || side===1));
  const us=teams[side],them=teams[1-side],plan=plans[side];
  check(us.id!==them.id && result.engineVersion && !result.kind && result.score.length===2 && result.score.every(count));
  const pair=values=>[values[side],values[1-side]];
  const selected=new Set(plan.xi);
  const roster=new Map(us.squad.map(p=>[p.id,p]));
  check(plan.xi.length===11 && selected.size===11 && roster.size===us.squad.length);
  const seen=new Set();
  const players=result.performances[side].map(line=>{
    const id=line.playerId,player=roster.get(id);
    check(player && !seen.has(id) && line.name===player.name && counters.every(k=>count(line[k])) &&
      Number.isFinite(line.rating) && line.rating>=0 && line.rating<=10);
    seen.add(id);
    return {id,name:player.name,position:player.position,started:selected.has(id),rating:line.rating,
      ...Object.fromEntries(counters.map(k=>[k,line[k]]))};
  });
  check(plan.xi.every(id=>seen.has(id)));
  const goals=result.events.filter(e=>e.type==='goal').map(e=>{
    check(count(e.minute) && count(e.addedMinute??0) && ['home','away'].includes(e.side));
    const goal={minute:e.minute,added:e.addedMinute??0,ours:e.side===(side?'away':'home')};
    if(goal.ours){
      check(seen.has(e.playerId) && (!e.assistId || seen.has(e.assistId)));
      goal.scorer=roster.get(e.playerId).name;
      if(e.assistId)goal.assist=roster.get(e.assistId).name;
    }
    return goal;
  });
  check(goals.filter(g=>g.ours).length===result.score[side] &&
    goals.filter(g=>!g.ours).length===result.score[1-side] &&
    stats.every(key=>result.stats[key]?.length===2 && result.stats[key].every(n=>Number.isFinite(n) && n>=0)));
  const changes=[];
  for(const e of result.timeline??[]){
    if(e.side!==(side?'away':'home') ||
       !['substitution','yellow-card','red-card','injury'].includes(e.type))continue;
    check(count(e.minute) && count(e.addedMinute??0) && seen.has(e.playerId));
    const item={minute:e.minute,added:e.addedMinute??0,type:e.type,player:roster.get(e.playerId).name};
    if(e.type==='substitution'){
      check(seen.has(e.outgoingId) && e.outgoingId!==e.playerId);
      item.off=roster.get(e.outgoingId).name;
    }
    changes.push(item);
  }
  return {fixture,kind,at,club:us.id,name:us.name,opponent:them.name,away:side===1,
    formation:plan.formation,tactic:plan.tactic,xi:[...plan.xi],engine:result.engineVersion,
    score:pair(result.score),stats:Object.fromEntries(stats.map(k=>[k,pair(result.stats[k])])),
    goals,changes,players};
}

export function clubReports(db){
  db.exec(`CREATE TABLE IF NOT EXISTS office_reports(
    club TEXT NOT NULL,fixture TEXT NOT NULL,kind TEXT NOT NULL,at INTEGER NOT NULL,doc TEXT NOT NULL,
    PRIMARY KEY(club,kind,fixture)) STRICT;
    CREATE INDEX IF NOT EXISTS recent_office_reports ON office_reports(club,kind,at DESC);
    CREATE TRIGGER IF NOT EXISTS keep_office_report BEFORE DELETE ON office_reports
      BEGIN SELECT RAISE(ABORT,'immutable match report'); END;
    CREATE TRIGGER IF NOT EXISTS protect_office_report BEFORE UPDATE ON office_reports
      BEGIN SELECT RAISE(ABORT,'immutable match report'); END;`);
  const insert=db.prepare('INSERT INTO office_reports VALUES(?,?,?,?,?)');
  const read=db.prepare('SELECT doc FROM office_reports WHERE club=? AND kind=? AND fixture=?');
  const recent=db.prepare('SELECT doc FROM office_reports WHERE club=? AND kind=? ORDER BY at DESC,rowid DESC LIMIT 5');
  // The caller owns the same immediate transaction as the first final result.
  function record(fixture,kind,at,teams,plans,result,clubs){
    if(!result?.engineVersion || result.kind)return false;
    for(const [side,id] of clubs.entries()){
      if(!id)continue;
      check(teams[side].id===id);
      const report=matchReport(fixture,kind,at,teams,plans,result,side);
      insert.run(id,fixture,kind,at,JSON.stringify(report));
    }
    return true;
  }
  function get(club,kind,fixture){
    check(kinds.includes(kind) && typeof fixture==='string' && /^[a-z0-9-]{1,60}$/.test(fixture));
    const row=read.get(club,kind,fixture);
    check(row);
    const report=JSON.parse(row.doc);
    check(report.club===club && report.kind===kind && report.fixture===fixture);
    return report;
  }
  function form(club){
    return kinds.flatMap(kind=>recent.all(club,kind).map(row=>{
      const r=JSON.parse(row.doc);
      return {kind,at:r.at,fixture:r.fixture,opponent:r.opponent,score:r.score,away:r.away,
        players:r.players.map(({id,started,minutes,goals,assists,rating})=>({id,started,minutes,goals,assists,rating}))};
    })).sort((a,b)=>b.at-a.at);
  }
  const exists=db.prepare('SELECT 1 FROM office_reports WHERE club=? AND kind=? AND fixture=?');
  return {record,get,form,has:(club,kind,fixture)=>!!exists.get(club,kind,fixture)};
}
