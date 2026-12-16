import {isDeepStrictEqual} from 'node:util';
import {hasStoppage,scorePair,validStoppage} from './match-ruling.js';
import {ENGINE_VERSION,EVENT_VERSION,playerOfTheMatch} from './match-awards.js';
import {requireClub as check} from './club-names.js';

// Manager-facing history only. No link to wage, development, contractual
// evidence or payment tables. Keep the kickoff names and the actual minutes,
// including added time. Do not infer appearances from a submitted XI.
const counters=['minutes','goals','assists','saves','shots','chancesCreated','completedPasses','passes','regains'];
const stats=['possession','shots','onTarget','xg','completedPasses','saves','corners','fouls'];
const count=n=>Number.isSafeInteger(n) && n>=0;
const kinds=['friendly','cup','league','division'];

// Versioned incident and shot sequences share one fixture-local numbering.
// Delivery to the two clubs cannot allocate a second award.
function officialReport(result,side,players){
  check(Number.isSafeInteger(result.engineVersion) && result.engineVersion>0);
  if(result.engineVersion<ENGINE_VERSION){
    check(result.eventVersion===undefined && result.playerOfTheMatch===undefined);
    return {};
  }
  check(result.engineVersion===ENGINE_VERSION && result.eventVersion===EVENT_VERSION);
  const entries=[...result.timeline,...result.events].sort((a,b)=>a.sequence-b.sequence);
  check(entries.length===result.eventCount && entries.every((e,i)=>e.sequence===i+1 && ['home','away'].includes(e.side) &&
    Number.isFinite(e.second) && e.second>=0 && e.second<=result.durationSeconds &&
    (!i || e.second>=entries[i-1].second)));
  for(const stream of [result.timeline,result.events])
    check(stream.every((e,i)=>!i || e.sequence>stream[i-1].sequence));
  if(result.kind)return {eventVersion:EVENT_VERSION};
  const award=playerOfTheMatch(result.performances,result.events);
  check(isDeepStrictEqual(award,result.playerOfTheMatch));
  const official={eventVersion:EVENT_VERSION};
  if(!award)return official;
  const ours=award.side===side;
  // Retain the same privacy boundary as opposition goal scorers.
  const winner={version:award.version,ours};
  if(ours){
    const player=players.find(p=>p.id===award.playerId);
    check(player && !player.cover);
    Object.assign(winner,{id:player.id,name:player.name,rating:player.rating,minutes:player.minutes});
  }
  return {...official,playerOfTheMatch:winner};
}

// A goalkeeper created during play is absent from the roster at kickoff.
// Accept only the engine's numbered replacement linked to the keeper loss.
function includeEmergencyKeepers(roster,result,side){
  const incidents=result.timeline.filter(e=>e.side===(side?'away':'home'));
  let number=0;
  for(const line of result.performances[side]){
    if(line.cover!=='emergency')continue;
    number++;
    const id='stand-in-'+side+'-'+number;
    check(number<=5 && line.position==='GK' && line.playerId===id &&
      !roster.has(id) && line.name==='AI goalkeeper '+number);
    const entry=incidents.find(e=>e.type==='substitution' && e.playerId===id && e.position==='GK');
    check(entry && roster.has(entry.outgoingId) && incidents.some(e=>e.second===entry.second &&
      e.sequence<entry.sequence && roster.get(e.playerId)?.position==='GK' &&
      ((e.type==='injury' && e.playerId===entry.outgoingId) || e.type==='red-card')));
    roster.set(id,{id,name:line.name,position:'GK',cover:'emergency'});
  }
}

export function matchReport(fixture,kind,at,teams,plans,result,side){
  check(kinds.includes(kind) && count(at) && (side===0 || side===1));
  const us=teams[side],them=teams[1-side],plan=plans[side];
  check(us.id!==them.id && (result.kind?validStoppage(result):!hasStoppage(result) && scorePair(result.score)));
  const played=result.kind?result.playedScore:result.score;
  const pair=values=>[values[side],values[1-side]];
  const selected=new Set(plan.xi);
  const roster=new Map(us.squad.map(p=>[p.id,p]));
  check(plan.xi.length===11 && selected.size===11 && roster.size===us.squad.length);
  if(result.eventVersion===EVENT_VERSION)includeEmergencyKeepers(roster,result,side);
  const seen=new Set();
  const players=result.performances[side].map(line=>{
    const id=line.playerId,player=roster.get(id);
    check(player && line.cover===player.cover && !seen.has(id) && line.name===player.name && counters.every(k=>count(line[k])) &&
      Number.isFinite(line.rating) && line.rating>=0 && line.rating<=10);
    seen.add(id);
    return {id,name:player.name,position:player.position,...(player.cover && {cover:player.cover}),started:selected.has(id),rating:line.rating,
      ...Object.fromEntries(counters.map(k=>[k,line[k]]))};
  });
  check(plan.xi.every(id=>seen.has(id)));
  const goals=result.events.filter(e=>e.type==='goal').map(e=>{
    check(count(e.minute) && count(e.addedMinute??0) && ['home','away'].includes(e.side));
    const goal={...(result.eventVersion && {sequence:e.sequence}),minute:e.minute,added:e.addedMinute??0,ours:e.side===(side?'away':'home')};
    if(goal.ours){
      check(seen.has(e.playerId) && (!e.assistId || seen.has(e.assistId)));
      goal.scorer=roster.get(e.playerId).name;
      if(e.assistId)goal.assist=roster.get(e.assistId).name;
    }
    return goal;
  });
  check(goals.filter(g=>g.ours).length===played[side] &&
    goals.filter(g=>!g.ours).length===played[1-side] &&
    stats.every(key=>result.stats[key]?.length===2 && result.stats[key].every(n=>Number.isFinite(n) && n>=0)));
  const changes=[];
  for(const e of result.timeline??[]){
    if(e.side!==(side?'away':'home') ||
       !['substitution','yellow-card','red-card','injury'].includes(e.type))continue;
    check(count(e.minute) && count(e.addedMinute??0) && seen.has(e.playerId));
    const item={...(result.eventVersion && {sequence:e.sequence}),minute:e.minute,added:e.addedMinute??0,type:e.type,player:roster.get(e.playerId).name};
    if(e.type==='substitution'){
      check(seen.has(e.outgoingId) && e.outgoingId!==e.playerId);
      item.off=roster.get(e.outgoingId).name;
    }
    changes.push(item);
  }
  return {fixture,kind,at,club:us.id,name:us.name,opponent:them.name,away:side===1,
    formation:plan.formation,tactic:plan.tactic,xi:[...plan.xi],engine:result.engineVersion,
    ...(result.kind && {ruling:result.kind,playedScore:pair(played)}),
    score:result.score && pair(result.score),stats:Object.fromEntries(stats.map(k=>[k,pair(result.stats[k])])),
    goals,changes,players,...officialReport(result,side,players)};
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
  function record(fixture,kind,at,teams,plans,result,clubs,visitor=false){
    if(!result?.engineVersion || (result.kind && !['abandoned','double-abandonment'].includes(result.kind)))return false;
    if(result.kind)check(validStoppage(result));
    for(const [side,id] of clubs.entries()){
      if(!id)continue;
      check(teams[side].id===id);
      const report=matchReport(fixture,kind,at,teams,plans,result,side);
      if(kind==='division')report.away=visitor;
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
        ...(r.ruling && {ruling:r.ruling,playedScore:r.playedScore}),
        players:r.players.filter(p=>!p.cover).map(({id,started,minutes,goals,assists,rating})=>({
          id,started,minutes,goals,assists,rating,
          ...(r.playerOfTheMatch?.ours && r.playerOfTheMatch.id===id && {playerOfTheMatch:true})}))};
    })).sort((a,b)=>b.at-a.at);
  }
  const exists=db.prepare('SELECT 1 FROM office_reports WHERE club=? AND kind=? AND fixture=?');
  return {record,get,form,has:(club,kind,fixture)=>!!exists.get(club,kind,fixture)};
}
