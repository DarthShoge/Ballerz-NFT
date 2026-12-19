import test from 'node:test';
import assert from 'node:assert/strict';
import {linkSync,mkdtempSync,mkdirSync,readdirSync,rmSync,readFileSync,writeFileSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {Keypair} from '@solana/web3.js';
import {openStore} from '../src/local-store.js';
import {coastRecovery} from '../src/coast-recovery.js';

function setup(t){
  const root=mkdtempSync(join(tmpdir(),'coast-recovery-'));
  const original=join(root,'recruitment.sqlite'),dest=join(root,'recovery');
  const store=openStore(original);
  const payer=Keypair.generate(),wallet=String(Keypair.generate().publicKey);
  const signer=String(payer.publicKey);
  store.division({wallet,recruitment:true,payer});
  const db=new DatabaseSync(original);
  const season=JSON.parse(db.prepare('SELECT doc FROM division_save').get().doc).season;
  let stamp=Date.UTC(2027,0,3,12);
  const clock=()=>stamp;
  const copy=coastRecovery(root,wallet,signer,clock);
  const path=()=>join(dest,season+'-'+new Date(stamp).getUTCDay()+'.sqlite');
  t.after(async()=>{
    await copy.close();
    db.close();store.close();
    rmSync(root,{recursive:true,force:true});
  });
  return {root,db,dest,copy,clock,path,wallet,signer,advance:ms=>{stamp+=ms;}};
}
function snapshot(path){
  const db=new DatabaseSync(path,{readOnly:true});
  try{return db.prepare('SELECT * FROM division_receipts ORDER BY round').all();}
  finally{db.close();}
}
test('a standalone snapshot includes committed WAL writes, never a neighbouring signer file or partial change',async t=>{
  const {root,db,dest,copy,path,clock,advance}=setup(t);
  writeFileSync(join(root,'payer.json'),'sentinel-only');
  const key='receipt';
  db.prepare('UPDATE division_receipts SET signature=?').run(key);
  db.exec('BEGIN IMMEDIATE; UPDATE division_receipts SET slot=5;');
  try{
    assert.equal(copy.status().state,'pending');
    const pending=copy.tick();
    assert.equal(copy.tick(),pending);
    await pending;
    assert.deepEqual(copy.status(),{at:clock(),round:0,state:'verified'});
    assert.equal(snapshot(path())[0].slot,null);
    assert.equal(snapshot(path())[0].signature,key);
  }finally{db.exec('ROLLBACK');}
  advance(60000);
  db.exec('UPDATE division_receipts SET slot=99;');
  await copy.tick();
  assert.equal(snapshot(path())[0].slot,99);
  assert.ok(!readFileSync(path()).includes('sentinel-only'));
  for(let i=0;i<8;i++){
    advance(86400000);
    await copy.tick();
    assert.equal(copy.status().at,clock());
    assert.equal(snapshot(path())[0].slot,99);
  }
  assert.equal(readdirSync(dest).length,7);
  assert.equal(readFileSync(join(root,'payer.json'),'utf8'),'sentinel-only');
});
test('broken receipt links, altered identities and a rolled-back finality marker cannot replace verified history',async t=>{
  const {db,dest,copy,clock,path,root,wallet,advance}=setup(t);
  db.exec("UPDATE division_receipts SET signature='one',slot=42");
  await copy.tick();
  const first=copy.status(),old=readFileSync(path());
  advance(1000);
  const wrong=coastRecovery(root,wallet,'other',clock);
  try{await wrong.tick();assert.equal(wrong.status().state,'warning');}finally{await wrong.close();}
  const {payload}=snapshot(path())[0];
  db.exec("UPDATE division_receipts SET payload='{}'");
  await copy.tick();
  assert.equal(copy.status().state,'warning');
  assert.equal(copy.status().at,first.at);
  assert.deepEqual(readFileSync(path()),old);
  db.prepare('UPDATE division_receipts SET payload=?,slot=NULL').run(payload);
  await copy.tick();
  assert.equal(copy.status().state,'warning');
  assert.deepEqual(readFileSync(path()),old);
  assert.equal(readdirSync(dest).length,1);
  assert.equal(db.prepare('SELECT slot FROM division_receipts').get().slot,null);
  db.exec('UPDATE division_receipts SET slot=42;');
  await copy.tick();
  assert.equal(copy.status().state,'verified');
});
test('on restarting the next day a stale database cannot replace the verified chain',async t=>{
  const {db,dest,copy,path,root,wallet,signer,clock,advance}=setup(t);
  db.exec("UPDATE division_receipts SET signature='first',slot=110");
  await copy.tick();
  const prior=path(),bytes=readFileSync(prior);
  await copy.close();
  advance(86400000);
  db.exec('UPDATE division_receipts SET slot=NULL');
  const resumed=coastRecovery(root,wallet,signer,clock);
  try{
    await resumed.tick();
    assert.equal(resumed.status().state,'warning');
    assert.equal(readdirSync(dest).length,1);
    assert.deepEqual(readFileSync(prior),bytes);
    db.exec('UPDATE division_receipts SET slot=110');
    await resumed.tick();
    assert.equal(resumed.status().state,'verified');
    assert.equal(snapshot(path())[0].slot,110);
  }finally{await resumed.close();}
});
test('a missing copy is recreated even without another match, but links and unrelated files are preserved',async t=>{
  const {root,copy,advance,path,clock}=setup(t);
  await copy.tick();
  const at=clock();
  advance(60000);
  await copy.tick();
  assert.equal(copy.status().at,at);
  rmSync(path());
  await copy.tick();
  assert.equal(copy.status().at,clock());
  assert.equal(snapshot(path()).length,1);
  const other=join(root,'outside.sqlite');
  linkSync(path(),other);
  await copy.tick();
  assert.equal(copy.status().state,'warning');
  rmSync(path());
  writeFileSync(path(),'unrelated');
  await copy.tick();
  assert.equal(copy.status().state,'warning');
  assert.equal(readFileSync(path(),'utf8'),'unrelated');
  assert.equal(snapshot(other).length,1);
});
test('a blocked recovery directory cannot prevent live reads or redirect a copy outside the save',async t=>{
  const {root,db,dest,copy}=setup(t);
  const separate=join(root,'unrelated');
  mkdirSync(separate);
  symlinkSync(separate,dest,process.platform==='win32'?'junction':'dir');
  await copy.tick();
  assert.deepEqual(copy.status(),{state:'warning'});
  assert.deepEqual(readdirSync(separate),[]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM division_receipts').get().n,1);
});
