import {clubFinance} from '../src/club-finance.js';
import {DatabaseSync} from 'node:sqlite';
import {payroll} from '../src/club-payroll.js';
import {createAssociatedTokenAccountIdempotentInstruction as setup} from '@solana/spl-token';
import {leagueJourney} from './league-validator.mjs';
import {founderJourney} from './founder-validator.mjs';
import {treasuryJourney} from './treasury-validator.mjs';
import {clubWorld} from './club-world.mjs';
import {decodeClub,clubMetadata} from '../src/club-vault.js';
import {Keypair,PublicKey,SYSVAR_CLOCK_PUBKEY} from '@solana/web3.js';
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
// Leave 45 ports for each validator. Keep its RPC and gossip sockets away
// from browser and client ephemeral ports, payouts (18000+) and prospects (29000+).
const ports=Array.from({length:7},(_,i)=>10000+i*1000+randomInt(950));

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
 assert.ok(Number.isInteger(port) && port+45<17000,'Missing dedicated Agave port range');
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
  assert.ok(validator.exitCode===null && !validator.signalCode && i<120,
    'Agave startup on '+port+' failed: '+(validator.signalCode ?? validator.exitCode ?? 'timeout'));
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
 const quoted=Number((await rpc.getAccountInfo(SYSVAR_CLOCK_PUBKEY)).data.readBigInt64LE(32));
 const books=new DatabaseSync(':memory:');t.after(()=>books.close());
 books.exec('CREATE TABLE office_clubs(id TEXT PRIMARY KEY,doc TEXT);CREATE TABLE player_wage_rates(mint TEXT,startAt INTEGER,annualBB INTEGER)');
 books.prepare('INSERT INTO player_wage_rates VALUES(?,?,3000)').run(String(mint),(quoted-39*DAY)*1000);
 const target=await read(buyer),source=await read(seller);
 for(const party of [target,source])books.prepare('INSERT INTO office_clubs VALUES(?,?)').run(party.id,JSON.stringify(party));
 const finance=clubFinance(books,()=>quoted*1000);
 const cfg={genesis:await rpc.getGenesisHash(),network:'test',program:String(buyer.programId),bb:String(world.bb),league:String(league.publicKey)};
 const quote=()=>finance.transfer(rpc,cfg,target.id,source.id);
 finance.book.hold(target.id,'existing',1000);await assert.rejects(quote());
 finance.book.release(target.id,'existing');
 const {ix:purchase,terms:approved}=await quote();
 assert.equal(approved.total,3250);
 const receipt=await settle(purchase,b);
 assert.equal((await read(buyer)).reserved,750);
 await reject(purchase,b);
 assert.equal((await fresh().getSignatureStatuses([receipt],{searchTransactionHistory:true})).value[0].confirmationStatus,'finalized');
 assert.deepEqual(await Promise.all([buyer.vault(mint),seller.vault(mint),seller.treasury,buyer.treasury].map(balance)),[1,0,2500,1500]);
});

test('Funded pools, audited receipts and test-only browser balance on Agave',{timeout:240000},t=>treasuryJourney(t,validatorFor));

test('Agave verifies founder funds, grants, frozen exit and control correction',{timeout:240000},t=>founderJourney(t,validatorFor));

test('Agave reconciles 90 fixtures and the last signed award after restart',{timeout:135000},t=>leagueJourney(t,validatorFor));

test('Agave reconciles a sold wage hold, preserves the loan share, and enforces arrears until paid',{timeout:135000},async t=>{
  const start=Math.floor(Date.now()/1000)-10*DAY;
  const world=clubWorld(start);
  const {league,a,b,send,buyer,seller,bb,mint,list,buy,time}=world;
  const pot=ata(bb,league.publicKey);
  send(setup(league.publicKey,pot,league.publicKey,bb));
  send(list(),[a]);
  const revision=buyer.read().rev;
  send(buy(),[b]);
  time(start+6*DAY);
  send(buyer.ix('list',b,{mint,price:1000,expiry:start+7*DAY}),[b]);
  const resale={id:seller.read().id,revision:seller.read().rev};
  send(buyer.ix('buy',a,{buyer:seller.read(),annualBB:3000,quoted:start+6*DAY,end:start+13*DAY}),[a]);
  send(buyer.ix('checkpoint',league,{committed:500,arrears:1}));
  const rpc=await validatorFor(t,world);
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec('CREATE TABLE loan_agreements(mint TEXT,startAt INTEGER,endAt INTEGER,terms TEXT,confirmedAt INTEGER)');
  db.prepare('INSERT INTO loan_agreements VALUES(?,?,?,?,1)').run(String(mint),start*1000,(start+4*DAY)*1000,
    JSON.stringify({parentWageBps:5000,borrower:'other'}));
  const cfg={network:'test',genesis:await rpc.getGenesisHash(),program:String(buyer.programId),bb:String(bb),league:String(league.publicKey)};
  const book=payroll(db,Date.now);
  const read=async()=>decodeClub((await rpc.getAccountInfo(buyer.address)).data);
  const settle=(ix,keys=[])=>sendAndConfirmTransaction(rpc,new Transaction().add(ix),[league,...keys],{commitment:'finalized'});
  const reject=async ix=>{
    const tx=new Transaction({feePayer:league.publicKey,recentBlockhash:(await rpc.getLatestBlockhash()).blockhash}).add(ix);
    tx.sign(league,b);
    await assert.rejects(rpc.sendRawTransaction(tx.serialize()),/simulation failed/i);
  };
  const current=await read();
  const withdraw=s=>buyer.instruction('withdraw',s,b.publicKey,{balance:2500,amount:1,expires:Math.floor(Date.now()/1000)+75});
  await reject(withdraw(current));
  await assert.rejects(book.settlement(rpc,cfg,current,revision));
  const {terms,ix}=await book.settlement(rpc,cfg,current,revision,resale);
  assert.deepEqual(terms,{revision,earned:231,club:519,bursary:0});
  await settle(ix,[b]);await reject(ix);
  assert.equal((await rpc.getTokenAccountBalance(pot)).value.amount,'231');
  assert.equal((await rpc.getTokenAccountBalance(buyer.treasury)).value.amount,'2269');
  assert.equal((await read()).reserved,0);
  const checkpoint=buyer.instruction('checkpoint',await read(),league.publicKey,{committed:500,arrears:0});
  await settle(checkpoint);
  const cleared=await read();
  await settle(buyer.instruction('withdraw',cleared,b.publicKey,{balance:2269,amount:1769,expires:Math.floor(Date.now()/1000)+75}),[b]);
  assert.equal((await rpc.getTokenAccountBalance(buyer.treasury)).value.amount,'500');
});

import {marketWorld,sponsoredSale} from './club-exchange-validator.mjs';
import {clubTradeTransaction,verifyClubTrade,verifyTradeState} from '../src/club-trade.js';
import {decodeStarterMarker} from '../src/club-vault.js';

test('Agave settles the signed starter sale, recovers the grant and verifies receipts once',{timeout:135000},async t=>{
  const market=marketWorld(t),{world}=market;
  const {terms,league,a,b,marker,buyer}=world;
  const rpc=await validatorFor(t,world);
  const trade=async patch=>{
    const tx=clubTradeTransaction({...terms,...patch},(await rpc.getLatestBlockhash('finalized')).blockhash);
    tx.partialSign(a);tx.partialSign(b);tx.partialSign(league);
    assert.ok(tx.serialize().length<=1232);
    return tx;
  };
  const bad=await trade({grant:0});
  await assert.rejects(rpc.sendRawTransaction(bad.serialize()),/Instruction 2: invalid program argument/i);
  const {sig,plan,wages}=await sponsoredSale(t,rpc,market);
  const result=await rpc.getTransaction(sig,{commitment:'finalized',maxSupportedTransactionVersion:0});
  const verified=verifyClubTrade(plan,sig,result);
  assert.equal(verified.proceeds,60000);assert.equal(verified.recovered,250000);
  assert.equal(verified.reserved,wages);assert.ok(verified.fee>0 && verified.rent>0);
  const [record,hold]=await rpc.getMultipleAccountsInfo([marker,buyer.wage(plan.buyer.rev)]);
  assert.equal(decodeStarterMarker(record.data).agreement,plan.agreement);
  const effective=verifyTradeState(plan,record,hold);
  assert.ok(effective>=plan.quoted && effective<plan.expiry);
  assert.throws(()=>verifyTradeState({...plan,sales:1},record,hold));
  assert.throws(()=>verifyTradeState({...plan,annualBB:40000},record,hold));
  assert.equal(decodeClub((await rpc.getAccountInfo(buyer.address)).data).reserved,wages);
  assert.throws(()=>verifyClubTrade({...plan,price:300000},sig,result));
  assert.throws(()=>verifyClubTrade(plan,sig,{...result,meta:{...result.meta,fee:0}}));
  for(const row of result.meta.postTokenBalances){
    const uiTokenAmount={...row.uiTokenAmount,amount:String(Number(row.uiTokenAmount.amount)+1)};
    const postTokenBalances=result.meta.postTokenBalances.map(r=>r===row?{...r,uiTokenAmount}:r);
    assert.throws(()=>verifyClubTrade(plan,sig,{...result,meta:{...result.meta,postTokenBalances}}));
  }
  const again=await trade(plan);
  await assert.rejects(rpc.sendRawTransaction(again.serialize()),/Instruction 2: invalid program argument/i);
});
