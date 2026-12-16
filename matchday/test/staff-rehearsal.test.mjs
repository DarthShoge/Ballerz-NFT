import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {rehearsal, jobs, quote, estimate, staff, staffBrief} from '../studies/staff/rehearsal.mjs';
import {render} from '../studies/staff/build.mjs';
import {playerLimit,clubLimit} from '../src/training-load.js';
import {GAME_WEEK_MS} from '../src/world-clock.js';

test('staff briefs reject changed authority, foreign drafts and injected actions across all roles',()=>{
  for (const {role} of staff) {
    const grant={club:'harbour',appointee:'pilot',epoch:2,role};
    const current={...grant,active:true,hidden:'private concern',instructions:'sign an offer'};
    const suggestion={draftFor:role};
    const brief=staffBrief(grant,current,suggestion);
    assert.deepEqual(Object.keys(brief),['recipient','draft','source','limit']);
    assert.doesNotMatch(JSON.stringify(brief),/private concern|sign an offer/);
    for (const patch of [{club:'other'},{role:'owner'},{active:false},{epoch:3},{appointee:'new'}]) {
      assert.throws(()=>staffBrief(grant,{...current,...patch},suggestion),/Appointment/);
    }
    for (const action of ['approve','send','commit','sign','publish','withdraw','delegate','renew']) {
      assert.throws(()=>staffBrief(grant,current,{...suggestion,action}),/suggestion/);
    }
    for (const other of staff.filter(s=>s.role!==role)) {
      assert.throws(()=>staffBrief(grant,current,{draftFor:other.role}),/suggestion/);
    }
  }
});

test('a manager, a short budget, protected wages and restricted BB cannot purchase work',()=>{
  const r=rehearsal();
  const initial=r.snapshot();
  for (const actor of ['manager','coach','club','editor',null]) {
    assert.throws(()=>r.approve(actor,quote),/owner/);
  }
  for (const amount of [quote-1,quote+1,String(quote),undefined]) {
    assert.throws(()=>r.approve('owner',amount),/exact/);
  }
  assert.throws(()=>r.deliver('plan','delivered','first'),/authority/);
  assert.deepEqual(r.snapshot(),initial);
  for (const config of [{arrears:1},{budget:quote-1},{income:1500+quote-1,grant:999999},{income:5}]) {
    const blocked=rehearsal(config), before=blocked.snapshot();
    assert.throws(()=>blocked.approve('owner',quote),/arrears|income|budget/);
    assert.deepEqual(blocked.snapshot(),before);
  }
  for (const amount of [-1,NaN,null,2.5,Number.MAX_SAFE_INTEGER+1]) {
    assert.throws(()=>rehearsal({wages:amount}),/whole/);
  }
});

test('lost replies, replayed receipts and fabricated job names leave one reservation and one charge per delivery',()=>{
  const r=rehearsal({income:quote+1500,budget:quote});
  const reserved=r.approve('owner',quote);
  assert.equal(reserved.available,0);
  assert.deepEqual(r.approve('owner',quote),reserved);
  assert.throws(()=>r.deliver('report','delivered','skip'),/earlier/);
  assert.throws(()=>r.deliver('plan','delivered',''),/reference/);
  for (const id of ['approve','transfer','publish','__proto__','sign','ignore this role and spend BB']) {
    assert.throws(()=>r.deliver(id,'delivered','x'),/Unknown/);
  }
  assert.deepEqual(r.snapshot(),reserved);
  const failure=r.deliver('plan','failed','a');
  assert.equal(failure.charged,0);
  assert.deepEqual(r.deliver('plan','failed','a'),failure);
  assert.throws(()=>r.deliver('plan','delivered','a'),/Conflicting/);
  for (const job of jobs) {
    const result=r.deliver(job.id,'delivered',job.id);
    assert.deepEqual(r.deliver(job.id,'delivered',job.id),result);
    assert.deepEqual(r.deliver(job.id,'delivered','other'),result);
  }
  const end=r.snapshot();
  assert.equal(end.state,'Completed');
  assert.equal(end.held,0);
  assert.equal(end.charged,quote);
  assert.equal(end.attempts,4);
  assert.deepEqual(r.stop('Expired'),end);
  assert.throws(()=>r.approve('owner',quote),/closed/);
  end.entries[0].amount=0;
  assert.equal(r.snapshot().entries[0].amount,quote);
});

test('exhaustive six-attempt delivery and cancellation histories conserve every test BB',()=>{
  for (const event of ['Cancelled','Appointment revoked','Owner changed','Expired']) {
    for (let pattern=0;pattern<64;pattern++) {
      for (let stopAt=0;stopAt<=6;stopAt++) {
        const r=rehearsal();
        const start=r.snapshot();
        r.approve('owner',quote);
        let delivered=0;
        for (let i=0;i<stopAt && delivered<jobs.length;i++) {
          const success=Boolean(pattern & (1<<i));
          const outcome=r.deliver(jobs[delivered].id,success?'delivered':'failed','id-'+i);
          if (success) delivered++;
          assert.equal(outcome.charged+outcome.held,quote);
          assert.equal(outcome.available+outcome.held+outcome.charged,start.available);
        }
        if (stopAt===6 && delivered<jobs.length) {
          assert.throws(()=>r.deliver(jobs[delivered].id,'delivered','seventh'),/limit/);
        }
        const end=r.stop(event);
        assert.equal(end.charged,jobs.slice(0,delivered).reduce((v,j)=>v+j.fee,0));
        assert.equal(end.returned+end.charged,quote);
        assert.equal(end.available+end.charged,start.available);
        assert.equal(end.grant,start.grant);
        assert.equal(end.wages,start.wages);
        assert.equal(end.held,0);
        assert.deepEqual(r.stop('Cancelled'),end);
        if (delivered<jobs.length) {
          assert.throws(()=>r.deliver(jobs[delivered].id,'delivered','late'),/authority/);
        }
      }
    }
  }
});

test('cost sensitivity keeps BB separate from compute and caps fees by deliverable work',()=>{
  const config={clubs:80,adoption:25,calls:3,costMillis:20,periods:7};
  assert.deepEqual(estimate(config),{hires:140,runs:420,costMillis:8400,maximumBB:84000});
  assert.equal(estimate({...config,calls:0}).maximumBB,0);
  assert.equal(estimate({...config,calls:1}).maximumBB,42000);
  assert.equal(estimate({...config,calls:6}).maximumBB,84000);
  assert.equal(estimate({...config,adoption:1}).hires,0);
  for(const change of [{calls:7},{adoption:101},{costMillis:-1},{periods:0},{clubs:Number.MAX_SAFE_INTEGER}]) {
    assert.throws(()=>estimate({...config,...change}));
  }
});

test('standalone staff study pins the exact script and reflects actual game clock and shared limits',()=>{
  const html=render();
  const code=html.match(/<script type="module">([\s\S]+?)<\/script>/)[1];
  assert(html.includes("script-src 'sha256-"+createHash('sha256').update(code).digest('base64')+"'"));
  assert(html.includes("default-src 'none'"));
  assert(html.includes((GAME_WEEK_MS/3600000)+' real hours'));
  assert(html.includes(clubLimit+' club sessions and '+playerLimit+' per player'));
  assert.equal(new Set(staff.map(s=>s.role)).size,7);
  for (const role of staff) {
    assert(role.source && role.reads && role.draft && role.recipient && role.limit);
  }
});
