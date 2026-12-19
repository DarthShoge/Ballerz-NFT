import assert from 'node:assert/strict';
import test from 'node:test';
import {addResult,playTrial,study,summarize} from '../scripts/coast-study.mjs';
import {recruitedOpponent} from '../src/recruitment-pool.js';
import {friendlyPlan,friendlySetup} from '../src/friendly-ratings.js';
import {startLiveFixture,advanceLiveFixture} from '../src/live-fixture.js';

test('Coast study reproduces a live game with the same coach, substitutions, roles and kickoff seed',()=>{
  const sides=['south','west'].map((id,i)=>({id,name:id,squad:recruitedOpponent(id,i),friendlyMovement:2}));
  const plans=sides.map((team,i)=>({...friendlyPlan(team),tactic:i?'wing':'balanced'}));
  const ratings=sides.map(team=>Object.fromEntries(team.squad.map(p=>[p.id,p.attributes])));
  const matchSeed=912345;
  const study=playTrial(sides,plans,matchSeed);
  const state={officeClub:sides[0].id,officeHome:{...sides[0],active:true},computerRoster:sides[1],
    computerAway:true,plans,matchSeed,friendlyRatings:friendlySetup(...ratings)};
  startLiveFixture(state,1);
  for(let i=0;i<30 && state.live;i++)advanceLiveFixture(state,1+i*60000,{fastForward:true});
  assert.deepEqual(study.stats,state.result.stats);
  assert.deepEqual(study.score,state.result.score);
  assert.deepEqual(study.timeline,state.result.timeline);
  assert.ok(study.timeline.some(e=>e.type==='substitution'));
});
test('the matched control uses the same opening style and an equal number of matches per preset',()=>{
  assert.throws(()=>study({runs:0}));
  assert.throws(()=>study({rotate:true,peers:true}));
  const sample=study({peers:true});
  const all=sample.groups.all;
  assert.equal(all.games+all.abandoned,108);
  assert.deepEqual(sample.groups['opponent/balanced'],all);
  for(const type of ['free','spread','finish','back']){
    const group=sample.groups['template/'+type];
    assert.equal(group.games+group.abandoned,27);
  }
});
test('rotating opponents cover all nine shape pairs with no manager changes when disabled',()=>{
  const s=study({rotate:true,noCoach:true});
  const rows=Object.entries(s.groups).filter(([name])=>name.startsWith('shapes/'));
  assert.equal(rows.length,9);
  for(const [,r] of rows)assert.equal(r.games+r.abandoned,12);
  assert.equal(s.noCoach,true);
  assert.equal(s.rotate,true);
  assert.equal(s.peers,false);
});
test('paired summaries preserve manager perspective and exclude abandoned matches from scoreless draws',()=>{
  const total={games:0,abandoned:0,blank:0,points:0,ballInPlaySeconds:0,score:[0,0],shots:[0,0],
    onTarget:[0,0],xg:[0,0],saves:[0,0],possession:[0,0],subs:[0,0]};
  addResult(total,{score:null});
  addResult(total,{score:[1,2],stats:{shots:[11,9],onTarget:[3,5],xg:[1,2],saves:[3,2],possession:[50,50]},
    ballInPlaySeconds:3600,timeline:[{type:'substitution',side:'away'}]},1);
  const r=summarize(total);
  assert.equal(r.nilPercent,0);
  assert.equal(r.games,1);assert.equal(r.abandoned,1);
  assert.deepEqual(r.subs,[1,0]);
  assert.deepEqual(r.score,[2,1]);assert.equal(r.pointsPerGame,3);
  assert.equal(r.withinTarget,true);
});
