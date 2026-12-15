import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {clubs,defaultPlan,matchTeams} from '../src/football.js';
import {playerOfTheMatch} from '../src/match-awards.js';
import {startMatch,advanceMatch,checkpointMatch,restoreMatch,matchResult,liveMatchReport} from '../src/match-engine.js';
import {dismissPlayer,injurePlayer,replaceUnavailablePlayers} from '../src/match-rules.js';
import {clubReports,matchReport} from '../src/club-reports.js';

const plans=clubs.map(c=>defaultPlan(c));
const random=seed=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const read=(result,side=0)=>matchReport('final','league',22,clubs,plans,result,side);
const restore=v=>JSON.parse(JSON.stringify(v));

test('award v1 uses the rating, then minutes, then a deterministic draw independent of lineup order',()=>{
  const line=(playerId,rating=8,minutes=90)=>({playerId,rating,minutes});
  const a=line('a'),b=line('b'),c=line('c');
  const excluded=[{...line('reserve',10),cover:'kickoff'},{...line('keeper',10),cover:'emergency'},line('unused',10,0)];
  const shots=[{second:10,playerId:'a',type:'save'}];
  const first=playerOfTheMatch([[a,b],[c]],shots);
  assert.ok(['a','b','c'].includes(first.playerId));
  assert.deepEqual(first,playerOfTheMatch([[b,...excluded,a],[c]],shots));
  assert.equal(first.playerId,playerOfTheMatch([[c],[a,b]],shots).playerId);
  assert.deepEqual(playerOfTheMatch([[a],[line('d',8.1,2)]],shots),{version:1,side:1,...line('d',8.1,2)});
  assert.deepEqual(playerOfTheMatch([[a],[line('d',8,91)]],shots),{version:1,side:1,...line('d',8,91)});
  assert.equal(playerOfTheMatch([excluded,[]],[]),null);
});

test('numbered events survive a checkpoint, and club views reject missing, repeated and incorrect evidence',()=>{
  const rng=random(6),game=startMatch(matchTeams(plans),rng);
  advanceMatch(game,2400);
  const live=liveMatchReport(game);
  assert.equal(live.eventVersion,1);
  assert.equal(live.eventCount,game.timeline.length+game.events.length);
  assert.ok(!live.playerOfTheMatch && !matchResult(game).playerOfTheMatch);
  const resumed=restoreMatch(restore(checkpointMatch(game)),rng);
  advanceMatch(resumed,Infinity);
  const result=restore(matchResult(resumed));
  assert.equal(result.engineVersion,14);
  assert.equal(result.eventVersion,1);
  const entries=[...result.events,...result.timeline].sort((a,b)=>a.sequence-b.sequence);
  assert.deepEqual(entries.map(e=>e.sequence),Array.from({length:entries.length},(_,i)=>i+1));
  for(const entry of [...live.shots,...live.incidents])assert.deepEqual(entries[entry.sequence-1],restore(entry));
  const award=result.playerOfTheMatch;
  const winning=read(result,award.side),other=read(result,1-award.side);
  assert.equal(winning.playerOfTheMatch.id,award.playerId);
  assert.equal(winning.playerOfTheMatch.rating,Math.max(...result.performances.flat().map(p=>p.rating)));
  assert.deepEqual(other.playerOfTheMatch,{version:1,ours:false});
  assert.ok(!JSON.stringify(other).includes(award.playerId));
  assert.deepEqual(winning.goals.map(g=>g.sequence),other.goals.map(g=>g.sequence));
  for(const change of winning.changes)assert.equal(entries[change.sequence-1].type,change.type);
  for(const corrupt of [
    r=>r.playerOfTheMatch.side=1-award.side,r=>r.playerOfTheMatch.rating=0,r=>delete r.playerOfTheMatch,
    r=>r.engineVersion=13,r=>r.eventVersion=2,r=>r.timeline[0].sequence=0,
    r=>r.events[0].sequence=r.timeline[0].sequence,r=>r.timeline.reverse(),
    r=>r.timeline.pop(),r=>r.events[0].second=1e9,r=>r.events.push({...r.events[0]})]){
    const copy=structuredClone(result);
    corrupt(copy);
    assert.throws(()=>read(copy));
  }
});

test('legacy checkpoints retain their original report without retroactive events or winners',()=>{
  const rng=random(3),game=startMatch(matchTeams(plans),rng);
  delete game.eventVersion;
  advanceMatch(game,60);
  const original=restoreMatch(restore(checkpointMatch(game)),rng);
  advanceMatch(original,Infinity);
  const result=matchResult(original);
  assert.equal(result.engineVersion,13);
  assert.ok(!('playerOfTheMatch' in result));
  assert.ok(!('eventVersion' in read(result)));
  assert.ok([...result.events,...result.timeline].every(e=>!('sequence' in e)));
});

for(const red of [false,true])test('the emergency keeper appears in the report only after an actual keeper loss · dismissal '+red,t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const reports=clubReports(db),teams=matchTeams(plans);
  teams[0].bench=[];
  const game=startMatch(teams,random(2)),team=game.teams[0];
  const keeper=team.players[0];
  (red?dismissPlayer:injurePlayer)(keeper,game.second);
  game.incident(0,red?'red-card':'injury',keeper,'Keeper off');
  replaceUnavailablePlayers(game,[{team,player:keeper}]);
  advanceMatch(game,Infinity);
  const result=restore(matchResult(game));
  const cover=result.performances[0].find(p=>p.cover==='emergency');
  assert.ok(cover.minutes>0);
  assert.notEqual(result.playerOfTheMatch.playerId,cover.playerId);
  const fake=structuredClone(result);
  fake.timeline[0].type='foul';
  assert.throws(()=>read(fake));
  const record=()=>reports.record('cup-one','cup',50,clubs,plans,result,[clubs[0].id,clubs[1].id]);
  assert.equal(record(),true);
  assert.throws(record);
  const report=reports.get(clubs[0].id,'cup','cup-one');
  assert.equal(report.players.find(p=>p.id===cover.playerId).cover,'emergency');
  assert.equal(reports.form(clubs[0].id).length,1);
  assert.ok(!reports.form(clubs[0].id)[0].players.some(p=>p.id===cover.playerId));
});
