import assert from 'node:assert/strict';
import test from 'node:test';
import {runway,credit,expansion,stress,saleQuote} from '../src/founder-runway.js';

test('no-inflow 15-season reserve conserves every cohort promise including rounded sliding credits',()=>{
  const r=runway();
  assert.deepEqual([r.locked,r.game,r.grants,r.credits,r.rewards,r.total,r.headroom],
    [100e9,900e9,500e9,12.5e9,270e9,782.5e9,117.5e9]);
  assert.deepEqual([credit(1),credit(100000),r.history.length,r.history.at(-1).day],[250000,0,15,780]);
  assert.equal(r.history.at(-1).outstanding,0);
  for(const row of r.history){
    assert.equal(row.paid+row.outstanding,r.total);
    assert.equal(row.remaining-row.outstanding,r.headroom);
  }
  for(let i=1;i<=50000;i++){
    assert.equal(credit(i)+credit(100001-i),250000);
    if(credit(i)<credit(i+1))assert.fail('credit reversal');
  }
  assert.equal(r.payroll,107600);assert.equal(r.firstSquadLeft,1092400);assert.equal(r.tenthSurplus,57400);
  assert.equal(r.bbFunded,true);assert.equal(r.operatingFunded,false);
  assert.equal(runway({supply:0}).bbFunded,false);
  const pilot=runway({count:80});
  assert.deepEqual([pilot.perSeason,pilot.total,pilot.network,pilot.operatingFunded],[14400000,635992080,92568000000,true]);
  assert.equal(runway({count:80,cashReserve:0}).operatingFunded,false);
  for(const bad of [0,-1,81,100010,NaN])assert.throws(()=>runway({count:bad}));
  assert.throws(()=>credit(0));assert.throws(()=>credit(100001));
  assert.throws(()=>runway({txLamports:2**52}));
});
test('two-season stress, priority and lifetime obligations block an underfunded expansion',()=>{
  const proposal={reserve:900000000,committed:636000000,divisions:1,firstRank:81,feesReady:true,operationsReady:true,seasonReconciled:true,ready:64};
  const ok=expansion(proposal);
  assert.equal(ok.expand,true);
  const short=expansion({...proposal,reserve:proposal.committed+ok.twoSeasons});
  assert.equal(short.fixturesAfterEntryAndAwards,180);assert.equal(short.expand,false);
  assert.equal(short.bursaryCapacity,11);
  for(const patch of [{reserve:proposal.committed+ok.lifetime-1},{ready:63},{feesReady:false},{operationsReady:false},{seasonReconciled:false}])
    assert.equal(expansion({...proposal,...patch}).expand,false);
  assert.throws(()=>expansion({...proposal,firstRank:99992}));
});
test('seeded retirement, duplicate claims, controller concentration, exits, price and fee shocks',()=>{
  const s=stress();
  assert.deepEqual([s.duplicates,s.extraGrants,s.eligibleGroups,s.claimsHeld],[100000,0,40001,59999]);
  assert.equal(s.academy,900000);assert.equal(s.short,76001);
  assert.equal(s.clubsAfterFreeReplacements,100000);
  assert.equal(stress(6,0).clubsAfterFreeReplacements,23999);
  assert.notEqual(stress(7).short,s.short);
  assert.equal(s.spikeGap,284500e9);assert.equal(s.pilotSpikeLamports,228e9);
  assert.deepEqual(s.prices.map(p=>p.optionalItemUSD),[1,100,.1]);
  assert.ok(s.prices.every(p=>p.freePlayUSD===0 && p.bbGap===0));
  assert.equal(s.run.impactBps,8517);assert.ok(s.normal.impactBps<s.run.impactBps);
  assert.equal(s.run.lamports,851252011816);
  assert.ok(saleQuote(1,100,1e12).lamports<100);
  assert.throws(()=>saleQuote(1,0,100));assert.throws(()=>saleQuote(10,100,1,10000));
});
