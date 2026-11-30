import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/local-store.js';
import { GAME_YEAR_MS } from '../src/world-clock.js';
import { intakeReports,planSupply } from '../src/intake-supply.js';

const mix=(GK,DF,MF,FW)=>({GK,DF,MF,FW});
test('replacement places conserve the playing pool and consume existing stock before new titles',()=>{
  let seed=2146;
  const next=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return Math.floor(n*seed/4294967296);};
  const positions=['GK','DF','MF','FW'];
  for (let year=1;year<=52;year++) {
    const retirees=Array.from({length:80},()=>positions[next(4)]);
    const n=next(101);
    const stock=Array.from({length:n},(_,i)=>({position:retirees[i%80]}));
    const p=planSupply(retirees,stock,null,mix(1,2,2,1));
    assert.equal(p.newReplacements,Math.max(0,80-n));
    assert.equal(p.retirements,80);
    assert.equal(p.expansionPlaces,6);
    for (const r of p.rows) {
      assert.equal(r.replacement,r.fromStock+r.newReplacements);
      assert.equal(r.expansion,r.expansionStock+r.newExpansion);
      assert.ok(r.held>=r.fromStock+r.expansionStock);
    }
  }
  assert.throws(()=>planSupply(['GK'],[{position:'FW'}]),/adjust/i);
  assert.equal(planSupply(['GK'],[{position:'FW'}],mix(0,0,0,1)).newReplacements,0);
  assert.throws(()=>planSupply([],[],mix(1,0,0,0)),/equal/);
  assert.throws(()=>planSupply([],[],mix(0,-1,1,0)),/whole/);
});

test('publication freezes verified retirements, inventory and expansion once before rankings',t=>{
  const dir=mkdtempSync(join(tmpdir(),'intake-supply-')),file=join(dir,'sport.sqlite'),sales=join(dir,'sales.sqlite');
  const epoch=1700000000000;let now=epoch+GAME_YEAR_MS;
  const store=openStore(file,()=>now);store.worldStart(epoch);
  const db=new DatabaseSync(file),another=new DatabaseSync(file);
  for (const connection of [db,another]) connection.prepare('ATTACH DATABASE ? AS sales').run(sales);
  t.after(()=>{another.close();db.close();store.close();rmSync(dir,{recursive:true,force:true});});
  db.exec(`CREATE TABLE sales.grant_market(id INTEGER,genesis TEXT); INSERT INTO sales.grant_market VALUES(1,'pilot');
    CREATE TABLE sales.treasury_youth_places(mint TEXT,register TEXT);
    CREATE TABLE sales.purchase_grants(mint TEXT,owner TEXT); INSERT INTO sales.purchase_grants VALUES('sold','buyer');
    CREATE TABLE sales.grant_sales(mint TEXT,receipt TEXT); INSERT INTO sales.grant_sales VALUES('pending',NULL);`);
  const office=intakeReports(db,()=>now),peer=intakeReports(another,()=>now);
  db.prepare('INSERT INTO sales.treasury_youth_places VALUES(?,?)').run('allocated',file);
  const titles=new Map();
  for (const [id,mint,pos,kind] of [['northbank-1','a','GK','tradeable'],['northbank-9','b','FW','tradeable'],
    ['eastport-1','c','GK','club-bound']]) {
    titles.set(mint,{position:pos,kind});
    db.prepare('INSERT INTO sporting_players VALUES(?,?,?,?,?)').run(id,mint,'pilot','bb','sponsor');
    db.prepare('INSERT INTO career_enrolments VALUES(?,1,39,?)').run(mint,Number(pos==='GK'));
  }
  const snapshot={genesis:'pilot',treasury:'treasury',titles,slot:123,
    stock:['free','allocated','pending','sold','a'].map(mint=>({mint,position:'GK'}))};
  const input={opensAt:now+10000,throughYear:1,expansion:{approval:'division-2',mix:mix(0,1,0,0)}};
  assert.equal(store.intake.next(),null);
  assert.throws(()=>office.publish(input,snapshot),/outstanding/);
  for (const mint of titles.keys())
    db.prepare('INSERT INTO career_year_ends VALUES(?,1,39,100,1,?)').run(mint,JSON.stringify({qualifies:false}));
  assert.throws(()=>office.publish({...input,throughYear:2},snapshot),/year-end/);
  assert.throws(()=>office.publish(input,{...snapshot,titles:new Map()}),/catalogue/);
  const p=office.publish(input,snapshot);
  assert.deepEqual([p.retirements,p.availableStock,p.newReplacements,p.expansionPlaces],[2,1,1,1]);
  assert.deepEqual(store.intake.next(),p);
  const copyFile=join(dir,'other.sqlite'),copyStore=openStore(copyFile,()=>now),copy=new DatabaseSync(copyFile);
  try {
    copyStore.worldStart(epoch);
    copy.prepare('ATTACH DATABASE ? AS sales').run(sales);
    db.exec("DELETE FROM sales.treasury_youth_places WHERE mint='allocated'");
    assert.throws(()=>intakeReports(copy,()=>now).publish(input,snapshot),/different supply register/);
  } finally {copy.close();copyStore.close();}
  db.prepare('INSERT INTO sales.treasury_youth_places VALUES(?,?)').run('allocated',file);
  assert.deepEqual(peer.publish(input,{...snapshot,slot:456,stock:[]}),p);
  assert.throws(()=>peer.publish({...input,replacementMix:mix(2,0,0,0)},snapshot),/already published/);
  const next={...input,opensAt:input.opensAt+10000};
  assert.throws(()=>peer.publish(next,snapshot),/UNIQUE/);
  const empty=peer.publish({...next,expansion:null},snapshot);
  assert.deepEqual([empty.retirements,empty.availableStock,empty.expansionPlaces],[0,0,0]);
  assert.deepEqual(store.intake.next(),p);
  now=input.opensAt+1;
  assert.deepEqual(store.intake.next(),empty);
  assert.deepEqual(peer.publish(input,snapshot),p);
  assert.throws(()=>peer.publish({...next,opensAt:now},snapshot),/before rankings/);
});
