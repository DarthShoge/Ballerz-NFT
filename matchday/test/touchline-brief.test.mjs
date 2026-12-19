import test from 'node:test';
import assert from 'node:assert/strict';
import {touchlineBrief} from '../public/touchline-brief.js';

const setup=()=>({side:1,division:'game',live:{phase:'half-time',period:1,elapsed:2700,
  stats:{shots:[9,6],onTarget:[4,2],xg:[1.651,0.39]},teams:[
    {private:'do not display'},
    {substitutions:0,windows:0,players:[
      {name:'Keeper',position:'GK',condition:25,active:true},
      {name:'No cover',position:'MF',condition:31,active:true},
      {name:'Off',position:'DF',condition:28,active:false},
      {name:'Rest',position:'DF',condition:66,active:true,id:'a'},
      {name:'Fresh',position:'DF',condition:81,active:true,id:'b'}
    ],bench:[{id:'c',position:'DF'}]}
  ]}});
test('touchline evidence follows the manager side, offers eligible cover and never queues an order',()=>{
  const m=setup(),before=structuredClone(m);
  const result=touchlineBrief(m);
  assert.deepEqual(result.metrics,[['Shots',6,9],['On target',2,4],['xG','0.39','1.65']]);
  assert.match(result.idea,/shot map/);
  assert.equal(result.title,'Half-time report');
  assert.deepEqual(result.tired,{name:'Rest',condition:66,id:'a'});
  assert.ok(!JSON.stringify(result).includes('do not display'));
  assert.deepEqual(m,before);
  m.live.stats.shots[1]=10;
  m.live.stats.xg[1]=0.898;
  assert.doesNotMatch(touchlineBrief(m).idea,/under 0.09/);
  for(const patch of [{substitutions:5},{windows:3},{bench:[]},{pendingSubstitution:{}}]){
    const current=setup();Object.assign(current.live.teams[1],patch);
    assert.equal(touchlineBrief(current).tired,null);
  }
});
test('no assessment before the game, no premature fatigue suggestion and no stale feed after full time',()=>{
  const m=setup();
  for(const patch of [{side:-1},{live:null},{division:null},{result:{score:[0,1]}}])
    assert.equal(touchlineBrief({...m,...patch}),null);
  Object.assign(m.live,{phase:'playing',elapsed:15});
  assert.equal(touchlineBrief(m).tired,null);
  m.live.stats={shots:[2,0],onTarget:[1,0],xg:[0.4,0]};
  m.live.period=2;
  assert.match(touchlineBrief(m).idea,/No shots/);
});
