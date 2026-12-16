import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync} from 'node:fs';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {seedRecoveryStudy,recoveryStudy,sampleQuote} from '../studies/staff/recovery.mjs';

const a='owner-device-one',b='owner-device-two';
const approve={kind:'approve',terms:sampleQuote()},lookup={kind:'lookup'};
const plan={kind:'attempt',job:'plan',outcome:'delivered',reference:'run-1'};
const cancel={kind:'cancel'},handover={kind:'handover'};
function example(t){
  const root=mkdtempSync(join(tmpdir(),'ballerz-study-')),file=join(root,'example.sqlite');
  const db=new DatabaseSync(file);
  t.after(()=>{db.close();rmSync(root,{recursive:true,force:true})});
  seedRecoveryStudy(db);
  const inspect=()=>({...db.prepare('SELECT owner,income,wages,restricted,ended FROM study_club').get(),
    ...db.prepare('SELECT (SELECT count(*) FROM study_orders) AS orders,count(*) AS events FROM study_events').get()});
  const {act}=recoveryStudy(db);
  async function race(...requests){
    const workers=requests.map(([device,request])=>new Worker(new URL('../test-support/staff-order-worker.mjs',import.meta.url),
      {workerData:{file,device,request}}));
    try{
      const ready=await Promise.all(workers.map(w=>once(w,'message')));
      assert.ok(ready.every(([v])=>v==='ready'));
      const results=workers.map(w=>once(w,'message'));
      for(const worker of workers)worker.postMessage('go');
      return (await Promise.all(results)).map(([v])=>v);
    }finally{
      await Promise.all(workers.map(w=>w.terminate()));
    }
  }
  return {db,file,inspect,act,race};
}

test('the exact simulated quote binds funding source, item split, week and appointment before admission',t=>{
  const {db,inspect,act}=example(t);
  const before=inspect();
  for(const patch of [{club:'connected'},{week:8},{renew:true},{payer:'grant'},{fee:1},{appointment:'other'},
    {revision:2},{items:approve.terms.items.toReversed()},{approve:true},
    {items:approve.terms.items.map((item,i)=>({...item,fee:[200,300,100][i]}))}]){
    assert.throws(()=>act(a,{...approve,terms:{...approve.terms,...patch}}),/terms/);
  }
  for(const device of ['coach','manager','guest','successor','registry','clock']) {
    assert.throws(()=>act(device,approve));
  }
  assert.deepEqual(inspect(),before);
  assert.throws(()=>act('coach',lookup),/Owner required/);
  assert.throws(()=>act('manager',plan),/Coach required/);
  for(const [sql,reason] of [['budget=599',/budget/],['arrears=1',/arrears/],['wages=1801',/income/]]){
    db.exec('UPDATE study_club SET '+sql);
    assert.throws(()=>act(a,approve),reason);
    assert.equal(inspect().income,before.income);
    assert.equal(inspect().orders,0);
    db.exec('UPDATE study_club SET budget=700,arrears=0,wages=1500');
  }
  act(a,approve);
  const reserved=inspect();
  assert.throws(()=>act(b,{...approve,terms:{...approve.terms,fee:0}}),/terms/);
  for(const [device,request] of [['coach',lookup],['coach',handover],['manager',cancel],
    ['coach',{...plan,command:'publish'}],['coach',{...plan,reference:'close'}],
    ['coach',{...plan,job:'report'}],[a,plan],[b,{kind:'withdraw'}]]){
    assert.throws(()=>act(device,request));
  }
  assert.deepEqual(inspect(),reserved);
});

test('two devices, retry after a lost reply, duplicate delivery and competing exits conserve one reservation',
  {timeout:20000},async t=>{
  const {race,inspect,file,act}=example(t);
  const [first,other]=await race([a,approve],[b,approve]);
  assert.equal(first.receipt.held,600);
  assert.deepEqual(other,first);
  assert.equal(inspect().income,1800);
  const replies=await race(['coach',plan],['coach',plan]);
  assert.equal(replies[0].receipt.attempts,1);
  assert.deepEqual(replies[0],replies[1]);
  assert.deepEqual(Object.keys(replies[0].receipt),['state','attempts','delivered']);
  assert.throws(()=>act('coach',{...plan,outcome:'failed'}),/Conflicting/);
  assert.throws(()=>act('coach',{...plan,reference:'run-9'}),/original receipt/);
  assert.equal(inspect().events,1);
  const ends=await race([a,cancel],['clock',{kind:'expire'}],['manager',{kind:'revoke'}]);
  assert.ok(ends.every(r=>r.receipt && r.receipt.state===ends[0].receipt.state));
  assert.ok(['Cancelled','Expired','Appointment revoked'].includes(ends[0].receipt.state));
  const reopened=new DatabaseSync(file);
  try{
    const recovered=recoveryStudy(reopened).act(b,lookup);
    assert.deepEqual(recovered,{state:ends[0].receipt.state,income:2100,held:0,charged:300,returned:300,attempts:1,delivered:1});
    assert.deepEqual(act(a,lookup),recovered);
  }finally{reopened.close()}
  assert.equal(inspect().orders,1);
  assert.equal(inspect().events,2);
  assert.equal(inspect().wages,1500);
  assert.equal(inspect().restricted,9000);
});

test('handover racing a delivery stops earlier credentials and refunds the original club once',
  {timeout:20000},async t=>{
  const {act,race,inspect}=example(t);
  act(a,approve);
  const [work,change]=await race(['coach',plan],['registry',handover]);
  assert.equal(change.receipt.state,'Owner changed');
  if(work.error)assert.match(work.error,/no longer authorised/);
  const fee=work.receipt?300:0;
  const status=act('successor',lookup);
  assert.equal(status.charged,fee);
  assert.equal(status.returned,600-fee);
  assert.equal(status.income,2400-fee);
  const closed=inspect();
  for(const device of [a,b])for(const request of [lookup,approve,cancel])assert.throws(()=>act(device,request));
  assert.throws(()=>act('successor',approve),/closed/);
  assert.throws(()=>act('coach',plan),/authorised/);
  act('registry',handover);
  assert.deepEqual(inspect(),closed);
});

test('revocation and expiry before the first reservation also invalidate the unaccepted quote',t=>{
  const {act,inspect}=example(t);
  act('manager',{kind:'revoke'});
  act('clock',{kind:'expire'});
  assert.throws(()=>act(a,approve),/closed/);
  assert.equal(inspect().orders,0);
  assert.equal(inspect().income,2400);
});

test('a failed write rolls back the new order or closure before a retry',t=>{
  const {db,act,inspect}=example(t);
  const fail=()=>db.exec("CREATE TEMP TRIGGER fail BEFORE UPDATE OF income ON study_club BEGIN SELECT RAISE(ABORT,'interrupted'); END");
  const retry=()=>db.exec('DROP TRIGGER fail');
  const start=inspect();
  fail();
  assert.throws(()=>act(a,approve),/interrupted/);
  assert.deepEqual(inspect(),start);
  retry();
  act(b,approve);act('coach',plan);
  const partial=inspect();
  fail();
  assert.throws(()=>act('registry',handover),/interrupted/);
  assert.deepEqual(inspect(),partial);
  assert.equal(act(a,lookup).held,300);
  retry();
  act('registry',handover);
  assert.equal(act('successor',lookup).returned,300);
});

test('repeated devices and reopened connections cannot reset the attempt budget',t=>{
  const {act,file,inspect}=example(t);
  act(a,approve);
  for(let i=0;i<6;i++){
    const db=new DatabaseSync(file);
    try{
      const service=recoveryStudy(db);
      assert.equal(service.act(i%2?a:b,approve).attempts,i);
      const work={...plan,outcome:'failed',reference:'run-'+i};
      const failed=service.act('coach',work);
      assert.equal(failed.attempts,i+1);
      assert.deepEqual(service.act('coach',work),failed);
    }finally{db.close()}
  }
  assert.throws(()=>act('coach',{...plan,reference:'run-7'}),/limit/);
  act('clock',{kind:'expire'});
  act('clock',{kind:'expire'});
  assert.equal(inspect().events,7);
  assert.deepEqual(act(b,lookup),{state:'Expired',income:2400,held:0,charged:0,returned:600,attempts:6,delivered:0});
});

test('a mismatched balance or stored quote stops recovery before another change',t=>{
  const {db,act,inspect}=example(t);
  act(a,approve);
  db.exec('UPDATE study_club SET income=1801');
  const inconsistent=inspect();
  for(const [actor,command] of [[a,cancel],[a,approve],[b,lookup],['coach',plan],['registry',handover]]){
    assert.throws(()=>act(actor,command),/Reconcile/);
    assert.deepEqual(inspect(),inconsistent);
  }
  db.exec("UPDATE study_club SET income=1800;UPDATE study_orders SET terms='{}'");
  assert.throws(()=>act(a,cancel),/terms/);
  assert.equal(inspect().income,1800);
  assert.equal(inspect().ended,null);
});
