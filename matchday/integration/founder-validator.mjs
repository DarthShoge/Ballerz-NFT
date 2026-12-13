import {overlappingBids} from './founder-draw.mjs';
import assert from 'node:assert/strict';
import {ed25519} from '@noble/curves/ed25519';
import {randomBytes} from 'node:crypto';
import {Transaction,Keypair,sendAndConfirmTransaction} from '@solana/web3.js';
import {openStore} from '../src/local-store.js';
import {reconcile} from '../src/treasury-journal.js';
import {clubMessage} from '../public/club-message.js';
import {createAssociatedTokenAccountIdempotentInstruction} from '@solana/spl-token';
import {wageAllocation,starterClaim} from '../src/founder-admission.js';
import {DAY,decodeTerm} from '../src/paid-term.js';
import {treasuryWorld,freshId} from './treasury-world.mjs';
import {register} from './treasury-validator.mjs';

export async function founderJourney(t,validatorFor){
  const store=openStore(':memory:'),owner=Keypair.generate();
  t.after(()=>store.close());
  const c=register(store,owner),admission=store.office.admission;
  function approve(action,params){
    const wallet=String(owner.publicKey),origin='http://localhost:4173';
    const order={origin,wallet,action,params,id:c.id,rev:c.rev,epoch:0,nonce:randomBytes(24).toString('hex'),expires:Date.now()+60000};
    const signature=Buffer.from(ed25519.sign(Buffer.from(clubMessage(order)),owner.secretKey.slice(0,32))).toString('base64');
    store.office.submit(wallet,origin,{order,signature});
  }
  approve('founderApply',{route:'manual'});
  const [review]=admission.admin({action:'queue'});
  admission.admin({...review,action:'verify',person:'a'.repeat(64),controller:'b'.repeat(64)});
  const world=treasuryWorld(12000000,Math.floor(Date.now()/1000)-5*DAY);
  const {bank,manifest,a,b,league,signers,approvals,ix,send,payroll,caller}=world;
  const club=world.club(owner,c.handle,c.id,false);
  send([club.instruction('register',null,owner.publicKey,c),club.setup(world.bb)],[owner]);
  const agent=world.title();agent.quote();world.time(agent.end);send(agent.ix('settle'));
  const {release,groups}=overlappingBids(agent,{a,b,send});
  const vendor=caller.publicKey;
  send(createAssociatedTokenAccountIdempotentInstruction(league.publicKey,bank.account(vendor),vendor,world.bb));
  const rpc=await validatorFor(t,world);
  const opening={lamports:await rpc.getBalance(league.publicKey),bb:{
    [String(a.publicKey)]:world.cash(a),[String(vendor)]:0,[String(payroll.publicKey)]:0}};
  async function reject(instruction,keys,payer=league){
    const tx=new Transaction({feePayer:payer.publicKey,recentBlockhash:(await rpc.getLatestBlockhash()).blockhash}).add(instruction);
    tx.sign(payer,...keys);
    await assert.rejects(rpc.sendRawTransaction(tx.serialize()),/simulation failed/i);
  }
  function build({action,id,terms,approvals}){
    return ['activate','freeze','resume'].includes(action)?bank.membership(action,terms):ix(action,id,terms,approvals);
  }
  async function settle(job,extra){
    const tx=new Transaction();
    if(job.setup)tx.add(bank.setup(job.id));
    const signature=await sendAndConfirmTransaction(rpc,tx.add(build(job)),[league,...extra],{commitment:'finalized'});
    return store.treasury.recover(rpc,manifest,job,signature);
  }
  const wage={mint:String(agent.market.mint),year:1};
  const pools=[
    ['founderStarter',4750000,250000,vendor],['founderWage',250000,250000,payroll.publicKey],
    ['founderKit',250000,5000,vendor],['prize',2700000,1000,club.address]
  ].map(([purpose,amount,unit,recipient])=>({action:'open',id:purpose==='founderWage'?wageAllocation(c.id,recipient,unit,wage):freshId(),approvals,setup:true,
    terms:{club:c.id,source:'initial',funder:a.publicKey,purpose,unit,amount,recipient}}));
  const invite={action:'invite',round:'season-1',seat:'home',starts:Date.now()+4*DAY*1000};
  assert.throws(()=>admission.admin(invite),/Fund/);
  await Promise.all(pools.map(p=>settle(p,[a,...signers])));
  const offer=admission.admin(invite);
  assert.throws(()=>admission.membership(bank,club.read()));
  approve('founderAccept',{token:offer.token,version:admission.view(c.id).version});
  const seat=admission.membership(bank,club.read());
  await settle(seat,[owner]);await reject(build(seat),[owner]);
  const orders=[String(agent.market.mint),wage,'kit'];
  const jobs=()=>orders.map((product,i)=>admission.payment(bank,club.read(),pools[i].id,product));
  assert.throws(()=>admission.payment(bank,club.read(),pools[2].id,'wages'));
  assert.throws(()=>admission.payment(bank,club.read(),pools[1].id,{...wage,year:2}));
  let batch;
  for(const stage of ['reserve','accrue','pay']){
    batch=jobs();assert.ok(batch.every(j=>j.action===stage));
    await Promise.all(batch.map(j=>settle(j,[owner])));
  }
  assert.throws(jobs);await reject(build(batch[0]),[owner]);
  approve('founderExit',{version:admission.view(c.id).version});
  await settle(admission.membership(bank,club.read()),[]);
  const stale={...batch[0],action:'reserve',terms:{...batch[0].terms,reference:freshId()}};
  await reject(build(stale),[owner]);
  const ledger=store.treasury.ledger('test');
  assert.equal(starterClaim(ledger,c.id,orders[0]).funded,250000);
  assert.equal(ledger.seats.get(c.id).left,4500000);
  assert.equal(ledger.seats.get(c.id).credit,245000);
  assert.equal(store.treasury.wallet(c.id).restricted,505000);
  assert.equal((await reconcile(rpc,manifest,ledger,opening)).settled,3);
  const balance=async owner=>Number((await rpc.getTokenAccountBalance(bank.account(owner))).value.amount);
  assert.equal(await balance(vendor),255000);
  assert.equal(await balance(payroll.publicKey),250000);
  assert.equal(await balance(club.address),0);
  const tx=instruction=>sendAndConfirmTransaction(rpc,new Transaction().add(instruction),[caller,league,b],{commitment:'finalized'});
  await tx(release);
  assert.equal(await balance(b.publicKey),96000);
  await reject(agent.claim(b),[league,b],caller);
  const state=decodeTerm((await rpc.getAccountInfo(agent.api.term,'finalized')).data);
  const bid=agent.read().bids[1];
  const claim=group=>agent.api.instruction('claim',state,{...bid,group,amount:5200});
  await reject(claim(groups[0]),[league,b],caller);
  await tx(claim(bid.group));
  await reject(claim(bid.group),[league,b],caller);
  assert.equal(await balance(b.publicKey),90800);
}
