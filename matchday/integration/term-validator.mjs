import {leagueJourney} from './league-validator.mjs';
import {founderJourney} from './founder-validator.mjs';
import {treasuryJourney} from './treasury-validator.mjs';
import {clubWorld} from './club-world.mjs';
import {decodeClub,clubMetadata} from '../src/club-vault.js';
import {Keypair,PublicKey} from '@solana/web3.js';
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

// Choose ports before native runtime execution. Validator tests run sequentially.
const ports=[randomInt(32000,36400),randomInt(36600,41000),randomInt(41300,45400),randomInt(45500,48000),randomInt(48100,49900)];

// Seed accounts by executing the same source in LiteSVM in the past. No time
// override, secret test instruction or shortened deadline in the binary.
test('Agave finalizes renewal, expiry and draw once across a worker restart',{timeout:135000},async t=>{
 const now=Math.floor(Date.now()/1000);
 const world=termWorld(now-7*DAY),{a,b,svm,send,time,title,league,caller,bb}=world;
 const renewal=title(),lapse=title(),pool=title();
 for(const row of [renewal,lapse,pool])row.quote();
 send(renewal.ix('approve',{amount:5600}),[a]);
 time(pool.end);send(pool.ix('settle'));send(pool.claim(a),[a]);send(pool.claim(b),[b]);
 const rpc=await validatorFor(t,world);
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

async function validatorFor(t,world){
 const {svm}=world;
 const port=ports.shift();
 const dir=mkdtempSync(join(tmpdir(),'ballerz-contract-'));
 const args=['--ledger',join(dir,'chain'),'--bind-address','127.0.0.1','--rpc-port',String(port),
  '--faucet-port',String(port+2),'--gossip-port',String(port+3),'--dynamic-port-range',(port+4)+'-'+(port+45),'--quiet'];
 for(const [id,path] of world.programs)args.push('--bpf-program',String(id),id===world.program?process.env.PAID_DEPLOY??path:id===world.cfg?.program?process.env.CLUB_DEPLOY:path);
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
 return rpc;
}

test('Agave confirms fee-free club entry, metadata, pending-deal cancellation and recovered custody',{timeout:150000},async t=>{
 const world=clubWorld(Math.floor(Date.now()/1000)-4*DAY);
 const {a,b,league,guardian,next,seller,buyer,list,buy,send,mint}=world;
 send(seller.ix('guardian',a,{wallet:guardian.publicKey}),[a]);
 send(list(),[a]);
 const stale=buy();
 send(seller.ix('recover',guardian,{wallet:next.publicKey}),[guardian]);
 const rpc=await validatorFor(t,world);
 const newcomer=Keypair.generate(),newClub=world.club(newcomer,'riverside',undefined,false);
 const fresh=()=>new Connection(rpc.rpcEndpoint,'finalized');
 const read=async club=>decodeClub((await fresh().getAccountInfo(club.address)).data);
 const balance=async addr=>Number((await fresh().getTokenAccountBalance(addr)).value.amount);
 const settle=async (ops,key)=>{
   const tx=new Transaction().add(...[ops].flat());
   const signature=await sendAndConfirmTransaction(rpc,tx,[league,key],{commitment:'finalized'});
   const result=await fresh().getTransaction(signature,{commitment:'finalized',maxSupportedTransactionVersion:0});
   assert.equal(result.meta.err,null);
   assert(result.meta.preBalances[0]-result.meta.postBalances[0]>=result.meta.fee);
   assert.equal(result.meta.postBalances[1],result.meta.preBalances[1]);
   return signature;
 };
 const reject=async (ix,key)=>{
   const tx=new Transaction({feePayer:league.publicKey,recentBlockhash:(await rpc.getLatestBlockhash()).blockhash}).add(ix);
   tx.sign(league,key);
   await assert.rejects(rpc.sendRawTransaction(tx.serialize()),/simulation failed/i);
 };
 await Promise.all([settle(newClub.register,newcomer),settle(seller.ix('finish',next),next)]);
 assert.equal(await rpc.getBalance(newcomer.publicKey),0);
 const rename={name:'Riverside Town',handle:'riverside-town'};
 await settle(newClub.instruction('rename',await read(newClub),newcomer.publicKey,rename),newcomer);
 const named=await read(newClub);
 assert.equal(named.metadata,String(new PublicKey(clubMetadata({...rename,id:named.id}))));
 assert.equal((await read(seller)).owner,String(next.publicKey));
 assert.equal((await read(seller)).price,0);
 await reject(stale,b);await reject(seller.ix('finish',next),next);
 const terms={price:2500,mint,expiry:Math.floor(Date.now()/1000)+600};
 await reject(seller.instruction('list',await read(seller),a.publicKey,terms),a);
 await settle(seller.instruction('list',await read(seller),next.publicKey,terms),next);
 const purchase=seller.instruction('buy',await read(seller),b.publicKey,{buyer:await read(buyer)});
 const receipt=await settle(purchase,b);
 await reject(purchase,b);
 assert.equal((await fresh().getSignatureStatuses([receipt],{searchTransactionHistory:true})).value[0].confirmationStatus,'finalized');
 assert.deepEqual(await Promise.all([buyer.vault(mint),seller.vault(mint),seller.treasury,buyer.treasury].map(balance)),[1,0,2500,1500]);
});

test('Funded pools, audited receipts and test-only browser balance on Agave',{timeout:180000},t=>treasuryJourney(t,validatorFor));

test('Agave verifies founder funds, grants, frozen exit and control correction',{timeout:240000},t=>founderJourney(t,validatorFor));

test('Agave reconciles 90 fixtures and the last signed award after restart',{timeout:135000},t=>leagueJourney(t,validatorFor));
