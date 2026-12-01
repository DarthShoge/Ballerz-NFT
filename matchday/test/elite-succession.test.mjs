import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import { rankingFixture,signText } from '../integration/ranking-fixture.mjs';
import { eliteYears } from '../src/elite-succession.js';
import { GAME_WEEK_MS } from '../src/world-clock.js';
import { compareEliteAccess } from '../scripts/compare-elite-access.mjs';
import { wageObservations } from '../src/wage-observations.js';

test('26 distinct qualifying weeks in each of two game years; 749 and a 25-week year miss',()=>{
  const weeks=Array.from({length:104},(_,i)=>({week:i+1,ability:i%52<26?750:749}));
  assert.deepEqual(eliteYears(weeks),[{year:1,weeks:26},{year:2,weeks:26}]);
  weeks[52].ability=749;
  assert.deepEqual(eliteYears(weeks),[{year:1,weeks:26}]);
  assert.deepEqual(eliteYears(weeks.slice(0,25)),[]);
});

test('freeze verified readings from the retiring ownership spell, excluding loans and backdated imports',t=>{
  const f=rankingFixture(t),[boughtBack,away,eligible]=f.claims;
  const epoch=f.db.prepare('SELECT start_at FROM world_clock').get().start_at;
  const sale=f.db.prepare("INSERT INTO sporting_sales VALUES(?,?,'from',?,'{}','finalized',?,0,?,?)");
  for (const [slot,club] of [[2,'eastport'],[3,'northbank']]) {
    const at=epoch+slot*GAME_WEEK_MS;
    sale.run('sale-'+slot,'northbank-9',club,slot,at,at);
  }
  f.db.prepare("INSERT INTO sporting_loans VALUES('loan','northbank-10','eastport',?,?,1)").run(epoch,epoch+GAME_WEEK_MS);
  const captured=epoch+105*GAME_WEEK_MS;
  f.db.prepare('UPDATE wage_weekly_ability SET recordedAt=? WHERE mint=? AND week=53').run(captured,eligible);
  f.db.prepare("INSERT INTO wage_sample_sources VALUES(?,53,?,'mint assessment','assessment',?)")
    .run(eligible,epoch+52*GAME_WEEK_MS,epoch);
  // For the loaned player a late private import cannot claim an earlier week.
  f.db.prepare('INSERT INTO wage_weekly_ability VALUES(?,27,900,?)').run(away,captured);
  f.db.prepare("INSERT INTO wage_sample_sources VALUES(?,27,?,'completed training','late source',?)")
    .run(away,epoch+26*GAME_WEEK_MS,captured);
  const pool=f.publish(),offer=f.desk.entitlements(f.opensAt,f.config);
  assert.deepEqual(offer.map(o=>o.claim),[eligible]);
  assert.deepEqual(offer[0].seasons,[{year:1,weeks:26},{year:2,weeks:26}]);
  f.time(f.opensAt);
  for (const claim of [boughtBack,away]) assert.throws(()=>f.signed(claim,pool.reserved),/elite succession/);
  f.desk.submit(f.signed(eligible,pool.reserved),f.config);
  assert.ok(!JSON.stringify(f.desk.publicView(f.opensAt)).includes(eligible));
  f.db.prepare('INSERT INTO wage_weekly_ability VALUES(?,28,900,?)').run(away,epoch+27*GAME_WEEK_MS);
  assert.deepEqual(f.publish(),pool);
  assert.deepEqual(f.desk.entitlements(f.opensAt,f.config),offer);
});

function nextDraw(f,last) {
  f.time(last.closesAt);
  const opensAt=last.closesAt+2000,closesAt=opensAt+2000;
  const catalogue=f.catalogue.map(p=>({...p,mint:String(Keypair.generate().publicKey)}));
  f.supply.publish({opensAt,throughYear:7,expansion:{approval:'budget-'+opensAt,mix:{GK:0,DF:0,MF:0,FW:10}}},f.snapshot);
  f.config.successionHolds=f.config.successionHolds.map(h=>({...h,opensAt,reference:h.claim+'-'+opensAt}));
  return f.desk.publish({opensAt,closesAt,wonderkids:catalogue.map(p=>p.mint)},catalogue,f.config);
}

test('three eligible unfunded intakes end reserved access only; a funded miss, empty reserve and retries do not increment skips',t=>{
  const f=rankingFixture(t),[funded,unfunded]=f.claims;
  let pool=f.publish();
  const sign=(claim,choices)=>{
    const req={opensAt:pool.opensAt,club:'northbank',claim,revision:1,choices};
    return {...req,signature:signText(f.desk.review(req,f.config),f.keys.northbank)};
  };
  const sold=f.db.prepare("INSERT INTO sales.purchase_grants VALUES(?,'bb','sponsor','buyer',0,0,1)");
  for (let round=1;round<=4;round++) {
    f.time(pool.opensAt);
    f.desk.submit(sign(funded,[pool.reserved[0]]),f.config);
    for (const mint of round===2?pool.reserved:[pool.reserved[0]]) sold.run(mint);
    f.time(pool.closesAt);
    const r=f.desk.allocate(pool.opensAt,f.config);
    assert.ok(r.carried.some(c=>c.claim===funded));
    assert.deepEqual(f.desk.allocate(pool.opensAt,f.config),r);
    const report=f.desk.entitlements(pool.opensAt,f.config);
    assert.equal(report.find(c=>c.claim===funded).skipsThroughDraw,0);
    assert.equal(report.find(c=>c.claim===unfunded).skipsThroughDraw,round-(round>=2?1:0));
    pool=nextDraw(f,pool);
  }
  f.time(pool.opensAt);
  assert.throws(()=>sign(unfunded,pool.reserved),/elite succession/);
  f.desk.submit(sign(funded,pool.reserved),f.config);
  assert.ok(f.db.prepare('SELECT 1 FROM regular_youth_credits WHERE mint=?').get(unfunded));
  assert.equal(f.db.prepare('SELECT 1 FROM sales.youth_credit_uses WHERE retiredMint=?').get(unfunded),undefined);
});

test('a club with no qualifying service or no opportunity cannot lose a skip',t=>{
  const f=rankingFixture(t),[noService,,changed]=f.claims;
  f.db.prepare('UPDATE career_year_ends SET service=? WHERE mint=?').run(JSON.stringify({club:'northbank',qualifies:false}),noService);
  const pool=f.publish();
  assert.ok(!f.desk.entitlements(pool.opensAt,f.config).some(c=>c.claim===noService));
  f.config.managers.eastport=String(Keypair.generate().publicKey);
  f.time(pool.closesAt);
  f.desk.allocate(pool.opensAt,f.config);
  assert.equal(f.desk.entitlements(pool.opensAt,f.config).find(c=>c.claim===changed).skipsThroughDraw,0);
});

test('an earlier funded ranking still locked at the next deadline protects the claim from a skip',t=>{
  const f=rankingFixture(t),first=f.publish(),claim=f.claims[0];
  f.time(first.opensAt);
  f.desk.submit(f.signed(claim,[first.reserved[0]]),f.config);
  const previousHolds=f.config.successionHolds;
  const next=nextDraw(f,first);
  f.config.successionHolds.push(...previousHolds);
  f.time(next.opensAt);
  const req={opensAt:next.opensAt,claim,club:'northbank',revision:1,choices:next.reserved};
  assert.throws(()=>f.desk.submit({...req,signature:signText(f.desk.review(req,f.config),f.keys.northbank)},f.config),/open ranking/);
  f.db.prepare("INSERT INTO sales.purchase_grants VALUES(?,'bb','sponsor','sold',0,0,1)").run(first.reserved[0]);
  f.time(next.closesAt+1);
  assert.equal(f.desk.allocate(first.opensAt,f.config).carried[0].claim,claim);
  f.desk.allocate(next.opensAt,f.config);
  assert.equal(f.desk.entitlements(next.opensAt,f.config).find(o=>o.claim===claim).skipsThroughDraw,0);
});

test('pending earlier draws must settle first, but already-published manual draws keep their original terms',t=>{
  const f=rankingFixture(t),first=f.publish(),next=nextDraw(f,first);
  f.time(next.closesAt);
  assert.throws(()=>f.desk.allocate(next.opensAt,f.config),/earlier elite intakes/);
  f.desk.allocate(first.opensAt,f.config);
  assert.deepEqual(f.desk.allocate(next.opensAt,f.config).picks,[]);
  assert.equal(f.desk.entitlements(next.opensAt,f.config)[0].skipsThroughDraw,2);

  const prior=rankingFixture(t),historical=prior.publish(),claim=prior.claims[0];
  // Simulate a database from the manual pilot, published before automatic entitlement records existed.
  const {eliteRule,...originalPool}=historical;
  prior.db.prepare('UPDATE intake_draws SET pool=? WHERE opensAt=?').run(JSON.stringify(originalPool),prior.opensAt);
  prior.db.exec('DELETE FROM intake_elite_offers');
  prior.time(prior.opensAt);
  prior.desk.submit(prior.signed(claim,originalPool.reserved),prior.config);
  prior.time(prior.closesAt);
  assert.equal(prior.desk.allocate(prior.opensAt,prior.config).picks[0].claim,claim);
  assert.deepEqual(prior.desk.entitlements(prior.opensAt,prior.config),[]);
});

test('matched 900-ceiling cohorts measure winger and keeper access separately',()=>{
  assert.deepEqual(compareEliteAccess(),[
    {position:'winger',players:144,serviceEligible:102,eliteEligible:74},
    {position:'keeper',players:144,serviceEligible:135,eliteEligible:85}
  ]);
});

test('automatic development capture supplies the evidence used by the ranking desk',t=>{
  const f=rankingFixture(t),claim=f.claims[0];
  const players=Object.fromEntries(f.db.prepare('SELECT mint,player FROM sporting_players').all().map(p=>[p.mint,p.player]));
  f.db.prepare('DELETE FROM wage_weekly_ability WHERE mint=?').run(claim);
  const epoch=f.db.prepare('SELECT start_at FROM world_clock').get().start_at;
  let now=epoch;
  const wages=wageObservations(f.db,()=>({genesis:'pilot',bbMint:'bb',sponsor:'sponsor',players}),()=>now);
  wages.assess({mint:claim,ability:750,reference:'initial-scout-assessment'});
  for (let week=0;week<78;week++) {
    now=epoch+week*GAME_WEEK_MS;
    wages.captureDue();
  }
  const pool=f.publish();
  assert.deepEqual(f.desk.entitlements(pool.opensAt,f.config).find(c=>c.claim===claim).seasons,
    [{year:1,weeks:52},{year:2,weeks:26}]);
  f.time(pool.opensAt);
  f.desk.submit(f.signed(claim,pool.reserved),f.config);
  f.time(pool.closesAt);
  assert.equal(f.desk.allocate(pool.opensAt,f.config).picks[0].claim,claim);
});
