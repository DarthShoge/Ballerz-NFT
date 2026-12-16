import test from 'node:test';
import assert from 'node:assert/strict';
import {calendar} from '../studies/staff/calendar.mjs';

const sample={income:32700,wages:1500,ownerCap:4200,managerCap:4200,
  attemptCap:42,costMillis:20,computeCapMillis:840};
function run(days,overrides={}){
  return calendar({...sample,days,...overrides});
}
const repeat=(choice,n=7)=>Array(n).fill(choice);
const sum=(rows,k)=>rows.reduce((s,row)=>s+row[k],0);

test('explicit orders span 52 game weeks with separate BB and compute totals',()=>{
  const rows=run(repeat('complete',52));
  assert.equal(rows[0].deadline,'2026-01-02T00:00:00.000Z');
  assert.equal(rows.at(-1).deadline,'2026-02-22T00:00:00.000Z');
  assert.deepEqual([sum(rows,'charged'),sum(rows,'computeMillis'),sum(rows,'delivered')],[31200,3120,156]);
  assert.equal(rows.at(-1).balance,1500);
  const manual=run(['complete',...repeat('manual',51)]);
  assert.equal(sum(manual,'charged'),600);
  assert.equal(sum(manual,'attempts'),3);
  assert.equal(manual.at(-1).outcome,'Manual');
});

test('rolling limits apply across the week boundary and use the lower budget',()=>{
  for(const key of ['managerCap','ownerCap']){
    const rows=run([...repeat('manual',6),...repeat('complete',8)],{[key]:600});
    assert.deepEqual(rows.slice(6).map(r=>r.outcome),['Completed',...repeat('BB limit',6),'Completed']);
    assert.equal(sum(rows,'charged'),1200);
    assert.equal(sum(rows,'attempts'),6);
    assert.equal(rows[7].blocker,key==='managerCap'?'Manager budget':'Owner budget');
  }
  const days=['revoked','complete','plan','complete','manual','manual','manual','complete'];
  assert.deepEqual(run(days,{managerCap:900}).map(r=>r.outcome),[
    'Appointment revoked','Completed','BB limit','BB limit','Manual','Manual','Manual','BB limit']);
  assert.equal(run(days,{managerCap:899})[1].outcome,'BB limit');
});

test('failed attempts, refunds and revocations cannot reopen a compute allowance',()=>{
  for(const limits of [{attemptCap:6},{computeCapMillis:139}]){
    const rows=run(['outage',...repeat('complete')],limits);
    assert.equal(rows[0].returned,600);
    assert.equal(rows[0].charged,0);
    assert.equal(rows[0].computeMillis,120);
    assert.deepEqual(rows.slice(1).map(r=>r.outcome),[...repeat('Compute limit',6),'Completed']);
  }
  const stopped=run(['retry','complete'],{computeCapMillis:79});
  assert.deepEqual(stopped.map(r=>r.blocker),['Provider budget','Provider budget']);
  assert.deepEqual(stopped.map(r=>[r.attempts,r.charged,r.returned,r.outcome]),[
    [3,300,300,'Stopped at compute limit'],[0,0,0,'Compute limit']]);
  const revoked=run(['revoked','plan'],{costMillis:0,attemptCap:2});
  assert.equal(revoked[1].outcome,'Compute limit');
  assert.equal(revoked[1].blocker,'Attempt allowance');
  assert.equal(revoked[0].returned,300);
});

test('a blocked week never spends, reserves or consumes work',()=>{
  const rows=run(['arrears','complete','complete'],{income:2100});
  assert.deepEqual(rows.map(r=>[r.outcome,r.attempts,r.balance,r.returned]),[
    ['Debt',0,2100,0],['Completed',3,1500,0],['Protect wages',0,1500,0]]);
  assert.equal(run(['plan'],{income:2099})[0].outcome,'Protect wages');
  assert.equal(run(['plan'],{managerCap:599})[0].outcome,'BB limit');
  assert.equal(run(['plan'],{ownerCap:0})[0].outcome,'BB limit');
  assert.equal(run(['plan'],{computeCapMillis:19})[0].outcome,'Compute limit');
});

test('mixed 52-day histories conserve income and respect every seven-day window',()=>{
  const choices=['manual','complete','plan','retry','outage','revoked','arrears'];
  for(let seed=1;seed<=200;seed++){
    let state=seed;
    const days=Array.from({length:52},()=>{
      state=state*16807%2147483647;
      return choices[state%choices.length];
    });
    const limits={managerCap:seed*79%4500,attemptCap:seed%43,computeCapMillis:seed*29%880};
    const rows=run(days,limits);
    let balance=sample.income;
    for(let i=0;i<rows.length;i++){
      const current=rows[i],recent=rows.slice(Math.max(0,i-6),i+1);
      assert.ok(sum(recent,'attempts')<=limits.attemptCap);
      assert.ok(sum(recent,'computeMillis')<=limits.computeCapMillis);
      assert.ok(sum(recent,'charged')<=Math.min(limits.managerCap,sample.ownerCap));
      assert.equal(current.computeMillis,current.attempts*20);
      assert.equal(current.charged+current.returned,current.attempts?600:0);
      balance-=current.charged;
      assert.equal(current.balance,balance);
      assert.ok(balance>=sample.wages);
    }
  }
});

test('reject missing or invented choices, ambiguous amounts and extra authority',()=>{
  assert.throws(()=>run(Object.assign(['manual'],{renew:true})),/Invalid calendar/);
  for(const days of [[],Array(1),repeat('manual',53),'complete',['renew'],[['manual']],['constructor']]){
    assert.throws(()=>run(days),/Invalid calendar/);
  }
  for(const key of Object.keys(sample)){
    for(const bad of [-1,0.5,'0',NaN,Infinity,1_000_000_001,null,undefined]){
      assert.throws(()=>run(['manual'],{[key]:bad}),/Invalid calendar/);
    }
  }
  for(const extra of [{renew:true},{grant:1000},{provider:'new'},{[Symbol()]:true}]){
    assert.throws(()=>run(['complete'],extra),/Invalid calendar/);
  }
});
