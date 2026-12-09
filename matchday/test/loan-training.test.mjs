import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { Keypair } from '@solana/web3.js';
import { ed25519 } from '@noble/curves/ed25519';
import { openStore } from '../src/local-store.js';
import { loanAgreements } from '../src/loan-agreements.js';
import { loanTraining } from '../src/loan-training.js';
import { loanApi } from '../src/loan-desk.js';
import { GAME_WEEK_MS } from '../src/world-clock.js';
import { wageObservations } from '../src/wage-observations.js';
import { trainingAccess,trainingOrder } from '../public/training-message.js';
import { describeResult } from '../public/training-result.js';

function world(t,players=['northbank-7']) {
  const directory=mkdtempSync(join(tmpdir(),'focused-')),file=join(directory,'world.sqlite');
  const store=openStore(file), db=new DatabaseSync(file),peer=new DatabaseSync(file);
  t.after(()=>{peer.close();db.close();store.close();rmSync(directory,{recursive:true,force:true});});
  const epoch=1700000000000; let now=epoch+1,slot=0;
  const [parent,borrower,buyer]=Array.from({length:3},()=>Keypair.generate());
  const key=manager=>String(manager.publicKey),origin='http://localhost:4173';
  const config={players:Object.fromEntries(players.map(p=>['mint-'+p,p])),sponsor:'pilot',bbMint:'bb',genesis:'test',
    loanManagers:{eastport:key(parent),northbank:key(borrower)},wallets:{[key(parent)]:'eastport',[key(borrower)]:'northbank',[key(buyer)]:'eastport'}};
  function sale(player,manager,price=100000) {
    const reference='sale-'+ ++slot;
    store.registration.observe({mint:'mint-'+player,player,genesis:'test',bb:'bb',sponsor:'pilot',terms:{buyer:key(manager),listing:{price}},reference,
      seller:'northbank',buyer:'eastport'});
    store.registration.finalize(reference,{slot,position:0,effectiveAt:now},()=>now);
  }
  for (const p of players) sale(p,parent);
  store.worldStart(epoch);
  loanAgreements(db,null,()=>config,()=>now);
  const desk=loanTraining(db,()=>config,()=>now),other=loanTraining(peer,()=>config,()=>now);
  const sign=(manager,message)=>Buffer.from(ed25519.sign(Buffer.from(message),manager.secretKey.slice(0,32))).toString('base64');
  const read=manager=>{
    const wallet=key(manager),ticket=desk.challenge(wallet,origin);
    return desk.read({wallet,nonce:ticket.nonce,signature:sign(manager,trainingAccess(origin,wallet,ticket))},origin);
  };
  const order=(manager,player=players[0])=>{
    const {club,week,players:rows}=read(manager);
    const {authority,mint}=rows.find(row=>row.player===player);
    return {action:'book',id:randomUUID(),player,mint,week,club,wallet:key(manager),authority,skill:'passing',genesis:'test',sponsor:'pilot'};
  };
  const submit=(manager,order,connection=desk)=>connection.submit(order,sign(manager,trainingOrder(origin,order)),origin);
  return {epoch,tick:ms=>{now=epoch+ms;},parent,borrower,buyer,config,desk,other,db,read,order,submit,sale,sign,origin,key};
}

test('a confirmed loan hands training to the borrower and returns it to the finalized owner, preserving workload',t=>{
  const w=world(t),{parent,borrower,buyer,epoch,desk,other,read,order,submit}=w;
  const start=epoch+100,end=start+4*GAME_WEEK_MS;
  const terms={parent:'eastport',borrower:'northbank',borrowerWallet:w.key(borrower)};
  w.db.prepare(`INSERT INTO loan_agreements(id,mint,startAt,endAt,terms,checkedSlot) VALUES('loan',?,?,?,?,1)`)
    .run('mint-northbank-7',start,end,JSON.stringify(terms));
  assert.deepEqual(read(borrower).players,[]);
  w.db.exec("UPDATE loan_agreements SET parentSignature='p',borrowerSignature='b',confirmedAt=startAt-1,ownershipSlot=1");
  assert.equal(read(borrower).players[0].canBook,false);
  const first=order(parent),unused=order(parent);submit(parent,first);
  assert.deepEqual(desk.finish(first.id,'completed'),{status:'completed',weight:100});
  submit(parent,unused);w.tick(100);
  assert.equal(read(parent).players[0].canBook,false);
  assert.equal(read(borrower).players[0].available,1);
  assert.equal(desk.finish(unused.id,'completed').status,'released');
  assert.throws(()=>submit(parent,{...unused,id:randomUUID()}),/control/);
  const second=order(borrower);submit(borrower,second);submit(borrower,second,other);
  assert.ok(!read(parent).players[0].sessions.some(s=>s.id===second.id || (s.club==='northbank' && s.status==='reserved')));
  w.sale('northbank-7',buyer);w.config.loanManagers.eastport=w.key(buyer);
  assert.throws(()=>read(parent),/Verify this wallet/);
  assert.equal(read(buyer).players[0].canBook,false);
  assert.deepEqual(other.finish(second.id,'completed'),{status:'completed',weight:50});
  assert.deepEqual(desk.finish(second.id,'completed'),{status:'completed',weight:50});
  assert.equal(read(buyer).players[0].sessions.filter(s=>s.status==='completed').length,2);
  assert.ok(read(buyer).players[0].sessions.every(s=>!s.id));
  assert.throws(()=>submit(borrower,order(borrower)),/allowance/);
  w.tick(4*GAME_WEEK_MS+99);
  const last=order(borrower);submit(borrower,last);desk.finish(last.id,'completed');
  w.tick(end-epoch);
  assert.equal(read(buyer).players[0].available,1);
  assert.deepEqual(read(borrower).players,[]);
  const returned=order(buyer);submit(buyer,returned);
  assert.equal(desk.finish(returned.id,'completed').weight,50);
});

test('loan work is bound to the agreement, title, club and active managers',t=>{
  const w=world(t),{parent,borrower,epoch,db,read,order,submit,desk}=w;
  const player='northbank-7',mint='mint-'+player;
  const terms={parent:'eastport',ownerWallet:w.key(parent),ownershipReference:'sale-1',borrower:'northbank',borrowerWallet:w.key(borrower)};
  db.prepare(`INSERT INTO loan_agreements(id,mint,startAt,endAt,terms,checkedSlot,parentSignature,borrowerSignature,confirmedAt,ownershipSlot)
    VALUES('loan',?,?,?,?,1,'p','b',?,1)`).run(mint,epoch+100,epoch+5*GAME_WEEK_MS,JSON.stringify(terms),epoch+1);
  const parentSession=order(parent);submit(parent,parentSession);desk.finish(parentSession.id,'completed');
  const work=manager=>read(manager).players[0].loan?.work;
  assert.equal(work(borrower),undefined);
  w.tick(100);
  assert.deepEqual(work(parent),{fixtures:[],unusedBench:0,appearances:0,playedMs:0,training:[],sessions:0,trainingWeeks:0});
  assert.throws(()=>read(w.buyer),/Verify this wallet/);
  const addTime=db.prepare('INSERT INTO league_role_time VALUES(?,?,?,?,?,?,?)');
  const fixture=db.prepare('INSERT INTO fixtures(id,version,state) VALUES(?,1,?)');
  for (const [id,loan] of [['league','loan'],['cameo','loan'],['friendly','loan'],['previous','previous-loan']]) {
    fixture.run(id,JSON.stringify({schedule:{kickoffAt:id==='cameo'?epoch+300:epoch+200},registrations:{[player]:{loan,club:'northbank'}}}));
  }
  addTime.run('cameo',mint,epoch,'northbank','wideForward','first',12000);
  addTime.run('league',mint,epoch,'northbank','wideForward','first',600000);
  addTime.run('league',mint,epoch,'northbank','wideForward','second',600000);
  addTime.run('league','other-title',epoch,'northbank','wideForward','first',600000);
  addTime.run('league',mint,epoch,'eastport','centralMidfield','other-club',600000);
  addTime.run('previous',mint,epoch,'northbank','wideForward','first',5400000);
  addTime.run('other-fixture',mint,epoch,'eastport','wideForward','first',5400000);
  const skipped=order(borrower);submit(borrower,skipped);desk.finish(skipped.id,'skipped');
  const cancelled=order(borrower);submit(borrower,cancelled);submit(borrower,{...cancelled,action:'cancel'});
  const first=order(borrower);submit(borrower,first);
  assert.equal(work(parent).sessions,0);desk.finish(first.id,'completed');desk.finish(first.id,'completed');
  w.tick(GAME_WEEK_MS);
  for (let i=0;i<2;i++) {
    const session={...order(borrower),skill:i?'crossing':'passing'};submit(borrower,session);desk.finish(session.id,'completed');
  }
  const expected={fixtures:[{kickoffAt:epoch+200,playedMs:1200000},{kickoffAt:epoch+300,playedMs:12000}],
    unusedBench:1,appearances:2,playedMs:1212000,training:[{week:epoch,skill:'passing',sessions:1},
      {week:epoch+GAME_WEEK_MS,skill:'crossing',sessions:1},{week:epoch+GAME_WEEK_MS,skill:'passing',sessions:1}],
    sessions:3,trainingWeeks:2};
  const unused=db.prepare('INSERT INTO loan_unused_bench VALUES(?,?,?,?,?)');
  unused.run('one',mint,'loan','northbank',epoch+400);
  unused.run('two',mint,'previous-loan','northbank',epoch+401);
  unused.run('three','different-title','loan','northbank',epoch+402);
  unused.run('four',mint,'loan','eastport',epoch+403);
  assert.deepEqual(work(parent),expected);assert.deepEqual(work(borrower),expected);
  w.sale(player,w.buyer);w.config.loanManagers.eastport=w.key(w.buyer);
  assert.throws(()=>read(parent),/Verify this wallet/);
  assert.equal(work(w.buyer),undefined);
  assert.deepEqual(work(borrower),expected);
  w.sale(player,parent);w.config.loanManagers.eastport=w.key(parent);
  assert.equal(work(parent),undefined);
  w.sale(player,w.buyer);w.config.loanManagers.eastport=w.key(w.buyer);
  w.tick(5*GAME_WEEK_MS);assert.deepEqual(read(borrower).players,[]);
  assert.equal(work(w.buyer),undefined);
  db.prepare(`INSERT INTO loan_agreements(id,mint,startAt,endAt,terms,checkedSlot,parentSignature,borrowerSignature,confirmedAt,ownershipSlot)
    VALUES('next-loan',?,?,?,?,1,'p','b',?,2)`).run(mint,epoch+6*GAME_WEEK_MS,epoch+10*GAME_WEEK_MS,
      JSON.stringify({...terms,ownerWallet:w.key(w.buyer)}),epoch+5*GAME_WEEK_MS);
  w.tick(6*GAME_WEEK_MS);
  assert.deepEqual(work(borrower),{fixtures:[],unusedBench:0,appearances:0,playedMs:0,training:[],sessions:0,trainingWeeks:0});
});

test('weekly sampling follows settled training across a transfer without counting bookings or changing prior weeks',t=>{
  const w=world(t),{desk,parent,order,submit}=w;
  let now=w.epoch+1;
  const week=n=>{now=w.epoch+(n-1)*GAME_WEEK_MS;w.tick(now-w.epoch);};
  const book=wageObservations(w.db,()=>w.config,()=>now);
  const session=order(parent),mint=session.mint;
  assert.equal(book.captureDue().missing,1);
  book.assess({mint,ability:250,reference:'opening-ability'});
  assert.equal(book.captureDue().written,1);
  submit(parent,session);
  const result={session:session.id,mint,weight:100,beforeAbility:250,ability:255};
  week(1.5);
  assert.throws(()=>desk.finish(session.id,'skipped',result),/Only completed/);
  assert.throws(()=>desk.finish(session.id,'completed',{...result,mint:'other'}),/exact session/);
  assert.throws(()=>desk.finish(session.id,'completed',{...result,weight:50}),/session weight/);
  assert.throws(()=>desk.finish(session.id,'completed',{...result,beforeAbility:240}),/prior settled/);
  assert.deepEqual(desk.finish(session.id,'completed',result),{status:'completed',weight:100});
  assert.deepEqual(w.other.finish(session.id,'completed',result),{status:'completed',weight:100});
  assert.throws(()=>desk.finish(session.id,'completed',{...result,ability:260}),/already settled/);
  const missed=order(parent);submit(parent,missed);desk.finish(missed.id,'skipped');
  assert.throws(()=>desk.finish(missed.id,'completed',{...result,session:missed.id}),/newly completed/);
  w.sale('northbank-7',w.buyer);
  week(3);
  assert.equal(book.captureDue().written,2);
  assert.equal(book.captureDue().written,0);
  const {readings}=book.lock({mint,year:2}).evidence;
  assert.deepEqual(readings.map(r=>[r.week,r.ability,r.reference]),[
    [1,250,'opening-ability'],[2,255,session.id],[3,255,session.id]]);
  assert.equal(readings[1].sampledAt,w.epoch+GAME_WEEK_MS);
  assert.equal(readings[1].recordedAt,now);
});

test('report distinguishes missing skill evidence, fractional changes and a whole-rating change',()=>{
  const row={skill:'firstTouch',result:{beforeAbility:250,ability:250}};
  assert.match(describeResult({...row,result:null}),/No development result recorded/);
  assert.match(describeResult(row),/No individual skill reading recorded/);
  const change=(beforeMilli,afterMilli)=>describeResult({...row,result:{...row.result,skillChange:{beforeMilli,afterMilli}}});
  assert.match(change(15000,15250),/First touch \+0\.25 points.*rating stays at 15/);
  assert.match(change(15250,15500),/Displayed rating 15 → 16/);
  assert.match(change(15500,15499),/-0\.001 points.*Displayed rating 16 → 15/);
  assert.match(change(15499,15499),/stayed at 15\.499/);
});

test('skill fractions follow the title across a sale and week boundary independently of the price',t=>{
  for (const price of [1,1000000]) {
    const w=world(t),first=w.order(w.parent);
    const book=wageObservations(w.db,()=>w.config,()=>w.epoch+1);
    book.assess({mint:first.mint,ability:250,reference:'opening'});
    w.submit(w.parent,first);
    const result={session:first.id,mint:first.mint,weight:100,beforeAbility:250,ability:250,
      skillChange:{skill:'passing',beforeMilli:15000,afterMilli:15250}};
    for (const bad of [{skill:'handling'}, {afterMilli:20001}, {beforeMilli:1000.2},{spend:100}]) {
      assert.throws(()=>w.desk.finish(first.id,'completed',{...result,skillChange:{...result.skillChange,...bad}}),/Skill evidence/);
    }
    w.desk.finish(first.id,'completed',result);
    w.sale(first.player,w.buyer,price);
    w.config.loanManagers.eastport=w.key(w.buyer);
    assert.throws(()=>w.read(w.parent),/Verify this wallet/);
    const sessions=()=>w.read(w.buyer).players[0].sessions;
    assert.deepEqual(sessions()[0].result,{beforeAbility:250,ability:250,skillChange:{beforeMilli:15000,afterMilli:15250}});
    const second=w.order(w.buyer);
    w.submit(w.buyer,second);
    const next={...result,session:second.id,weight:50,skillChange:{skill:'passing',beforeMilli:15250,afterMilli:15500}};
    assert.throws(()=>w.other.finish(second.id,'completed',{...next,skillChange:{...next.skillChange,beforeMilli:15000}}),/Prior settled skill/);
    assert.equal(sessions()[1].status,'reserved');
    w.other.finish(second.id,'completed',next);
    w.desk.finish(first.id,'completed',result);
    assert.throws(()=>w.desk.finish(first.id,'completed',{...result,skillChange:{...result.skillChange,afterMilli:15251}}),/already settled/);
    assert.deepEqual(sessions().map(s=>s.result.skillChange.afterMilli),[15250,15500]);
    w.tick(GAME_WEEK_MS+1);
    assert.deepEqual(sessions(),[]);
    const third=w.order(w.buyer);
    w.submit(w.buyer,third);
    w.desk.finish(third.id,'completed',{...result,session:third.id,skillChange:{skill:'passing',beforeMilli:15500,afterMilli:15625}});
    assert.deepEqual(sessions()[0].result.skillChange,{beforeMilli:15500,afterMilli:15625});
  }
});

test('club capacity, cancellation, eligibility and authenticated reads hold across independent database connections',async t=>{
  const players=['northbank-7','northbank-1','northbank-5','northbank-8'];
  const w=world(t,players),{parent,desk,other,order,submit,read}=w;
  const invalid=order(parent);assert.throws(()=>submit(parent,{...invalid,skill:'handling'}),/eligible/);
  const sig=w.sign(parent,trainingOrder(w.origin,invalid));
  assert.throws(()=>desk.submit({...invalid,skill:'crossing'},sig,w.origin),/Sign the exact/);
  assert.throws(()=>desk.submit(invalid,sig,'https://other.example'),/Sign the exact/);
  assert.throws(()=>submit(w.borrower,invalid),/Sign the exact/);
  assert.throws(()=>submit(parent,{...invalid,genesis:'other'}),/control/);
  for (const player of players.slice(0,3)) for (let n=0;n<2;n++) submit(parent,order(parent,player),other);
  assert.throws(()=>submit(parent,order(parent,players[3])),/allowance/);
  const session=read(parent).players[0].sessions[0];
  const cancel={...order(parent),id:session.id,action:'cancel'};
  assert.equal(submit(parent,cancel).status,'cancelled');
  assert.equal(submit(parent,cancel,other).status,'cancelled');
  assert.equal(other.finish(cancel.id,'completed').status,'cancelled');
  const skip=order(parent,players[3]);submit(parent,skip);
  assert.equal(desk.finish(skip.id,'skipped').weight,null);assert.equal(read(parent).available,1);
  const keeper=read(parent).players[1];assert.ok(keeper.skills.includes('handling'));
  w.tick(GAME_WEEK_MS);
  assert.equal(read(parent).available,6);
  assert.throws(()=>submit(parent,invalid),/control/);
  const wallet=w.key(parent),ticket=desk.challenge(wallet,w.origin);
  assert.deepEqual(desk.challenge(wallet,w.origin),ticket);
  const unknown=w.key(Keypair.generate());
  const unregistered=desk.challenge(unknown,w.origin);
  assert.notEqual(desk.challenge(unknown,w.origin).nonce,unregistered.nonce);
  const input={wallet,nonce:ticket.nonce,signature:w.sign(parent,trainingAccess(w.origin,wallet,ticket))};
  const post=(path,origin)=>loanApi(new Request(w.origin+'/api/loans/training'+path,{method:'POST',
    headers:{host:'localhost:4173',origin,'content-type':'application/json'},body:JSON.stringify(input)}),{training:desk});
  assert.equal((await post('','https://other.example')).status,403);
  assert.equal((await post('',w.origin)).status,200);assert.equal((await post('',w.origin)).status,403);
  assert.equal((await post('/finish',w.origin)).status,404);
});
