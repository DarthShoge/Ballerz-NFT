import test from 'node:test';
import assert from 'node:assert/strict';
import {careerFor,squadImpression} from '../src/coach-careers.js';
import {GAME_WEEK_MS as week} from '../src/world-clock.js';

const appointment=i=>({id:'patel',owner:'a',epoch:3,at:i*week+10,week:i*week,ref:String(i),duty:'delegate'});
const game=i=>({at:i*week+100,fixture:'g'+i,ours:1,theirs:0});
const career=(orders,matches=[],sessions=[])=>careerFor('patel',orders,'a',3,10*week,{matches,sessions});

test('career history isolates owner, tenure and coach and ignores replayed orders and fixtures',()=>{
  const o=appointment(1);
  const rows=[o,o,{...o,ref:'another'},{...appointment(2),owner:'b'},
    {...appointment(3),epoch:2},{...appointment(4),id:'silva'}];
  const result=career(rows,[game(1),game(1),game(2),{...game(1),at:o.at,fixture:'before'},
    {...game(1),at:2*week,fixture:'after'}],[{week:o.week,ref:'other',at:o.at+1}]);
  assert.equal(result.appointments,1);
  assert.equal(result.experience,1);
  assert.equal(result.trained,0);
  assert.equal(result.reputation,'Provisional');
  assert.deepEqual(result.recent[0].results,{wins:1,draws:0,losses:0});
});

test('experience requires activity and never rewards spend, result margins or cancelled appointments',()=>{
  const orders=Array.from({length:8},(_,i)=>appointment(i));
  const matches=orders.map((_,i)=>game(i));
  assert.equal(career(orders).experience,0);
  assert.equal(career(orders,matches.slice(0,2)).qualification,'Trainee');
  assert.equal(career(orders,matches.slice(0,3)).qualification,'Qualified');
  assert.equal(career(orders,matches.map(g=>({...g,ours:0,theirs:8}))).qualification,'Senior');
  const cancelled=career([{...orders[0],cancelled:90}],matches,[{ref:'0',week:0,at:90}]);
  assert.equal(cancelled.experience,0);
  assert.equal(cancelled.trained,0);
  assert.equal(cancelled.recent[0].results.wins,0);
  const active=careerFor('patel',orders,'a',3,200,{matches});
  assert.equal(active.experience,0);
  assert.equal(active.appointments,1);
});

test('squad impression uses only rounded visible assessments from an available XI or larger',()=>{
  const players=Array.from({length:11},()=>({ability:999,assessment:{technical:2}}));
  assert.equal(squadImpression(players),2);
  players[0].unavailable=true;
  assert.equal(squadImpression(players),null);
});
