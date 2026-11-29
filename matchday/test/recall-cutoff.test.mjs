import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Keypair } from '@solana/web3.js';
import { recallCutoffs } from '../src/recall-cutoff.js';
import { cutoffPayments } from '../src/cutoff-payments.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';

test('cutoffs pin the finalized block once across requests, concurrent captures and restart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'recall-cutoff-'));
  const filename=join(dir,'loans.sqlite');
  let db=new DatabaseSync(filename);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  db.exec(`CREATE TABLE loan_agreements(id TEXT PRIMARY KEY,terms TEXT,endAt INTEGER);
    CREATE TABLE loan_recall_requests(agreement TEXT PRIMARY KEY,signature TEXT,ownershipSlot INTEGER,requestedAt INTEGER)`);
  const settings={genesis:'local',bbMint:'bb',sponsor:'sponsor'};
  let now=1000,slot=40,genesis='local',block=null;
  function add(id,endAt=10000) {
    db.prepare('INSERT INTO loan_agreements VALUES(?,?,?)').run(id,JSON.stringify(settings),endAt);
    db.prepare('INSERT INTO loan_recall_requests VALUES(?,?,?,?)').run(id,id+'-signed',39,now);
  }
  const reads=[];
  const rpc={getGenesisHash:async()=>genesis,getSlot:async config=>{reads.push(config);return slot;},
    getBlock:async(s,config)=>{assert.equal(s,slot);assert.equal(config.commitment,'finalized');return block;}};
  function open() {
    return recallCutoffs(db,rpc,()=>settings,()=>now,fn=>{
      db.exec('BEGIN IMMEDIATE');
      try {const result=fn();db.exec('COMMIT');return result;}
      catch(err) {db.exec('ROLLBACK');throw err;}
    });
  }
  let cutoffs=open();
  add('expired',now);add('first');add('second');
  genesis='other';
  await assert.rejects(cutoffs.capture(),/registered market/);
  genesis='local';slot=38;
  await assert.rejects(cutoffs.capture(),/current finalized slot/);
  slot=40;
  await assert.rejects(cutoffs.capture(),/block header/);
  block={blockTime:1,blockhash:Keypair.generate().publicKey.toBase58()};
  const capture=cutoffs.capture();
  add('next'); // Same clock tick, but requested after this cutoff began.
  const result=await capture;
  assert.equal(result.captured,2);
  assert.deepEqual(reads.at(-1),{commitment:'finalized',minContextSlot:39});
  assert.deepEqual(cutoffs.get('first','first-signed'),cutoffs.get('second','second-signed'));
  assert.equal(cutoffs.get('next','next-signed'),undefined);
  assert.equal(cutoffs.get('expired','expired-signed'),undefined);
  const first=cutoffs.get('first','first-signed');
  db.close();db=new DatabaseSync(filename);cutoffs=open();
  block={...block,blockhash:Keypair.generate().publicKey.toBase58()};
  await assert.rejects(cutoffs.capture(),/Conflicting finalized checkpoint/);
  slot++;now++;
  assert.deepEqual((await Promise.all([cutoffs.capture(),cutoffs.capture()])).map(r=>r.captured).sort(),[0,1]);
  assert.deepEqual(cutoffs.get('first','first-signed'),first);
  assert.equal(cutoffs.get('next','next-signed').slot,41);
  assert.deepEqual(await cutoffs.capture(),{captured:0});
  add('ends-during-capture',now+1);
  const ending=cutoffs.capture();
  now++;
  assert.deepEqual(await ending,{captured:0});
});

test('payment discovery requires complete finalized history and the recorded market and block',async()=>{
  const terms={genesis:'pilot',mint:String(Keypair.generate().publicKey),payroll:String(Keypair.generate().publicKey)};
  const checkpoint={genesis:'pilot',slot:25,blockhash:'block',blockTime:1};
  let floor=5,genesis='pilot',hash='block',missing=true,includeCreation=true;
  const init={slot:7,meta:{err:null},transaction:{signatures:['mint-init'],message:{instructions:[
    {programId:TOKEN_PROGRAM_ID,parsed:{type:'initializeMint2',info:{mint:terms.mint}}}]}}};
  const pages=[];
  const rpc={getGenesisHash:async()=>genesis,getFirstAvailableBlock:async()=>floor,
    getBlock:async()=>({blockhash:hash,blockTime:1}),getParsedTransaction:async sig=>sig==='mint-init'?init:missing?null:
      {slot:24,meta:{err:null},transaction:{signatures:[sig],message:{instructions:[],accountKeys:[]}}},
    getSignaturesForAddress:async(key,{before,minContextSlot},level)=>{
      assert.equal(String(key),terms.mint);assert.equal(minContextSlot,25);assert.equal(level,'finalized');
      pages.push(before);
      if (before==='other' && includeCreation) return [{slot:7,signature:'mint-init'}];
      return before?[]:[{slot:26,signature:'later'},{slot:24,signature:'other'}];
    }};
  const scan=anchor=>cutoffPayments(rpc,terms,checkpoint,anchor);
  await assert.rejects(scan('bad'),/mint creation/);
  await assert.rejects(scan('mint-init'),/Missing finalized payroll history/);
  missing=false;pages.length=0;
  assert.deepEqual(await scan('mint-init'),[]);
  assert.deepEqual(pages,[undefined,'other','mint-init']);
  assert.deepEqual(await scan(),[]);
  includeCreation=false;
  await assert.rejects(scan('mint-init'),/Restore finalized address history/);
  await assert.rejects(scan(),/Restore finalized address history/);
  floor=8;
  await assert.rejects(scan('mint-init'),/Restore payroll history/);
  hash='other';
  await assert.rejects(scan(),/recorded finalized cutoff/);
  genesis='other';
  await assert.rejects(scan(),/different payroll network/);
});
