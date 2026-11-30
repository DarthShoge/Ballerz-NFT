import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openStore} from '../src/local-store.js';
import {retirementPilot, retirementRisk, serviceChecks} from '../src/retirement.js';
import {GAME_YEAR_MS as year} from '../src/world-clock.js';
import {buyerMessage} from '../public/buyer-message.js';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('published risk curves and both service thresholds include their exact boundaries',()=>{
  for (const [keeper,start] of [[false,32],[true,35]]) {
    assert.deepEqual(Array.from({length:9},(_,i)=>retirementRisk(start-1+i,keeper)),[0,5,10,20,35,55,75,100,100]);
  }
  const ms=2700*60000;
  assert.deepEqual(serviceChecks(5,60,3,ms),{qualifies:true,qualifiesWithMinutes:true});
  assert.deepEqual(serviceChecks(5,60,3,ms-1),{qualifies:true,qualifiesWithMinutes:false});
  for (const row of [[4,60,3,ms],[5,59,3,ms],[5,60,2,ms]])
    assert.deepEqual(serviceChecks(...row),{qualifies:false,qualifiesWithMinutes:false});
});

function world(t, initialAge) {
  const dir=mkdtempSync(join(tmpdir(),'retirement-')),file=join(dir,'sporting.sqlite');
  const epoch=1700000000000, mint='test-mint', id='northbank-7';
  let now=epoch, slot=0;
  const store=openStore(file,()=>now);
  store.worldStart(epoch);
  const db=new DatabaseSync(file),second=new DatabaseSync(file);
  t.after(()=>{second.close();db.close();store.close();rmSync(dir,{recursive:true,force:true});});
  const draws=[];
  const draw=()=>{assert.ok(draws.length,'unexpected retirement draw');return draws.shift();};
  const pilot=retirementPilot(db,()=>now,draw),peer=retirementPilot(second,()=>now,draw);
  function sale(buyer,at=now) {
    const reference='sale-'+ ++slot;
    store.registration.observe({mint,player:id,genesis:'test',bb:'BB',sponsor:'pilot',terms:{buyer:'wallet-'+slot},
      reference,seller:buyer==='northbank'?'eastport':'northbank',buyer});
    store.registration.finalize(reference,{slot,position:0,effectiveAt:at},()=>at);
    return reference;
  }
  const original=sale('northbank');
  pilot.enrol(mint,1,initialAge);
  function appearance(fixture,at,club,reference,minutes) {
    db.prepare('INSERT INTO fixtures VALUES(?,?,?)').run(fixture,1,JSON.stringify({
      schedule:{kickoffAt:at},registrations:{[id]:{reference}},result:{honours:['player of the match']}}));
    const insert=db.prepare('INSERT INTO league_role_time VALUES(?,?,?,?,?,?,?)');
    for (const role of ['winger','wide-forward']) insert.run(fixture,mint,at,club,'wideForward',role,minutes*30000);
  }
  return {epoch,mint,id,db,pilot,peer,sale,original,draws,appearance,at:time=>{now=time;}};
}

test('checks settle at the shared year boundary once per title and survive transfer, retry and delayed settlement',t=>{
  const w=world(t,34);
  w.pilot.enrol(w.mint,1,34);
  assert.throws(()=>w.pilot.enrol(w.mint,1,35),/immutable/);
  w.draws.push(20,34);
  w.at(w.epoch+year-1);
  assert.equal(w.pilot.settleDue(),0);
  const preview=w.pilot.player(w.id);
  assert.equal(preview.percent,20);
  assert.equal(preview.service.years,0);
  w.at(w.epoch+year);
  assert.equal(w.peer.player(w.id).status,'awaiting settlement');
  assert.equal(w.peer.settleDue(),1);
  assert.equal(w.pilot.settleDue(),0);
  assert.equal(w.pilot.player(w.id).percent,35);
  w.sale('eastport');
  w.at(w.epoch+2*year);
  w.sale('northbank'); // Exactly on the boundary, after the closing service period.
  w.at(w.epoch+4*year);
  assert.equal(w.pilot.settleDue(),1);
  assert.equal(w.peer.settleDue(),0);
  const outcome=w.peer.player(w.id);
  assert.deepEqual([outcome.status,outcome.year,outcome.age,outcome.service.club],['retired',2,35,'eastport']);
  assert.equal(w.db.prepare('SELECT count(*) AS n FROM career_year_ends').get().n,2);
  assert.equal(w.db.prepare('SELECT player FROM sporting_players WHERE mint=?').get(w.mint).player,w.id);
  assert.deepEqual(w.draws,[]);
  const report={loans:[],career:preview};
  assert.notEqual(buyerMessage(report,'buyer'),buyerMessage({...report,career:outcome},'buyer'));
});

test('actual minutes and distinct fixtures count for the current uninterrupted Team spell',t=>{
  const w=world(t,26);
  for (let i=0;i<60;i++) w.appearance('league-'+i,w.epoch+Math.floor(i/12)*year+1000+i,'northbank',w.original,45);
  w.appearance('borrower',w.epoch+year,'eastport',w.original,90);
  w.at(w.epoch+5*year-1);
  assert.equal(w.pilot.player(w.id).service.qualifies,false);
  w.at(w.epoch+5*year);
  assert.equal(w.pilot.settleDue(),5);
  assert.deepEqual(w.pilot.player(w.id).service,{club:'northbank',years:5,appearances:60,seasons:5,
    playedMs:2700*60000,qualifies:true,qualifiesWithMinutes:true});
  w.sale('northbank'); // New wallet, same Team.
  assert.equal(w.pilot.player(w.id).service.qualifies,true);
  w.sale('eastport');w.sale('northbank');
  assert.equal(w.pilot.player(w.id).service.appearances,0);
  w.appearance('locked-under-old-sale',w.epoch+5*year+1,'northbank',w.original,90);
  w.at(w.epoch+5*year+2);
  assert.equal(w.pilot.player(w.id).service.appearances,0);
  assert.deepEqual(JSON.parse(w.db.prepare("SELECT state FROM fixtures WHERE id='league-0'").get().state).result.honours,['player of the match']);
});

test('year-end waits for unresolved ownership and prior league results before drawing',t=>{
  const w=world(t,34);
  w.at(w.epoch+year);
  w.db.prepare("UPDATE sporting_sales SET status='pending' WHERE reference=?").run(w.original);
  assert.equal(w.pilot.settleDue(),0);
  w.db.prepare("UPDATE sporting_sales SET status='finalized' WHERE reference=?").run(w.original);
  const game={registrations:{[w.id]:{reference:w.original}},appearanceApproval:{competition:'league'},
    schedule:{competition:'league',kickoffAt:w.epoch+year-1}};
  w.db.prepare("INSERT INTO fixtures VALUES('last-game',1,?)").run(JSON.stringify(game));
  assert.equal(w.peer.settleDue(),0);
  w.db.prepare("UPDATE fixtures SET state=? WHERE id='last-game'").run(JSON.stringify({...game,result:{}}));
  w.draws.push(19);
  assert.equal(w.pilot.settleDue(),1);
  assert.equal(w.peer.player(w.id).status,'retired');
});

test('one qualifying retirement issues one regular club credit across retries and later title sales',t=>{
  const w=world(t,34);
  for (let i=0;i<60;i++) w.appearance('league-'+i,w.epoch+Math.floor(i/12)*year+i+1,'northbank',w.original,10);
  w.draws.push(99,99,99,99,0);
  w.at(w.epoch+5*year);
  assert.equal(w.peer.settleDue(),5);
  w.sale('eastport');
  w.at(w.epoch+9*year);
  assert.equal(w.pilot.settleDue(),0);
  const rows=w.db.prepare('SELECT mint,club,earnedYear FROM regular_youth_credits').all();
  assert.deepEqual(rows.map(r=>({...r})),[{mint:w.mint,club:'northbank',earnedYear:5}]);
});

test('five-year workload comparison measures backup keepers separately',()=>{
  const command=fileURLToPath(new URL('../scripts/compare-retirement-service.mjs',import.meta.url));
  const rows=execFileSync(process.execPath,[command],{encoding:'utf8'}).trim().split(/\r?\n/).map(line=>JSON.parse(line));
  assert.deepEqual(rows.map(r=>[r.role,r.scenarios,r.base,r.withMinutes]),[
    ['winger',36,24,18],['starting keeper',36,36,36],['backup keeper',36,12,7]]);
});
