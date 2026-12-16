import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareDemand,demandExamples} from '../studies/staff/demand.mjs';
import {jobs,quote} from '../studies/staff/rehearsal.mjs';

const policies=['arrival','club','shared','retries'];
const patterns=['healthy','interruption','outage'];
const sample=(policy,pattern,extra={})=>compareDemand({policy,pattern,capacity:240,...extra});

test('80 clubs keep one reservation per week across repeated devices, replies and failures',()=>{
  for(const policy of policies)for(const pattern of patterns)for(const linked of [true,false]){
    for(const capacity of [0,1,40,80,160,240,480]){
      const result=sample(policy,pattern,{linked,capacity});
      assert.deepEqual(result,sample(policy,pattern,{capacity,linked,requests:100}));
      assert.equal(result.rows.length,80);
      assert.equal(result.charged+result.returned,80*quote);
      assert.equal(result.unused+result.calls,capacity);
      assert.ok(result.calls<=capacity);
      for(const r of result.rows){
        assert.ok(r.attempts<=6&&r.delivered<=r.attempts&&r.delivered<=3);
        assert.equal(r.charged,jobs.slice(0,r.delivered).reduce((n,j)=>n+j.fee,0));
        assert.equal(r.charged+r.returned,quote);
        if(pattern==='outage'&&r.club<8)assert.equal(r.charged,0);
      }
      if(!linked&&policy!=='arrival')assert.deepEqual(result,sample('club',pattern,{capacity,linked}));
    }
  }
});

test('one failed group cannot use a second turn ahead of another club’s first turn',()=>{
  const [arrival,club,shared,retries]=policies.map(p=>sample(p,'outage'));
  assert.equal(arrival.cohortCalls,48);
  assert.equal(arrival.otherPlans,64);
  assert.equal(club.cohortCalls,24);
  assert.equal(shared.cohortCalls,6);
  assert.equal(retries.cohortCalls,14);
  for(const result of [club,shared,retries])assert.equal(result.otherComplete,72);
  for(const policy of ['club','retries']){
    const all=sample(policy,'outage',{capacity:80});
    assert.ok(all.rows.every(r=>r.attempts===1));
  }
});

test('a shared ceiling can deny work despite spare capacity, including after a short outage',()=>{
  const healthy=sample('shared','healthy');
  assert.equal(healthy.cohortPlans,6);
  assert.equal(healthy.cohortComplete,0);
  assert.equal(healthy.unused,18);
  assert.equal(sample('retries','healthy').cohortComplete,8);
  const recovery=sample('retries','interruption',{capacity:480});
  assert.equal(recovery.cohortComplete,6);
  assert.ok(recovery.unused>0);
  assert.equal(sample('club','interruption',{capacity:480}).cohortComplete,8);
});

test('rotating first service splits scarce work equally for stable independent clubs',()=>{
  const opportunities=Array(80).fill(0);
  for(let first=0;first<80;first++){
    const {rows}=sample('club','healthy',{linked:false,first,capacity:40});
    for(const r of rows)opportunities[r.club]+=r.delivered;
  }
  assert.deepEqual(opportunities,Array(80).fill(40));
});

test('invalid policy names, capacities and control flags fail closed',()=>{
  for(const bad of [{policy:'renew'},{pattern:'unknown'},{linked:'false'},{first:-1},{first:80},
    {capacity:481},{capacity:null},{capacity:0.5},{capacity:Infinity},{requests:0},{requests:101}]){
    assert.throws(()=>sample('club','healthy',bad),/Invalid capacity/);
  }
});

test('the browser receives only aggregate figures for each menu combination',()=>{
  const records=demandExamples();
  const keys=new Set();
  for(const row of records){
    const {policy,capacity,pattern,linked,...figures}=row;
    assert.deepEqual(Object.keys(figures).sort(),[
      'calls','charged','cohortCalls','cohortComplete','cohortPlans','otherComplete','otherPlans','returned','unused']);
    assert.ok(Object.values(figures).every(n=>Number.isSafeInteger(n)&&n>=0));
    keys.add([policy,capacity,pattern,linked].join('/'));
  }
  assert.equal(keys.size,144);
  assert.equal(records.length,keys.size);
});
