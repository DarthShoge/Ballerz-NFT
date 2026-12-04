import test from 'node:test';
import assert from 'node:assert/strict';
import {compareLoanMinutes,compareLoanTraining} from '../public/loan-remedy.js';

test('only completed role-relevant work in the selected original weeks counts once per week',()=>{
  const training=[{week:1,skill:'passing',sessions:2},{week:1,skill:'crossing',sessions:1},
    {week:2,skill:'crossing',sessions:1},{week:3,skill:'passing',sessions:0},{week:4,skill:'passing',sessions:1}];
  assert.deepEqual(compareLoanTraining(training,2,[1,1,2,3],['passing']),{credited:1,remaining:1});
  assert.deepEqual(compareLoanTraining(training,2,[1,2],['passing','crossing']),{credited:2,remaining:0});
  assert.deepEqual(compareLoanTraining(training,1,[],['passing']),{credited:0,remaining:1});
  assert.deepEqual(compareLoanTraining(training,1,[4],['crossing']),{credited:0,remaining:1});
  for (const owed of [0,5,1.5]) assert.throws(()=>compareLoanTraining(training,owed,[],['passing']),/outstanding/);
  assert.throws(()=>compareLoanTraining(training,2,[1,2,3,4,5,6,7],['passing']),/at most six/);
  assert.throws(()=>compareLoanTraining(training,2,[1],[]),/skills/);
});

test('a remedy uses only verified time up to the original cutoff including the last eligible kickoff',()=>{
  const fixtures=[{kickoffAt:10,playedMs:59999},{kickoffAt:20,playedMs:1},{kickoffAt:21,playedMs:90000}];
  assert.equal(compareLoanMinutes(fixtures,'rotation',1,9).remainingMs,60000);
  assert.equal(compareLoanMinutes(fixtures,'rotation',1,19).remainingMs,1);
  assert.deepEqual(compareLoanMinutes(fixtures,'rotation',1,20),{playedMs:60000,remainingMs:0});
  assert.equal(compareLoanMinutes(fixtures,'regular',1,21).remainingMs,0);
  assert.equal(compareLoanMinutes([],'regular',360,20).remainingMs,21600000);
});

test('an opening balance can include a single millisecond without rounding away the debt',()=>{
  const fixtures=[{kickoffAt:10,playedMs:60000}];
  assert.equal(compareLoanMinutes(fixtures,'rotation',1,10,'0.001').remainingMs,1);
  assert.equal(compareLoanMinutes([], 'regular',0,10,'59.999').remainingMs,59999);
  assert.equal(compareLoanMinutes(fixtures,'rotation',0,10,'5.7').remainingMs,0);
  for (const input of ['60','1.0001','-1','1e1','x'])
    assert.throws(()=>compareLoanMinutes([], 'regular',1,10,input),/seconds/);
  assert.throws(()=>compareLoanMinutes([], 'regular',360,10,'0.001'),/owed/);
});

test('comparison requires complete timing and a valid remaining obligation for the role',()=>{
  for (const owed of [0,181,Infinity,2.5]) assert.throws(()=>compareLoanMinutes([],'rotation',owed,50),/owed/);
  assert.throws(()=>compareLoanMinutes([],'development',4,50),/owed/);
  assert.throws(()=>compareLoanMinutes([],'regular',180,NaN),/cutoff/);
  assert.throws(()=>compareLoanMinutes([{kickoffAt:null,playedMs:60000}],'regular',1,20),/unavailable/);
});
