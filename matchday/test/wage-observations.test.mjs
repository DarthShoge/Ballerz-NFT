import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { execFile,execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../src/local-store.js';
import { loanWages } from '../src/loan-wages.js';
import { annualWage,wageObservations } from '../src/wage-observations.js';
import { DEVNET_GENESIS } from '../src/devnet-settlement.js';
import { GAME_WEEK_MS } from '../src/world-clock.js';

test('eight-week wage curve reproduces published anchors and the founder squad bill',()=>{
  for (const [ability,expected] of [[0,3000],[250,5000],[500,10000],[750,20000],[1000,40000]])
    assert.equal(annualWage([ability]).annualBB,expected);
  assert.deepEqual(annualWage([1000,500,0,501]),{median:500.5,annualBB:10020});
  for (const values of [[],Array(9).fill(0),[-1],[1001],[0.5],['200']]) assert.throws(()=>annualWage(values));
  const squad=[...Array(6).fill(200),...Array(8).fill(300),...Array(4).fill(400)];
  // Three seasons at the original ability, after sustained development and
  // after decline. A one-week spike never sets the annual bill.
  for (const [change,expectedBill] of [[0,107600],[25,114800],[-25,100400]]) {
    const bill=squad.reduce((sum,ability)=>sum+annualWage([...Array(7).fill(ability+change),1000]).annualBB,0);
    assert.equal(bill,expectedBill);
    assert.ok(bill<18*8000);
  }
});

function pilot(t,start) {
  const dir=mkdtempSync(join(tmpdir(),'wage-estimates-')),file=join(dir,'fixtures.sqlite');
  let now=start;
  const store=openStore(file,()=>now);
  store.worldStart(start);
  const config={fixtureDb:file,players:{a:'northbank-7',b:'eastport-7'},genesis:DEVNET_GENESIS,bbMint:'bb',sponsor:'sponsor'};
  function sale(mint,reference,buyer,slot) {
    store.registration.observe({mint,player:config.players[mint],genesis:config.genesis,bb:config.bbMint,sponsor:config.sponsor,
      terms:{},seller:buyer==='northbank'?'eastport':'northbank',buyer,reference});
    store.registration.finalize(reference,{slot,position:0,effectiveAt:now-1},()=>now);
  }
  sale('a','first','northbank',1);
  sale('b','second','eastport',2);
  const db=new DatabaseSync(file);
  loanWages(db);
  db.prepare('INSERT INTO player_wage_rates VALUES(?,?,?,?)').run('a',1,start,9000); // pre-calculation pilot rate
  t.after(()=>{db.close();store.close();rmSync(dir,{recursive:true,force:true});});
  return {dir,file,config,sale,db,book:wageObservations(db,()=>config,()=>now),week:n=>{now=start+(n-1)*GAME_WEEK_MS;}};
}

test('whole-roster observations are immutable across resale and reproduce an estimate without repricing the year',t=>{
  const {book,config,week,sale,db}=pilot(t,Date.UTC(2027,0,1));
  assert.throws(()=>book.estimate('a'),/assessment/);
  const assessment={mint:'a',ability:180,reference:'mint-record-a'};
  assert.deepEqual(book.assess(assessment),book.assess(assessment));
  assert.throws(()=>book.assess({...assessment,ability:1000}),/already recorded/);
  assert.equal(book.estimate('a').estimate.annualBB,4440);
  const read=(mint,ability)=>({mint,ability});
  for (let index=1;index<=9;index++) {
    week(index);
    const input={week:index,readings:[read('a',index*100),read('b',250)]};
    assert.throws(()=>book.capture({...input,week:index-1}),/current absolute/);
    assert.throws(()=>book.capture({...input,readings:[read('a',100),read('a',100)]}),/every registered/);
    assert.deepEqual(book.capture(input),book.capture(input));
    assert.throws(()=>book.capture({...input,readings:[read('a',index*100),read('b',999)]}),/different ability/);
    if (index===4) sale('a','resale','eastport',3);
  }
  const {current,estimate}=book.estimate('a');
  assert.deepEqual(current,{year:1,lockedAnnualBB:9000});
  assert.equal(estimate.year,2);
  assert.deepEqual(estimate.readings.map(r=>r.week),[2,3,4,5,6,7,8,9]);
  assert.equal(estimate.median,550);
  assert.equal(estimate.annualBB,12000);
  assert.equal(estimate.mintAssessment,null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM wage_weekly_ability').get().n,18);
  config.sponsor='different';
  assert.throws(()=>book.estimate('a'),/bindings/);
});

test('only evidence recorded by the wage statement cutoff contributes to its estimate',t=>{
  const epoch=Date.UTC(2027,0,1);
  const {book,week}=pilot(t,epoch);
  week(2);
  const cutoff=epoch+GAME_WEEK_MS;
  book.assess({mint:'a',ability:180,reference:'verified'});
  const quote=at=>book.clubEstimates('northbank',at)[0].nextAnnualBB;
  assert.equal(quote(cutoff-1),null);
  assert.equal(quote(cutoff),4440);
  week(2.5);
  book.capture({week:2,readings:[{mint:'a',ability:500},{mint:'b',ability:250}]});
  assert.equal(quote(cutoff+1000),4440);
  assert.equal(quote(cutoff+GAME_WEEK_MS/2),10000);
});

test('a late rollover uses only prior-year evidence, preserves legacy rates and feeds the payroll calendar',t=>{
  const epoch=Date.UTC(2027,0,1),{db,book,week,config,sale}=pilot(t,epoch);
  const payroll=loanWages(db);
  const year2={mint:'a',year:2};
  assert.equal(book.lock({mint:'a',year:1}).evidence,null);
  assert.throws(()=>book.lock({...year2,year:3}),/current or next/);
  assert.throws(()=>book.lock(year2),/eligible wage evidence/);
  for (let n=44;n<=52;n++) {
    week(n);
    book.capture({week:n,readings:[{mint:'a',ability:250+(n-44)*50},{mint:'b',ability:500}]});
  }
  week(53); // first instant of year two
  book.capture({week:53,readings:[{mint:'a',ability:1000},{mint:'b',ability:0}]});
  assert.throws(()=>book.lock({...year2,annualBB:40000}),/differs/);
  assert.throws(()=>book.evidence(year2),/No published/);
  db.exec("CREATE TRIGGER interrupt_proof BEFORE INSERT ON player_wage_proofs BEGIN SELECT RAISE(ABORT,'interrupted'); END");
  assert.throws(()=>book.lock(year2),/interrupted/);
  assert.throws(()=>book.evidence(year2),/No published/);
  db.exec('DROP TRIGGER interrupt_proof');
  const locked=book.lock(year2),proof=locked.evidence;
  assert.equal(locked.startAt,epoch+52*GAME_WEEK_MS);
  assert.equal(proof.cutoffAt,locked.startAt-1);
  assert.deepEqual(proof.readings.map(r=>r.week),[45,46,47,48,49,50,51,52]);
  assert.ok(proof.readings.every(r=>r.recordedAt<=proof.cutoffAt));
  assert.equal(proof.median,475);
  assert.equal(locked.annualBB,9500);
  assert.deepEqual([proof.rule,proof.source,proof.anchors.at(-1).annualBB],['pilot-eight-week-v1','rollover',40000]);
  const term={mint:'a',ownershipReference:'first',parent:'northbank',borrower:'eastport',
    startAt:locked.startAt,endAt:locked.startAt+52*GAME_WEEK_MS,parentWageBps:0,borrowerWageBps:10000};
  assert.equal(payroll.report(term,true,term.endAt).clubs.find(c=>c.club==='eastport').wholeBB,'9500');
  week(54);sale('a','next-owner','eastport',3);
  assert.deepEqual(book.lock(year2),locked);
  assert.throws(()=>book.lock({...year2,annualBB:10000}),/locked/);
  week(105);
  assert.deepEqual(book.lock(year2),locked); // historical recovery after another rollover
  config.bbMint='other';
  assert.throws(()=>book.evidence(year2),/registered player/);
});

test('initial mint evidence sets the opening rate and a later advance lock survives further development',t=>{
  const epoch=Date.UTC(2027,0,1),{book,week}=pilot(t,epoch);
  const mint='b';book.assess({mint,ability:180,reference:'verified-initial'});
  const initial=book.lock({mint,year:1});
  assert.equal(initial.annualBB,4440);
  assert.equal(initial.evidence.source,'initial mint assessment');
  assert.equal(initial.evidence.mintAssessment.reference,'verified-initial');
  week(49);
  book.capture({week:49,readings:[{mint:'a',ability:250},{mint,ability:500}]});
  const advance=book.lock({mint,year:2});
  assert.equal(advance.evidence.source,'advance publication');
  assert.equal(advance.annualBB,10000);
  week(50);
  book.capture({week:50,readings:[{mint:'a',ability:250},{mint,ability:1000}]});
  assert.equal(book.estimate(mint).nextLockedAnnualBB,10000);
  assert.equal(book.estimate(mint).estimate,null);
  assert.equal(book.clubEstimates('eastport',advance.evidence.publishedAt-1)[0].nextLockedAnnualBB,null);
  week(53);
  assert.equal(book.estimate(mint).current.lockedAnnualBB,10000);
  assert.deepEqual(book.evidence({mint,year:2}),advance);
});

test('post-rollover assessments cannot reclassify an established player as a new registration',t=>{
  const {book,week}=pilot(t,Date.UTC(2027,0,1));
  week(53);
  const request={mint:'b',year:2};
  book.assess({mint:'b',ability:1000,reference:'late-record'});
  assert.throws(()=>book.lock(request),/eligible wage evidence/);
  assert.throws(()=>book.evidence(request),/No published/);
  assert.throws(()=>book.lock({...request,cutoffAt:0}),/expected whole-BB/);
});

test('automatic samples recover in order from verified history and preserve the time the worker recorded them',t=>{
  const epoch=Date.UTC(2027,0,1),{book,week,file,db,config}=pilot(t,epoch);
  book.capture({week:1,readings:[{mint:'a',ability:300},{mint:'b',ability:200}]});
  week(4.5);
  book.capture({week:4,readings:[{mint:'a',ability:325},{mint:'b',ability:175}]});
  week(18);
  const inspect=()=>db.prepare('SELECT w.week,w.ability,s.reference FROM wage_weekly_ability w LEFT JOIN wage_sample_sources s USING(mint,week) WHERE w.mint=? ORDER BY w.week').all('a');
  db.exec("CREATE TRIGGER fail_source BEFORE INSERT ON wage_sample_sources BEGIN SELECT RAISE(ABORT,'source interrupted'); END");
  assert.throws(()=>book.captureDue(),/source interrupted/);
  assert.equal(inspect().length,2);
  assert.equal(db.prepare('SELECT count(*) AS n FROM wage_capture_progress').get().n,0);
  db.exec('DROP TRIGGER fail_source');
  assert.equal(book.captureDue().written,12); // two existing imports per player in weeks 1–8
  assert.throws(()=>book.lock({mint:'a',year:2}),/due weekly/);
  const peer=new DatabaseSync(file);
  try {
    const reopened=wageObservations(peer,()=>config,()=>epoch+17*GAME_WEEK_MS);
    assert.equal(reopened.captureDue().written,16);
    assert.equal(book.captureDue().written,4);
    assert.equal(reopened.captureDue().written,0);
  } finally {peer.close();}
  assert.deepEqual(inspect().slice(0,5).map(r=>[r.ability,r.reference]),[[300,null],[300,'1'],[300,'1'],[325,null],[325,'4']]);
  assert.equal(inspect().length,18);
  assert.equal(book.clubEstimates('northbank',epoch+16*GAME_WEEK_MS)[0].nextAnnualBB,6250);
  week(19);
  assert.throws(()=>book.capture({week:19,readings:[{mint:'a',ability:999},{mint:'b',ability:0}]}),/automatic weekly/);
  config.sponsor='wrong';
  assert.throws(()=>book.captureDue(),/bindings/);
  assert.equal(inspect().length,18);
});

test('sampling begins when a verified ability exists for each title, independent of missing peers',t=>{
  const {book,week,db}=pilot(t,Date.UTC(2027,0,1));
  week(2.5);book.assess({mint:'a',ability:0,reference:'first'});
  week(5);
  assert.deepEqual(book.captureDue(),{week:5,players:2,written:4,missing:1});
  week(5.5);book.assess({mint:'b',ability:1000,reference:'later'});
  assert.deepEqual(book.captureDue(),{week:5,players:2,written:1,missing:0});
  assert.deepEqual(db.prepare("SELECT week FROM wage_weekly_ability WHERE mint='b'").all().map(r=>r.week),[5]);
});

test('a late opening assessment cannot reset an established development history',t=>{
  const {book,week}=pilot(t,Date.UTC(2027,0,1));
  book.capture({week:1,readings:[{mint:'a',ability:320},{mint:'b',ability:200}]});
  week(2);
  book.assess({mint:'a',ability:180,reference:'archived-opening-assessment'});
  week(3);
  book.captureDue();
  const {readings}=book.lock({mint:'a',year:2}).evidence;
  assert.deepEqual(readings.map(r=>r.ability),[320,320,320]);
  assert.equal(readings[2].source,'verified weekly import');
});

test('a clock rollback within the same week cannot replace a newer observation with mint evidence',t=>{
  const start=Date.UTC(2027,0,1);
  const {db,config}=pilot(t,start);
  let now=start;
  const book=wageObservations(db,()=>config,()=>now);
  book.assess({mint:'a',ability:180,reference:'earlier-mint'});
  now+=500;
  book.capture({week:1,readings:[{mint:'a',ability:250},{mint:'b',ability:500}]});
  const year2={mint:'a',year:2};
  now--;
  assert.equal(book.clubEstimates('northbank',now)[0].nextAnnualBB,4440);
  assert.throws(()=>book.estimate('a'),/clock/i);
  assert.throws(()=>book.lock(year2),/clock/i);
  assert.throws(()=>book.evidence(year2),/No published/);
  now++;
  assert.equal(book.estimate('a').estimate.annualBB,5000);
  const locked=book.lock(year2);
  assert.equal(locked.annualBB,5000);
  now--;
  assert.deepEqual(book.lock(year2),locked);
});

test('private operator CLI persists assessment and batch and recovers concurrent publication after restart',async t=>{
  const {config,dir}=pilot(t,Date.now()-1000);
  const settings=join(dir,'operator.json'),input=join(dir,'input.json');
  writeFileSync(settings,JSON.stringify(config));
  const script=fileURLToPath(new URL('../scripts/observe-wages.mjs',import.meta.url));
  const run=(action,arg)=>JSON.parse(execFileSync(process.execPath,[script,action,settings,arg],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']}));
  writeFileSync(input,JSON.stringify({mint:'a',ability:180,reference:'operator-mint-record'}));
  run('assess',input);
  assert.equal(run('estimate','a').estimate.annualBB,4440);
  writeFileSync(input,JSON.stringify({week:1,readings:[{mint:'a',ability:250},{mint:'b',ability:500}]}));
  assert.deepEqual(run('capture',input),{week:1,players:2});
  const result=run('estimate','a');
  assert.equal(result.current.lockedAnnualBB,9000);
  assert.equal(result.estimate.annualBB,5000);
  assert.deepEqual(result.estimate.readings.map(({week,ability})=>({week,ability})),[{week:1,ability:250}]);
  const publish=fileURLToPath(new URL('../scripts/publish-wage-rate.mjs',import.meta.url));
  writeFileSync(input,JSON.stringify({mint:'a',year:2}));
  const command=()=>promisify(execFile)(process.execPath,[publish,settings,input],{encoding:'utf8'});
  const [left,right]=await Promise.all([command(),command()]);
  assert.deepEqual(JSON.parse(left.stdout),JSON.parse(right.stdout));
  assert.deepEqual(run('evidence',input),JSON.parse(left.stdout));
  assert.equal(run('estimate','a').nextLockedAnnualBB,5000);
});

test('two private capture workers commit exactly one sample and source per registered title',async t=>{
  const {book,db,config,dir}=pilot(t,Date.now()-1000);
  for (const mint of ['a','b']) book.assess({mint,ability:250,reference:'mint-'+mint});
  const settings=join(dir,'operator.json');
  writeFileSync(settings,JSON.stringify(config));
  const script=fileURLToPath(new URL('../scripts/observe-wages.mjs',import.meta.url));
  const due=()=>promisify(execFile)(process.execPath,[script,'due',settings],{encoding:'utf8'});
  const passes=await Promise.all([due(),due()]);
  assert.deepEqual(passes.map(p=>JSON.parse(p.stdout).written).sort(),[0,2]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM wage_weekly_ability').get().n,2);
  assert.equal(db.prepare('SELECT count(*) AS n FROM wage_sample_sources').get().n,2);
});
