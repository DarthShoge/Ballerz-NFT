import assert from 'node:assert/strict';
import test from 'node:test';
import {reviewPlayingTime} from '../src/playing-time-progress.js';

const played=playedMs=>({kind:'played',playedMs}),full=played(90*60000);
const unused={kind:'unused',playedMs:0,verdict:'fit'},forfeit={...unused,kind:'own-forfeit'};

test('six eligible fixtures, per-fixture cap, pauses and a fresh remedy down to one millisecond',()=>{
  const short=[played(120*60000),played(90*60000-1),unused,forfeit,unused,unused];
  const rows=[{...unused,verdict:'injured'},{kind:'opponent'},...short,...short,full,full,unused,unused,unused,unused];
  const result=reviewPlayingTime('rotation',rows);
  assert.equal(result.paused,2);
  assert.deepEqual(result.windows.map(w=>[w.met,w.remedy,w.playedMs]),[
    [false,false,10799999],[false,true,10799999],[true,true,10800000]]);
  assert.equal(result.misses,0);
  assert.equal(reviewPlayingTime('regular',[full,full,full,full,unused,forfeit]).windows[0].met,true);
  assert.equal(reviewPlayingTime('regular',short).remainingMs,360*60000);
  assert.throws(()=>reviewPlayingTime('development',[]),/Unsupported/);
});

test('incomplete evidence blocks subsequent fixtures',()=>{
  for (const r of [{},{kind:'own-forfeit'},played(0),played(-1),played(0.5),{...unused,verdict:null}]) {
    const report=reviewPlayingTime('regular',[full,r,full,full,full,full,full]);
    assert.equal(report.pending,true);
    assert.equal(report.fixtures,1);
    assert.equal(report.remainingMs,270*60000);
  }
});
