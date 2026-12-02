import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewPromise} from '../public/promise-review.js';
import {clubs,defaultPlan,simulate} from '../src/football.js';

const played=(minutes,score)=>({kind:'played',minutes,score});
const repeat=(count,event)=>Array.from({length:count},()=>event);

test('rotation measures opportunity through six eligible fixtures, independent of wins or losses',()=>{
  const records=[{kind:'injury'},{kind:'opponent'},{kind:'service'},...repeat(5,played(36)),{kind:'own-forfeit'}];
  assert.deepEqual(reviewPromise('rotation',records.slice(0,-1)),{
    windows:[],eligible:5,credit:180,target:180,misses:0
  });
  assert.deepEqual(reviewPromise('rotation',records).windows,[{met:true,credit:180}]);
  for (const score of [[0,2],[2,0]]) {
    assert.equal(reviewPromise('regular',repeat(6,played(60,score))).misses,0);
    assert.equal(reviewPromise('regular',repeat(6,played(0,score))).misses,1);
  }
});

test('a missed promise gets a full remedy window and a later met window clears consecutive misses',()=>{
  const missed=[...repeat(5,played(35)),played(4)];
  const first=reviewPromise('rotation',missed);
  assert.deepEqual(first.windows,[{credit:179,met:false}]);
  const remedy=[...missed,...missed,{kind:'injury'}];
  assert.equal(reviewPromise('rotation',remedy.slice(0,11)).misses,1);
  assert.equal(reviewPromise('rotation',remedy).misses,2);
  assert.equal(reviewPromise('rotation',[...remedy,...repeat(6,played(30))]).misses,0);
  assert.equal(reviewPromise('rotation',[...missed.slice(0,-1),played(5)]).misses,0);
});

test('development credits distinct weeks of relevant work, with whole-week injury exclusions',()=>{
  const events=[{kind:'injury'},...repeat(4,{kind:'trained'}),...repeat(2,{kind:'untrained'})];
  assert.deepEqual(reviewPromise('development',events),{
    windows:[{credit:4,met:true}],eligible:0,credit:0,target:4,misses:0
  });
  assert.equal(reviewPromise('development',[...events.slice(0,4),...repeat(3,{kind:'untrained'})]).misses,1);
  assert.throws(()=>reviewPromise('development',[played(90)]),/outcome/);
  for (const minutes of [-1,91,NaN,1.5,'90']) assert.throws(()=>reviewPromise('regular',[played(minutes)]),/minutes/);
  assert.throws(()=>reviewPromise('rotation',[{kind:'trained'}]),/outcome/);
});

test('six seeded matches honour a losing regular and open a concern for a winning unused reserve',()=>{
  const starts=[],bench=[];
  const [home,away]=clubs.map(club=>defaultPlan(club));
  for (const seed of [1,2,3,9,10,16]) {
    let state=seed*7919;
    const result=simulate(home,away,()=>{
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      return state/4294967296;
    });
    assert.ok(result.score[0]<result.score[1]);
    const midfielder=result.performances[0].find(p=>p.playerId==='northbank-8');
    starts.push(played(midfielder.minutes,result.score));
    assert.ok(!result.performances[1].some(p=>p.playerId==='eastport-12'));
    bench.push(played(0,result.score));
  }
  assert.deepEqual(reviewPromise('regular',starts).windows,[{met:true,credit:378}]);
  assert.deepEqual(reviewPromise('rotation',bench).windows,[{met:false,credit:0}]);
});
