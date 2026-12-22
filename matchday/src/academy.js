import {requireClub as check} from './club-names.js';
import {formations} from './match-formations.js';
import {tactics} from './match-tactics.js';
import {scoutCapacity,scoutHours,reviewHours,skillFor} from '../public/development-rules.js';

const hour=3600000;
function focus(position,style){
  if(position==='GK')return style.distribution==='short'?'Passing':style.defensiveLine==='high'?'Reflexes':'Handling';
  if(position==='FW')return style.buildUp==='direct'?'First touch':'Finishing';
  if(style.attackingFocus==='flanks')return 'Crossing';
  if(style.buildUp==='short')return 'Passing';
  if(position==='DF' || style.pressing==='high')return 'Tackling';
  return style.transition==='counter'?'Dribbling':'First touch';
}

// Reports are tactical suggestions for existing players, never a new potential roll.
function report(p,squad){
  const seniors=squad.players.filter(x=>x.position===p.position && !x.unavailable);
  const plan=squad.planStale?null:squad.rolePlan;
  const formation=plan?.formation??'4-4-2',style=tactics[plan?.tactic??'balanced'];
  const depth=seniors.length,required=formations[formation][p.position];
  const mentor=seniors.find(x=>plan?.xi.includes(x.id))??seniors.find(x=>x.trainingId)??seniors[0]??
    squad.players.find(x=>!x.unavailable);
  return {goal:focus(p.position,style),mentor:mentor?.id,depth,required,formation,style:style.label};
}

export function academyDesk(db){
  db.exec(`CREATE TABLE IF NOT EXISTS academy_observations(
    club TEXT NOT NULL,player TEXT NOT NULL,opens INTEGER NOT NULL,
    PRIMARY KEY(club,player)) STRICT;
    CREATE TABLE IF NOT EXISTS academy_assignments(
    club TEXT NOT NULL,player TEXT NOT NULL,contract TEXT NOT NULL,scout TEXT NOT NULL,
    PRIMARY KEY(club,player)) STRICT;
    CREATE TABLE IF NOT EXISTS academy_graduates(
    club TEXT NOT NULL,player TEXT NOT NULL,goal TEXT NOT NULL,promoted INTEGER NOT NULL,
    reviewed INTEGER NOT NULL, PRIMARY KEY(club,player)) STRICT;`);
  const rows=db.prepare(`SELECT player,opens,contract,scout FROM academy_observations
    LEFT JOIN academy_assignments USING(club,player) WHERE club=? ORDER BY opens,player`);
  const assign=db.prepare('INSERT INTO academy_assignments VALUES(?,?,?,?)');
  const graduates=db.prepare('SELECT player,goal,promoted,reviewed FROM academy_graduates WHERE club=? ORDER BY promoted DESC');
  const observe=db.prepare('INSERT INTO academy_observations VALUES(?,?,?)');
  const record=db.prepare('INSERT OR REPLACE INTO academy_graduates VALUES(?,?,?,?,?)');

  function view(id,now,squad,youth){
    youth.observations=[];
    for(const row of rows.all(id)){
      const player=squad.academy.find(x=>x.id===row.player);
      if(!player)continue;
      if(now>=row.opens)row.report=report(player,squad);
      youth.observations.push(row);
    }
    youth.graduates=graduates.all(id).filter(row=>squad.players.some(p=>p.id===row.player));
    if(youth.graduates.length){
      // Academy graduates are club-bound. Their immutable player ID is also the training mint.
      const done=db.prepare(`SELECT 1 FROM focused_sessions WHERE mint=? AND player=? AND skill=?
        AND status='completed' AND createdAt>=? LIMIT 1`);
      for(const g of youth.graduates)g.trained=!!done.get(g.player,g.player,skillFor(g.goal),g.promoted);
    }
  }
  function scout(id,p,now,squad,youth,hire){
    const hours=hire?.hours??scoutHours;
    const player=squad.academy.find(x=>x.id===p.player);
    check(p.hours===String(hours) && player && (!hire || hire.positions.includes(player.position)));
    check(!youth.observations.some(x=>x.player===p.player),'Already scouted or under observation.');
    check(youth.observations.filter(x=>!x.report).length<scoutCapacity[youth.level],'Scouting team fully booked.');
    if(hire){
      check(!rows.all(id).some(x=>x.contract===hire.contract && now<x.opens),'Scout already assigned.');
      assign.run(id,p.player,hire.contract,hire.name);
    }
    observe.run(id,p.player,now+hours*hour);
  }
  function promote(id,player,now,youth){
    const plan=youth.plans?.find(x=>x.player===player);
    if(plan){
      record.run(id,player,plan.goal,now,Number(now>=plan.reviewAt));
      const source=youth.observations.find(x=>x.player===player && x.contract && x.report?.goal===plan.goal);
      if(source)db.prepare('INSERT OR IGNORE INTO staff_graduates VALUES(?,?,?,?)')
        .run(id,player,source.contract,skillFor(plan.goal));
    }
  }
  return {view,scout,promote};
}
export const reviewDeadline=now=>now+reviewHours*hour;
