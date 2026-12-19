import test from 'node:test';
import assert from 'node:assert/strict';
import {outlook,roleDraft} from '../public/role-outlook.js';
import {reviewPlayingTime} from '../src/playing-time-progress.js';
import {trainingWindows} from '../src/role-evidence.js';
import {GAME_WEEK_MS as week} from '../src/world-clock.js';

const played=n=>({kind:'played',playedMs:n*60000});
const skip={kind:'unused',verdict:'injured',playedMs:0};
const fit={...skip,verdict:'fit'};
test('270 verified minutes with two eligible fixtures left, planning 60 and playing 55',()=>{
  const observations=[played(90),played(90),skip,{kind:'opponent'},fit,played(90)];
  const review=reviewPlayingTime('regular',observations);
  const before=structuredClone(review);
  const next=outlook(review,60);
  assert.deepEqual(next,{verified:270*60000,remaining:90*60000,start:1,end:6,left:2,
    misses:0,after:30*60000,possible:true});
  const actual=reviewPlayingTime('regular',[...observations,played(55)]);
  assert.equal(outlook(actual,0).remaining,35*60000);
  assert.equal(outlook(actual,20).possible,false);
  assert.equal(outlook(actual,35).after,0);
  assert.deepEqual(outlook(review,60),next);
  assert.deepEqual(review,before);
});
test('earlier missed targets create a remedy and a pending ruling never projects a zero',()=>{
  const review=reviewPlayingTime('rotation',[...Array(6).fill(fit),played(55)]);
  assert.equal(outlook(review,90).after,35*60000);
  assert.equal(outlook(review,75).start,7);
  assert.equal(outlook(review,75).end,12);
  assert.equal(outlook(review,75).misses,1);
  const pending=reviewPlayingTime('regular',[played(90),{kind:'unused'},played(90)]);
  assert.equal(outlook(pending,90).verified,90*60000);
  assert.equal(outlook(pending,90).after,null);
  for(const planned of [-1,91,1.5,NaN,undefined])assert.equal(outlook(review,planned),null);
  assert.equal(outlook({...review,remainingMs:0},20),null);
  assert.equal(outlook(null,0),null);
});
test('future, completed and paused review weeks do not duplicate development credit',()=>{
  const assessment=(time,sessions=[])=>({skill:'passing',...trainingWindows(week,time,new Set(sessions),new Map([[String(2*week),'injured']]))});
  assert.equal(outlook(assessment(0),true).after,3);
  assert.equal(outlook(assessment(week,[week]),true).after,3);
  assert.equal(outlook(assessment(2*week,[week]),true).after,3);
  assert.equal(outlook(assessment(3*week,[week]),true).after,2);
  assert.equal(outlook(assessment(7*week,[week]),true).possible,false);
  assert.equal(outlook(assessment(8*week,[week]),true).misses,1);
  assert.equal(outlook(assessment(8*week,[week]),true).start,7);
});
test('a role draft can only describe a proposed window, never signed evidence',()=>{
  assert.match(roleDraft({start:3,role:'regular'}),/Planning only.*360 minutes.*Fixtures 3–8.*No signed progress/);
  assert.match(roleDraft({start:5,role:'development'}),/Weeks 5–10/);
  for(const row of [undefined,{start:1,role:'__proto__'},{start:0,role:'rotation'}])assert.equal(roleDraft(row),null);
});
