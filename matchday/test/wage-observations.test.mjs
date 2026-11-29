import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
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
  loanWages(db).publish(config,{mint:'a',year:1,annualBB:9000});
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

test('private operator CLI persists assessment and batch and reads the locked wage separately',t=>{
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
  assert.deepEqual(result.estimate.readings,[{week:1,ability:250}]);
});
