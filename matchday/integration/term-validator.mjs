import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {randomInt} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {Connection,Transaction,sendAndConfirmTransaction} from '@solana/web3.js';
import {getAssociatedTokenAddressSync as ata} from '@solana/spl-token';
import {termWorld} from './term-world.mjs';
import {DAY,decodeTerm} from '../src/paid-term.js';

// Seed accounts by executing the same source in LiteSVM in the past. No time
// override, secret test instruction or shortened deadline in the binary.
test('Agave finalizes renewal, expiry and draw once across a worker restart',{timeout:135000},async t=>{
 const port=randomInt(32000,41000);
 const now=Math.floor(Date.now()/1000);
 const world=termWorld(now-7*DAY),{a,b,svm,send,time,title,league,caller,bb}=world;
 const renewal=title(),lapse=title(),pool=title();
 for(const row of [renewal,lapse,pool])row.quote();
 send(renewal.ix('approve',{amount:5600}),[a]);
 time(pool.end);send(pool.ix('settle'));send(pool.claim(a),[a]);send(pool.claim(b),[b]);
 const dir=mkdtempSync(join(tmpdir(),'ballerz-contract-'));
 const args=['--ledger',join(dir,'chain'),'--bind-address','127.0.0.1','--rpc-port',String(port),
  '--faucet-port',String(port+2),'--gossip-port',String(port+3),'--dynamic-port-range',(port+4)+'-'+(port+45),'--quiet'];
 for(const [id,path] of world.programs)args.push('--bpf-program',String(id),id===world.program?process.env.PAID_DEPLOY??path:path);
 for(const [id,pk] of world.touched){
  const account=svm.getAccount(pk);if(!account)continue;
  const file=join(dir,id+'.json');
  writeFileSync(file,JSON.stringify({pubkey:id,account:{owner:String(account.owner),executable:false,rentEpoch:0,
    lamports:Number(account.lamports),data:[Buffer.from(account.data).toString('base64'),'base64']}}));
  args.push('--account',id,file);
 }
 const validator=spawn(process.env.SOLANA_TEST_VALIDATOR,args,{stdio:['ignore','ignore','inherit']});
 const stopped=once(validator,'close');stopped.catch(()=>{});
 const rpc=new Connection('http://127.0.0.1:'+port,'finalized');
 t.after(async()=>{
  rpc._rpcWebSocket.setAutoReconnect(false);rpc._rpcWebSocket.close();
  validator.kill();await stopped.catch(()=>{});rmSync(dir,{recursive:true,force:true});
 });
 for(let i=0;;i++){
  assert.ok(validator.exitCode===null && i<120,'Agave startup');
  try {if(await rpc.getSlot()>=2)break;}catch{}
  await delay(500);
 }
 const actions=[renewal.ix('settle'),lapse.ix('settle'),pool.ix('draw',{seed:pool.seed,mask:3})];
 const signers=[caller,league];
 const receipts=await Promise.all(actions.map(ix=>sendAndConfirmTransaction(rpc,new Transaction().add(ix),signers)));
 const restart=new Connection(rpc.rpcEndpoint,'finalized');
 for(const v of (await restart.getSignatureStatuses(receipts,{searchTransactionHistory:true})).value){
  assert.equal(v.err,null);assert.equal(v.confirmationStatus,'finalized');
 }
 const read=async row=>decodeTerm((await restart.getAccountInfo(row.api.term)).data);
 const balance=async address=>Number((await restart.getTokenAccountBalance(address)).value.amount);
 assert.equal((await read(renewal)).end,renewal.end+52*DAY);
 assert.equal((await read(lapse)).mode,'open');
 assert.equal(await balance(lapse.api.pool),1);
 assert.equal(await balance(pool.api.vault),1);assert.equal(await balance(pool.api.pool),0);
 assert.equal(await balance(pool.api.reserve),10400);
 assert.equal(await balance(ata(bb,a.publicKey))+await balance(ata(bb,b.publicKey)),189600);
 for(const ix of actions){
  const tx=new Transaction({recentBlockhash:(await rpc.getLatestBlockhash()).blockhash,feePayer:caller.publicKey}).add(ix);
  tx.sign(...signers);
  await assert.rejects(rpc.sendRawTransaction(tx.serialize()),/simulation failed/i);
 }
});
