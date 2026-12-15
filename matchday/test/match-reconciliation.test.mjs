import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {clubs,defaultPlan,matchTeams} from '../src/football.js';
import {startMatch,advanceMatch,matchResult,simulateMatch} from '../src/match-engine.js';
import {advanceLiveFixture,startLiveFixture} from '../src/live-fixture.js';
import {abandonment,dismissPlayer,injurePlayer,replaceUnavailablePlayers} from '../src/match-rules.js';
import {isActive} from '../src/match-decisions.js';
import {matchPlayer} from '../src/squad-cover.js';
import {clubStock} from '../src/starter-stock.js';
import {playingRosters,rateSquad} from '../src/friendly-ratings.js';
import {reconcile} from '../test-support/match-reconciliation.mjs';

const plans=clubs.map(c=>defaultPlan(c));
const random=seed=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const sum=(rows,key)=>rows.reduce((total,p)=>total+p[key],0);
const saved=value=>JSON.parse(JSON.stringify(value));

test('seed 6 reconciles every shot, card, change and minute through fast-forward and restart',()=>{
  const full=saved(simulateMatch(matchTeams(plans),random(6)));
  const sequence=full.actions.map(a=>[a.second,a.type,a.outcome,a.playerId,a.targetId,a.defenderId]);
  assert.equal(createHash('sha256').update(JSON.stringify(sequence)).digest('hex'),
    '688e6b95562dc79c71a6fedefcf6c3ca7307bea9861111e657f3e68ec5cd0fec');
  assert.deepEqual(full.score,[1,1]);
  assert.deepEqual(full.stats.shots,[11,9]);
  assert.deepEqual(full.stats.xg,[1.117,1.019]);
  assert.deepEqual(['injury','yellow-card','red-card','substitution'].map(k=>full.timeline.filter(e=>e.type===k).length),[2,1,1,6]);
  reconcile(full);
  let state={plans,matchSeed:6};
  startLiveFixture(state,0);
  for(let step=1;state.live && step<=40;step++){
    advanceLiveFixture(state,step*5500,{fastForward:step%2===0});
    state=saved(state);
  }
  assert.deepEqual(state.result,full);
});

test('an emergency keeper keeps eleven, seven can play, and dropping below seven changes only the official result',()=>{
  const teams=matchTeams(plans);
  teams[0].bench=[];
  const game=startMatch(teams,random(6)),team=game.teams[0];
  advanceMatch(game,90);
  const keeper=team.players[0];
  injurePlayer(keeper,game.second);
  game.incident(0,'injury',keeper,'Keeper injured');
  replaceUnavailablePlayers(game,[{team,player:keeper}]);
  assert.equal(team.players.filter(isActive).length,11);
  assert.equal(team.players.at(-1).position,'GK');
  for(const t of game.teams)for(const player of t.players.slice(1,5))dismissPlayer(player,game.second);
  assert.deepEqual(game.teams.map(t=>t.players.filter(isActive).length),[7,7]);
  assert.equal(abandonment(game.teams,game.score),null);
  dismissPlayer(team.players[5],game.second);
  game.abandoned=abandonment(game.teams,game.score);
  const result=matchResult(game);
  assert.equal(result.kind,'abandoned');
  assert.deepEqual(result.playedScore,game.score);
  assert.deepEqual(result.score,[0,3]);
  assert.equal(sum(result.performances[1],'goals'),game.score[1]);
  dismissPlayer(game.teams[1].players[5],game.second);
  assert.equal(abandonment(game.teams,game.score).kind,'double-abandonment');
});

test('the substitution at 79:30 in seed 49366170 reconciles the event, role ledger and appearance',()=>{
  const rosters=['replay-a','replay-b'].map(id=>clubStock(id));
  const [officeHome,officeAway]=rosters.map((r,i)=>({id:'team-'+i,active:true,squad:r.map(matchPlayer)}));
  const teams=playingRosters({officeHome,officeAway,officeClub:officeHome.id,awayClub:officeAway.id,
    friendlyRatings:{version:1,sides:rosters.map(rateSquad)}});
  const sheets=teams.map(team=>defaultPlan(team,'4-1-4-1','press'));
  const game=startMatch(matchTeams(sheets,teams),random(49366170),{recordLeagueRoles:true});
  advanceMatch(game,Infinity);
  const result=matchResult(game);
  const p=result.performances[0].find(p=>p.playerId==='bound-replay-a-s7');
  assert.equal(result.timeline.find(e=>e.outgoingId===p.playerId).second,4770);
  assert.equal(Object.values(p.roleTimeMs).reduce((a,b)=>a+b,0),4770000);
  assert.equal(p.minutes,80);
  reconcile(result);
});
