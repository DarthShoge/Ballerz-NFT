import {clubs,defaultPlan,matchTeams} from '../src/football.js';
import {advanceMatch,matchResult,startMatch} from '../src/match-engine.js';
import {abandonment,dismissPlayer,injurePlayer,replaceUnavailablePlayers} from '../src/match-rules.js';
import {allowance} from '../src/squad-cover.js';
import {clubStock} from '../src/starter-stock.js';
import {leagueAppearanceSides} from '../src/appearance-rewards.js';
import {fixtures,rewards} from '../src/league.js';

export const plans=clubs.map(c=>defaultPlan(c));

// Resolve the whole stoppage before checking seven. Seed 2 produces two real
// home goals before the stoppage, neither of which is an administrative goal.
export function stopped(causes){
  const teams=matchTeams(plans);
  for(const team of teams)team.bench=[];
  let seed=2;
  const game=startMatch(teams,()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296));
  advanceMatch(game,3450);
  const removed=[];
  for(const [side,cause] of causes.entries()){
    if(!cause)continue;
    const team=game.teams[side];
    for(const [i,p] of team.players.slice(1,6).entries()){
      const card=cause==='discipline' && i===0;
      (card?dismissPlayer:injurePlayer)(p,game.second);
      if(card)game.stats.redCards[side]++;
      game.incident(side,card?'red-card':'injury',p,card?'Sent off':'Injured');
      removed.push({team,player:p});
    }
  }
  replaceUnavailablePlayers(game,removed);
  game.abandoned=abandonment(game.teams,game.score);
  return matchResult(game);
}

export function cases(){
  const registered=clubStock('cover');
  const cover=(n,normal,injury,reason='injury')=>{
    const absent=registered.filter(p=>p.position==='DF').slice(0,n+2);
    const absence=Object.fromEntries(absent.map(p=>[p.id,reason]));
    return allowance(registered,absence,{normal,injury});
  };
  const full=()=>({eligible:true,need:0,charge:null});
  const both=[0,1],home=[0],away=[1];
  const win={engineVersion:14,score:[2,0]};
  const row=(label,result,entered,points,eligible,bb,patch={})=>({
    label,points,eligible,bb,
    state:{schedule:{deadlineAt:100,starter:true},plans:plans.map((p,i)=>entered.includes(i)?p:null),
      receivedAt:plans.map((p,i)=>entered.includes(i)?99:null),kickoffCover:[full(),full()],result,...patch}});
  const short=(n,normal,injury,reason)=>({kickoffCover:[cover(n,normal,injury,reason),full()]});
  return [
    row('home win',win,both,[3,0],both,[9000,8000]),
    row('draw',{engineVersion:14,score:[1,1]},both,[1,1],both,[8500,8500]),
    row('home forfeit',{kind:'forfeit',score:[0,3]},away,[0,3],away,[0,8000]),
    row('away forfeit',{kind:'forfeit',score:[3,0]},home,[3,0],home,[8000,0]),
    row('double forfeit',{kind:'double-forfeit',score:null},[],[0,0],[],[0,0]),
    row('injuries',stopped(['injury']),both,[0,3],both,[8000,8000]),
    row('dismissal',stopped([null,'discipline']),both,[3,0],home,[8000,0]),
    row('both below seven',stopped(['discipline','injury']),both,[0,0],away,[0,8000]),
    {...row('verified disruption',{kind:'no-contest',score:null},home,[0,0],home,[8000,0]),incident:'last-reserve'},
    row('last regular cover',win,both,[3,0],both,[9000,8000],short(2,3,0)),
    row('last injury cover',win,both,[3,0],both,[9000,8000],short(2,4,1)),
    row('injury allowance exhausted',win,both,[3,0],away,[0,8000],short(2,4,2)),
    row('unverified absences',win,both,[3,0],away,[0,8000],short(2,4,0,'suspension')),
    row('three stand-ins',win,both,[3,0],away,[0,8000],short(3,0,0)),
  ];
}

// Play just the first scheduled match in a fresh ten-club division.
export function assess({label,state,incident},fields){
  const games=fixtures(label,0,fields,false).slice(0,90);
  const {kind,score}=state.result;
  games[0].final={kind,score,eligible:leagueAppearanceSides(state,incident)};
  const {rows,items}=rewards(label,0,fields[0],games,[],false);
  const {sides}=games[0];
  return {sides,items,rows:sides.map(id=>rows.find(r=>r.club===id)),final:games[0].final};
}
