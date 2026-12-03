import test from 'node:test';
import assert from 'node:assert/strict';
import {compareLoanMinutes} from '../public/loan-remedy.js';

test('a remedy uses only verified time up to the original cutoff including the last eligible kickoff',()=>{
  const fixtures=[{kickoffAt:10,playedMs:59999},{kickoffAt:20,playedMs:1},{kickoffAt:21,playedMs:90000}];
  assert.equal(compareLoanMinutes(fixtures,'rotation',1,9).remainingMs,60000);
  assert.equal(compareLoanMinutes(fixtures,'rotation',1,19).remainingMs,1);
  assert.deepEqual(compareLoanMinutes(fixtures,'rotation',1,20),{playedMs:60000,remainingMs:0});
  assert.equal(compareLoanMinutes(fixtures,'regular',1,21).remainingMs,0);
  assert.equal(compareLoanMinutes([],'regular',360,20).remainingMs,21600000);
});

test('comparison requires complete timing and a valid remaining obligation for the role',()=>{
  for (const owed of [0,181,Infinity,2.5]) assert.throws(()=>compareLoanMinutes([],'rotation',owed,50),/owed/);
  assert.throws(()=>compareLoanMinutes([],'development',4,50),/owed/);
  assert.throws(()=>compareLoanMinutes([],'regular',180,NaN),/cutoff/);
  assert.throws(()=>compareLoanMinutes([{kickoffAt:null,playedMs:60000}],'regular',1,20),/unavailable/);
});
