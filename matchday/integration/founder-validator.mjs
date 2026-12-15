import {marketTerms} from '../public/market-terms.js';
import {digest,drawWinner} from '../src/starter-stock.js';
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
  let offset=0;
  const store=openStore(':memory:',()=>Date.now()+offset),owner=Keypair.generate();
  t.after(()=>store.close());
  const c=register(store,owner),admission=store.office.admission;
  const other=Keypair.generate(),second=register(store,other,'Chestnut Heights');
  function approve(action,params,team=c,key=owner){
    const wallet=String(key.publicKey),origin='http://localhost:4173';
    const order={origin,wallet,action,params,id:team.id,rev:team.rev,epoch:0,nonce:randomBytes(24).toString('hex'),expires:Date.now()+offset+60000};
    const signature=Buffer.from(ed25519.sign(Buffer.from(clubMessage(order)),key.secretKey.slice(0,32))).toString('base64');
    store.office.submit(wallet,origin,{order,signature});
  }
  approve('founderApply',{route:'manual'});
  const [review]=admission.admin({action:'queue'});
  admission.admin({...review,action:'verify',person:'a'.repeat(64),controller:'b'.repeat(64)});
  approve('founderApply',{route:'manual'},second,other);
  admission.admin({...admission.admin({action:'queue'})[1],action:'verify',person:'c'.repeat(64),controller:'d'.repeat(64)});
  const world=treasuryWorld(22000000,Math.floor(Date.now()/1000)-5*DAY);
  const {bank,manifest,a,b,league,signers,approvals,ix,send,payroll,caller}=world;
  const club=world.club(owner,c.handle,c.id,false);
  send([club.instruction('register',null,owner.publicKey,c),club.setup(world.bb)],[owner]);
  const away=world.club(other,second.handle,second.id,false);
  send([away.instruction('register',null,other.publicKey,second),away.setup(world.bb)],[other]);
  const agent=world.title();agent.quote();world.time(agent.end);send(agent.ix('settle'));
  const {release,groups}=overlappingBids(agent,{a,b,send});
  const vendor=caller.publicKey;
  const starter=world.mintToken([[caller,1]]);
  send(club.setup(starter));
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
  const wage={mint:String(starter),year:1};
  const pools=[
    ['founderStarter',1000000,1000000,vendor],['founderWage',5000,5000,payroll.publicKey],
    ['founderKit',250000,5000,vendor],['prize',2700000,1000,club.address],['founderStarter',4000000,200000,vendor]
  ].map(([purpose,amount,unit,recipient])=>({action:'open',id:purpose==='founderWage'?wageAllocation(c.id,recipient,unit,wage):freshId(),approvals,setup:true,
    terms:{club:c.id,source:'initial',funder:a.publicKey,purpose,unit,amount,recipient}}));
  const invite={action:'invite',round:'season-1',seat:'home',starts:Date.now()+4*DAY*1000};
  assert.throws(()=>admission.admin(invite),/Fund/);
  await Promise.all(pools.map(p=>settle(p,[a,...signers])));
  await Promise.all(pools.map(p=>settle({...p,id:freshId(),terms:{...p.terms,club:second.id,
    recipient:p.terms.purpose==='prize'?away.address:p.terms.recipient}},[a,...signers])));
  const offer=admission.admin(invite);
  const awayOffer=admission.admin({...invite,seat:'away'});
  approve('founderAccept',{token:awayOffer.token,version:admission.view(second.id).version},second,other);
  assert.throws(()=>admission.membership(bank,club.read()));
  approve('founderAccept',{token:offer.token,version:admission.view(c.id).version});
  const seat=admission.membership(bank,club.read());
  await settle(seat,[owner]);await reject(build(seat),[owner]);
  const orders=[String(starter),wage,'kit'];
  const desk=store.office.starters,seed='a'.repeat(64),id='first',option='option-3';
  let secret='seed';
  while(drawWinner(digest('lottery',seed,secret),option,[c.id,second.id])!==c.id)secret+='x';
  desk.admin({action:'open',id,year:1,seed,commit:digest('reveal',secret),
    entries:[{club:c.id,tier:'lower'},{club:second.id,tier:'upper'}]});
  for(const [team,k] of [[c,owner],[second,other]]){
    const {version,offer,pool}=desk.view(team.id);
    const out=offer.find(p=>p.position==='FW').id;
    const incoming=pool.find(p=>p.id===option),q=incoming.terms[out];
    const choice={round:id,version,option,out,terms:q.hash,incoming:incoming.name,outgoing:offer.find(p=>p.id===out).name,
      fee:String(q.fee),wages:String(q.wage),total:String(q.fee+q.wage)};
    assert.throws(()=>approve('squadChoice',{...choice,total:'1'},team,k));
    approve('squadChoice',choice,team,k);
  }
  offset=2*DAY*1000;
  desk.admin({action:'publish',id,secret});
  assert.equal(desk.view(second.id).draw.hold,0);
  assert.equal(desk.view(second.id).quote.fee,3800000);
  desk.admin({action:'catalogue',titles:Object.fromEntries(desk.view(c.id).offer.map(x=>[x.id,x.id===option?String(starter):freshId()]))});
  const before=desk.view(c.id);
  if(!before.active)approve('squadFree',{version:before.version,offer:before.free});
  const plan=desk.view(c.id);
  approve('squadApprove',{version:plan.version,round:id,order:plan.draw.orderHash,fee:'4550000',wages:String(plan.quote.wage)});
  const jobs=()=>orders.map((product,i)=>i===2?admission.payment(bank,club.read(),pools[i].id,product):
    desk.payment(bank,club.read(),option,pools[i].id));
  assert.throws(()=>desk.payment(bank,away.read(),option,pools[0].id));
  assert.throws(()=>admission.payment(bank,club.read(),pools[2].id,'wages'));
  assert.throws(()=>admission.payment(bank,club.read(),pools[1].id,{...wage,year:2}));
  let batch;
  for(const stage of ['reserve','accrue','pay']){
    batch=jobs();assert.ok(batch.every(j=>j.action===stage));
    if(stage==='pay'){
      const tampered={...batch[0],terms:{...batch[0].terms,delivery:agent.market.mint}};
      await reject(build(tampered),[owner,caller]);
    }
    await Promise.all(batch.map(j=>settle(j,j.terms.delivery?[owner,caller]:[owner])));
    const progress=desk.view(c.id).draw.settlement;
    assert.deepEqual(progress.find(row=>row.player===option),{player:option,title:stage==='pay',wage:stage==='pay'});
    assert.ok(progress.filter(row=>row.player!==option).every(row=>!row.title && !row.wage));
    assert.throws(()=>desk.admin({action:'confirm',club:c.id}));
    // Even a finalized token in the club vault cannot be listed until the
    // entire approved squad and its wage escrows have been reconciled.
    const market=store.office.transfers(String(owner.publicKey),c.id);
    assert.deepEqual(market.eligible,[]);
    const terms=marketTerms(plan.offer.find(p=>p.id===option),c,150000,market.now+60000);
    assert.throws(()=>approve('marketList',{...terms,version:market.version}),/title delivery/);
  }
  assert.throws(jobs);await reject(build(batch[0]),[owner,caller]);
  assert.equal((await rpc.getTokenAccountBalance(club.vault(starter))).value.amount,'1');
  approve('founderExit',{version:admission.view(c.id).version});
  await settle(admission.membership(bank,club.read()),[]);
  const stale={...batch[0],action:'reserve',terms:{...batch[0].terms,delivery:undefined,reference:freshId()}};
  await reject(build(stale),[owner]);
  const ledger=store.treasury.ledger('test');
  assert.equal(starterClaim(ledger,c.id,orders[0]).funded,1000000);
  assert.equal(ledger.seats.get(c.id).left,3995000);
  assert.equal(ledger.seats.get(c.id).credit,245000);
  assert.equal(store.treasury.wallet(c.id).restricted,1010000);
  assert.equal((await reconcile(rpc,manifest,ledger,opening)).settled,3);
  const balance=async owner=>Number((await rpc.getTokenAccountBalance(bank.account(owner))).value.amount);
  assert.equal(await balance(vendor),1005000);
  assert.equal(await balance(payroll.publicKey),5000);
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
