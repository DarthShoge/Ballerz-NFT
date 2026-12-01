import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Keypair } from '@solana/web3.js';
import { openStore } from '../src/local-store.js';
import { openGrantLedger } from '../src/grant-ledger.js';
import { GAME_YEAR_MS } from '../src/world-clock.js';

test('the publication CLI waits when a peer holds the sporting schema at startup',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'supply-lock-')),sporting=join(dir,'sport.sqlite'),ledger=join(dir,'sale.sqlite');
  const genesis='pilot',treasury=Keypair.generate().publicKey,now=Date.now();
  const store=openStore(sporting);store.worldStart(now-2*GAME_YEAR_MS);store.close();
  openGrantLedger(ledger,{genesis,treasury,controlGroups:new Map()}).close();
  const locker=new DatabaseSync(sporting);
  locker.exec('PRAGMA journal_mode=DELETE; BEGIN EXCLUSIVE');
  let timer,released=false;
  const rpc=createServer(async(req,res)=>{
    const bytes=[];for await (const part of req) bytes.push(part);
    const {id,method}=JSON.parse(Buffer.concat(bytes));
    const inventory=method==='getTokenAccountsByOwner';
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({id,jsonrpc:'2.0',result:inventory?{context:{slot:10},value:[]}:genesis}));
    if (inventory) timer=setTimeout(()=>{locker.exec('COMMIT');released=true;},600);
  });
  try {
    rpc.listen(0,'127.0.0.1');await once(rpc,'listening');
    const operator=join(dir,'operator.json'),input=join(dir,'opening.json');
    writeFileSync(join(dir,'catalogue.json'),'[]');
    writeFileSync(operator,JSON.stringify({ledger,validatorGenesis:genesis,youthIntake:{sporting,treasuryWallet:String(treasury),catalogue:'catalogue.json'}}));
    writeFileSync(input,JSON.stringify({opensAt:now+60000,throughYear:1}));
    const script=fileURLToPath(new URL('../scripts/publish-intake.mjs',import.meta.url));
    const result=await promisify(execFile)(process.execPath,[script,operator,input],{
      env:{...process.env,BALLERZ_DEVNET_RPC:'http://127.0.0.1:'+rpc.address().port}});
    assert.ok(released);assert.equal(JSON.parse(result.stdout).retirements,0);
  } finally {
    clearTimeout(timer);
    await new Promise(resolve=>rpc.close(resolve));
    locker.close();rmSync(dir,{recursive:true,force:true});
  }
});
