import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCases} from '../studies/staff/capacity.mjs';
import {weekDigest,studyCoach,studyIdentity,rehearsal,quote,jobs,orderCost} from '../studies/staff/rehearsal.mjs';
import {clubLimit,playerLimit} from '../src/training-load.js';

const loads=loadCases();
const viewer={...studyIdentity,active:true};
const coach={...studyCoach,active:true};
const review=(order,extra={})=>weekDigest({viewer,coach,load:loads.ready,minute:960,player:'sol',order,...extra});

test('an interrupted order accrues only attempted compute and only completed fees',()=>{
  const order=rehearsal();
  order.approve('owner',quote);
  for(let retry=0;retry<4;retry++) order.deliver('plan','failed','attempt-0');
  for(let replay=0;replay<4;replay++) order.deliver('plan','delivered','attempt-1');
  const end=order.stop('Owner changed');
  assert.deepEqual(orderCost(end,21),{attempts:2,failed:1,computeMillis:42,charged:300,returned:300});
  for(const patch of [{attempts:0},{attempts:7},{charged:400},{returned:600},{delivered:0}]) {
    assert.throws(()=>orderCost({...end,...patch},21));
  }
  for (const unit of [-1,1.25,Number.MAX_SAFE_INTEGER]) assert.throws(()=>orderCost(end,unit));
});

test('weekly projections use real club reservations and player-level limits even after a transfer',()=>{
  assert.deepEqual(loads.ready,{club:clubLimit-1,player:playerLimit-1,rest:false,weight:50});
  assert.deepEqual(loads.rest,{...loads.ready,rest:true});
  assert.deepEqual(loads.club,{...loads.ready,club:0});
  assert.deepEqual(loads.player,{...loads.ready,player:0,weight:null});
  assert.deepEqual(loadCases(),loads);
  assert.doesNotMatch(JSON.stringify(loads),/sol|parent|booking|wallet/i);
});

test('stale and foreign viewers get no evidence, balances or names, even before a work record is read',()=>{
  const poison=new Proxy({},{get(){throw Error('Private evidence requested');}});
  for(const change of [{active:false},{active:1},{club:'elsewhere'},{appointee:'different'},
    {appointee:'owner'},{role:'supporter'},{week:0},{epoch:4},{epoch:'3'}]){
    const out=review(poison,{viewer:{...viewer,...change},load:poison,coach:poison});
    assert.deepEqual(out,{status:'Access changed',reason:'Reopen the briefing with the current appointment.'});
  }
});

test('coach changes, rest, departure and prior work remove stale advice without booking or charging',()=>{
  const order=rehearsal();
  assert.match(review(order.snapshot()).decisions.at(-1).title,/owner/);
  order.approve('owner',quote);
  assert.equal(review(order.snapshot()).draft,null);
  const saved=order.deliver('plan','delivered','one');
  assert.ok(review(saved).draft);
  assert.equal(review(saved).items[0].explanation,jobs[0].reason);
  for(const load of [loads.rest,loads.club,loads.player]) {
    const out=review(saved,{load});
    assert.equal(out.draft,null);
    assert.match(out.decisions[1].title,/full|rest/);
  }
  for(const change of [{epoch:9},{active:false},{appointee:'different'},{club:'other'},{role:'Chief scout'}]) {
    const changed=review(saved,{coach:{...coach,...change}});
    assert.equal(changed.draft,null);
    assert.equal(changed.items[0].explanation,null);
    assert.equal(changed.items[1].state,'Withheld');
    assert.equal(changed.items[0].state,'Delivered');
  }
  const departed=review(saved,{player:'gone'});
  assert.equal(departed.draft,null);
  assert.doesNotMatch(JSON.stringify(departed),/Sol Vale|Training log|finishing session/);
  assert.equal(departed.capacity.player,null);
  assert.doesNotMatch(JSON.stringify(review(saved)),/budget|grant|charged|held|available|wallet/);
  assert.deepEqual(order.snapshot(),saved);
});

test('last minute, lock, retry limits, closed orders and complete deliveries have separate outcomes',()=>{
  const order=rehearsal();
  const start=order.approve('owner',quote);
  for(const minute of [-1,0.2,1440,'1019'])assert.throws(()=>review(start,{minute}));
  assert.match(review(start,{minute:1019}).decisions[0].body,/1 minute to/);
  assert.equal(review(start,{minute:1020}).locked,true);
  for(let i=0;i<6;i++)order.deliver('plan','failed','failure-'+i);
  const failed=review(order.snapshot());
  assert.equal(failed.attempts,6);
  assert.equal(failed.delivered,0);
  assert.match(failed.decisions.at(-1).title,/limit/);
  const closed=review(order.stop('Expired'));
  assert.ok(closed.items.every(item=>item.state==='Closed'));
  assert.equal(closed.draft,null);
  const success=rehearsal();
  success.approve('owner',quote);
  for(const job of jobs)success.deliver(job.id,'delivered',job.id);
  const result=review(success.snapshot());
  assert.equal(result.decisions.length,2);
  assert.ok(result.items.every(item=>item.state==='Delivered' && item.explanation));
  assert.equal(result.delivered,3);
});
