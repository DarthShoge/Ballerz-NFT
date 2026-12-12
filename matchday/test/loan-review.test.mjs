import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ed25519 } from '@noble/curves/ed25519';
import { loanMessage,recallMessage } from '../public/loan-message.js';
import { loanAgreements } from '../src/loan-agreements.js';
import { Keypair, PublicKey } from '@solana/web3.js';
import { AccountLayout, MintLayout, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { sportingRegister } from '../src/sporting-register.js';
import { loanNetwork, loanTerms, reviewLoan } from '../src/loan-review.js';
import { DEVNET_GENESIS } from '../src/devnet-settlement.js';
import { GAME_WEEK_MS,GAME_YEAR_MS } from '../src/world-clock.js';
import { openStore } from '../src/local-store.js';
import { loanTraining } from '../src/loan-training.js';
import { trainingAccess,trainingOrder } from '../public/training-message.js';
import { developmentPromiseMessage,rolePromiseMessage } from '../public/development-promise.js';
import { leagueExperience } from '../src/league-experience.js';
import { loanApi } from '../src/loan-desk.js';
import { loanInbox } from '../src/loan-inbox.js';
import { inboxMessage } from '../public/inbox-message.js';
import { randomUUID } from 'node:crypto';

const startAt=Date.UTC(2027,0,1);
const request={player:'northbank-7',borrower:'northbank',startAt,endAt:startAt+4*GAME_WEEK_MS};

test('remote loan review requires TLS and pins Devnet',()=>{
  assert.equal(loanNetwork('http://127.0.0.1:8899','validator'),'validator');
  assert.equal(loanNetwork('https://example.org','validator'),DEVNET_GENESIS);
  assert.throws(()=>loanNetwork('http://example.org','validator'),/HTTPS/);
});

test('ordinary loan quotes use the published clock and conserve the wage split',()=>{
  const quote=extra=>loanTerms('eastport',{...request,...extra},startAt);
  assert.equal(quote({}).borrowerWageBps,10000);
  for (const share of [0,1,5000,9999,10000]) {
    const terms=quote({borrowerWageBps:share});
    assert.equal(terms.parentWageBps+terms.borrowerWageBps,10000);
    assert.equal(terms.trainingClubDuringLoan,'northbank');
  }
  for (const share of [null,-1,10001,0.5,'75']) assert.throws(()=>quote({borrowerWageBps:share}),/basis points/);
  for (const borrower of ['eastport','unknown']) assert.throws(()=>quote({borrower}),/different registered/);
  assert.throws(()=>quote({startAt:startAt-1}),/future loan/);
  assert.throws(()=>quote({endAt:request.endAt-1}),/four in-game weeks/);
  assert.throws(()=>quote({endAt:Infinity}),/epoch milliseconds/);
});

function pilotTitle(db) {
  db.exec('CREATE TABLE IF NOT EXISTS fixtures (id TEXT, state TEXT, version INTEGER)');
  const register=sportingRegister(db);
  const [parent,borrower]=[Keypair.generate(),Keypair.generate()];
  const mint=Keypair.generate().publicKey, owner=parent.publicKey;
  const pilot={genesis:'validator',bbMint:'game-bb',sponsor:'operator',players:{[mint]:request.player},
    wallets:{[owner]:'eastport',[borrower.publicKey]:'northbank'},
    loanManagers:{eastport:String(owner),northbank:String(borrower.publicKey)}};
  const sale={...pilot,bb:pilot.bbMint,player:request.player,mint:String(mint),reference:'settled',
    seller:'northbank',buyer:'eastport',terms:{buyer:String(owner)}};
  register.observe(sale);
  const holding={balance:1n,slot:27};
  const zero=PublicKey.default;
  function account(layout,fields) {
    const data=Buffer.alloc(layout.span);
    layout.encode(fields,data);
    return {owner:TOKEN_PROGRAM_ID,data};
  }
  const rpc={getGenesisHash:async()=>pilot.genesis,getMultipleAccountsInfoAndContext:async(keys,options)=>{
    assert.deepEqual(keys,[mint,getAssociatedTokenAddressSync(mint,owner)]);
    assert.equal(options.commitment,'finalized');
    assert.ok([25,27].includes(options.minContextSlot));
    return {context:{slot:holding.slot},value:[
      account(MintLayout,{mintAuthorityOption:0,mintAuthority:zero,supply:1n,decimals:0,isInitialized:true,
        freezeAuthorityOption:0,freezeAuthority:zero}),
      account(AccountLayout,{mint,owner,amount:holding.balance,delegateOption:0,delegate:zero,state:1,
        isNativeOption:0,isNative:0n,delegatedAmount:0n,closeAuthorityOption:0,closeAuthority:zero})]};
  }};
  return {rpc,register,sale,pilot,holding,parent,borrower};
}

test('signed playing minutes follow the locked title through a loan, missed review and return',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'minutes-')),file=join(dir,'world.sqlite');
  const store=openStore(file),db=new DatabaseSync(file);
  t.after(()=>{db.close();store.close();rmSync(dir,{recursive:true,force:true});});
  const {rpc,register,sale,pilot,parent,borrower}=pilotTitle(db);
  // The private CLI uses the real clock and must reject a future kickoff.
  const epoch=Date.UTC(2025,0,1),origin='http://localhost:4173',w=GAME_WEEK_MS;let now=epoch+10;
  store.worldStart(epoch);register.finalize(sale.reference,{slot:25,position:0,effectiveAt:epoch},()=>now);
  const loans=loanAgreements(db,rpc,()=>pilot,()=>now),training=loanTraining(db,()=>pilot,()=>now,rpc);
  const sign=(key,text)=>Buffer.from(ed25519.sign(Buffer.from(text),key.secretKey.slice(0,32))).toString('base64');
  function report(key) {
    const wallet=String(key.publicKey),ticket=training.challenge(wallet,origin);
    return training.read({wallet,nonce:ticket.nonce,signature:sign(key,trainingAccess(origin,wallet,ticket))},origin).players[0];
  }
  const draft=report(parent).promiseOffer,{startWeek,endWeek,...base}=draft;
  const p={...base,role:'rotation',validUntil:startWeek},sig=sign(parent,rolePromiseMessage(origin,p));
  await assert.rejects(training.signPromise({...p,role:'regular'},sig,origin),/exact promise/);
  await assert.rejects(training.signPromise({...p,validUntil:startWeek+1},sig,origin),/exact promise/);
  await assert.rejects(training.signPromise({...p,target:1},sig,origin),/exact signed/);
  await assert.rejects(training.signPromise(p,sign(borrower,rolePromiseMessage(origin,p)),origin),/exact promise/);
  now=startWeek;await assert.rejects(training.signPromise(p,sig,origin),/game week/);now=epoch+10;
  const {id}=await training.signPromise(p,sig,origin);
  assert.deepEqual(await training.signPromise(p,sig,origin),{id});
  const replacement={...draft,skill:'passing'};
  await assert.rejects(training.signPromise(replacement,sign(parent,rolePromiseMessage(origin,replacement)),origin),/already has/);
  const terms=(await loans.propose({...request,startAt:epoch+w,endAt:epoch+6*w})).terms;
  assert.equal(terms.playingTimePromise,id);
  assert.equal(terms.developmentPromise,undefined);
  const inbox=loanInbox(db,()=>now,()=>pilot),wallet=String(borrower.publicKey),ticket=inbox.challenge(wallet,origin);
  const [item]=inbox.list({wallet,nonce:ticket.nonce,signature:sign(borrower,inboxMessage(origin,wallet,ticket))},origin);
  assert.deepEqual(item.playingTimePromise,{id,role:'rotation',target:180,acceptedAt:now});
  await assert.rejects(loans.approve(terms.id,wallet,sign(borrower,loanMessage({...terms,playingTimePromise:undefined}))),/signature/);
  for (const key of [parent,borrower]) await loans.approve(terms.id,String(key.publicKey),sign(key,loanMessage(terms)));
  const experience=leagueExperience(db);
  function fixture(key,offset,minutes,overrides={}) {
    const during=offset>=w && offset<6*w,side=during?0:1;
    const registration={reference:sale.reference,...(during?{loan:terms.id,club:'northbank'}:{club:'eastport'}),...overrides};
    const plans=[0,1].map(i=>({xi:Array.from({length:11},(_,j)=>i+'-'+j)}));
    const state={registrations:{[sale.player]:registration},plans,receivedAt:[epoch,epoch],appearanceApproval:{},
      schedule:{competition:'league',deadlineAt:epoch+offset,kickoffAt:epoch+offset+1},
      result:{score:[1,0],engineVersion:7,performances:plans.map(team=>team.xi.map(playerId=>({playerId}))),unusedBench:[[],[]]}};
    if (minutes==='forfeit') {plans[side]=null;state.result={kind:'forfeit'};}
    else if (minutes===0) state.result.unusedBench[side].push(sale.player);
    else if (minutes) state.result.performances[side].push({playerId:sale.player,minutes,roleTimeMs:{'wideMidfield/winger':minutes*60000}});
    db.prepare('INSERT INTO fixtures(id,version,state) VALUES(?,1,?)').run(key,JSON.stringify(state));
    experience.record(key,state);
  }
  fixture('prior',10,90);fixture('other',15,90,{reference:'different'});fixture('parent',20,60);
  fixture('unlinked',w+5,90,{loan:'unrelated'});
  fixture('later',w+40,60);fixture('bench',w+10,0);fixture('injury',w+20,0);fixture('missed',w+30,'forfeit');
  const progress=key=>report(key).playingTimePromise;
  now=epoch+w+100;
  assert.equal(progress(parent).fixtures,1);assert.equal(progress(parent).pending,true);
  const ruling={fixture:'bench',mint:p.mint,verdict:'fit',source:'evidence_1'};
  assert.equal((await loanApi(new Request(origin+'/api/loans/training/availability',{method:'POST'}),{training})).status,404);
  assert.throws(()=>training.availability({...ruling,fixture:'parent'}),/zero-minute/);
  const config=join(dir,'operator.json');
  writeFileSync(config,JSON.stringify({...pilot,fixtureDb:file,validatorGenesis:pilot.genesis}));
  const recorded=execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/record-availability.mjs',import.meta.url)),
    config,ruling.fixture,ruling.mint,ruling.verdict,ruling.source],{env:{...process.env,BALLERZ_DEVNET_RPC:'http://127.0.0.1:8899'}});
  assert.deepEqual(JSON.parse(recorded),training.availability(ruling));
  assert.throws(()=>training.availability({...ruling,verdict:'injured'}),/Conflicting/);
  assert.throws(()=>training.availability({...ruling,fixture:'injury'}),/reused/);
  training.availability({...ruling,fixture:'injury',verdict:'injured',source:'evidence_2'});
  training.availability({...ruling,fixture:'missed',source:'evidence_3'});
  const mid=progress(parent);assert.deepEqual(progress(borrower),mid);
  assert.equal(mid.fixtures,4);assert.equal(mid.playedMs,120*60000);assert.equal(mid.paused,1);
  assert.equal(JSON.stringify(mid).includes('evidence_'),false);
  fixture('five',2*w,10);fixture('six',3*w,10);fixture('remedy',4*w,60);
  now=epoch+5*w;assert.equal(progress(borrower).misses,1);
  now=terms.endAt+100;fixture('returned',6*w+10,90);
  assert.equal(report(borrower),undefined);
  const after=progress(parent);assert.equal(after.remainingMs,30*60000);assert.equal(after.fixtures,2);
  assert.deepEqual(after.windows,[{playedMs:140*60000,met:false,remedy:false}]);
  fixture('unknown',6*w+20,null);fixture('after-gap',6*w+30,30);
  assert.equal(progress(parent).pending,true);assert.equal(progress(parent).fixtures,2);
  assert.throws(()=>training.availability({...ruling,fixture:'unknown'}),/zero-minute/);
  const correction={mint:p.mint,kind:'fixture',event:'missed',previous:0,verdict:'service',source:'private_008'};
  const rulingFile=join(dir,'ruling.json');writeFileSync(rulingFile,JSON.stringify(correction));
  assert.deepEqual(JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/rule-role-evidence.mjs',import.meta.url)),
    config,rulingFile],{env:{...process.env,BALLERZ_DEVNET_RPC:'http://127.0.0.1:8899'}})),{revision:1});
  assert.deepEqual(training.rule(correction),{revision:1});
  assert.equal(progress(parent).paused,2);
  assert.equal(progress(parent).windows[0].playedMs,200*60000);
  assert.equal(progress(parent).misses,0);
  assert.equal(JSON.stringify(progress(parent)).includes('private_008'),false);
  assert.throws(()=>training.rule({...correction,event:'returned'}),/eligible ruling/);
  assert.throws(()=>training.rule({...correction,verdict:'fit'}),/Stale/);
  training.rule({...correction,previous:1,verdict:'restore',source:'private_009'});
  assert.equal(progress(parent).misses,1);
  assert.equal((await loanApi(new Request(origin+'/api/loans/training/rule',{method:'POST'}),{training})).status,404);
});

test('the original signed promise follows the loan and return with one credit per week across both clubs',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'promise-')),file=join(dir,'world.sqlite');
  const store=openStore(file),db=new DatabaseSync(file);
  t.after(()=>{db.close();store.close();rmSync(dir,{recursive:true,force:true});});
  const {rpc,register,sale,pilot,holding,parent,borrower}=pilotTitle(db);
  const epoch=startAt,origin='http://localhost:4173',w=GAME_WEEK_MS;let now=epoch+10;
  store.worldStart(epoch);register.finalize(sale.reference,{slot:25,position:0,effectiveAt:epoch},()=>now);
  const loans=loanAgreements(db,rpc,()=>pilot,()=>now);
  const desk=()=>loanTraining(db,()=>pilot,()=>now,rpc);
  const training=desk(),sign=(key,text)=>Buffer.from(ed25519.sign(Buffer.from(text),key.secretKey.slice(0,32))).toString('base64');
  function report(k,d=training) {
    const wallet=String(k.publicKey),ticket=d.challenge(wallet,origin);
    return d.read({wallet,nonce:ticket.nonce,signature:sign(k,trainingAccess(origin,wallet,ticket))},origin);
  }
  function complete(k,skill='passing') {
    const r=report(k),p=r.players[0],order={id:randomUUID(),action:'book',wallet:String(k.publicKey),club:r.club,
      week:r.week,skill,player:p.player,mint:p.mint,authority:p.authority,genesis:r.genesis,sponsor:r.sponsor};
    training.submit(order,sign(k,trainingOrder(origin,order)),origin);training.finish(order.id,'completed');
  }
  const p={...report(parent).players[0].promiseOffer,skill:'passing'};
  const sig=sign(parent,developmentPromiseMessage(origin,p));
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const alias=sig.slice(0,85)+alphabet[alphabet.indexOf(sig[85])+1]+'==';
  assert.deepEqual(Buffer.from(alias,'base64'),Buffer.from(sig,'base64'));
  await assert.rejects(training.signPromise(p,alias,origin),/exact signed development promise/);
  await assert.rejects(training.signPromise({...p,skill:'crossing'},sig,origin),/exact promise/);
  await assert.rejects(training.signPromise(p,sig,'https://elsewhere.example'),/exact promise/);
  await assert.rejects(training.signPromise(p,sign(borrower,developmentPromiseMessage(origin,p)),origin),/exact promise/);
  holding.balance=0n;await assert.rejects(training.signPromise(p,sig,origin),/registered owner/);holding.balance=1n;
  const fetch=rpc.getMultipleAccountsInfoAndContext;
  rpc.getMultipleAccountsInfoAndContext=async(...args)=>{const rows=await fetch(...args);now+=w;return rows;};
  await assert.rejects(training.signPromise(p,sig,origin),/terms, game week/);
  now=epoch+10;rpc.getMultipleAccountsInfoAndContext=fetch;
  const [a,b]=await Promise.all([training.signPromise(p,sig,origin),desk().signPromise(p,sig,origin)]);
  assert.deepEqual(a,b);assert.match(a.id,/^[0-9a-f]{64}$/);
  const changed={...p,skill:'crossing'};
  await assert.rejects(training.signPromise(changed,sign(parent,developmentPromiseMessage(origin,changed)),origin),/already has/);
  const terms=(await loans.propose({...request,startAt:epoch+2*w+100,endAt:epoch+9*w})).terms;
  assert.equal(terms.developmentPromise,a.id);
  await assert.rejects(loans.approve(terms.id,String(parent.publicKey),sign(parent,loanMessage({...terms,developmentPromise:undefined}))),/signature/);
  for (const key of [parent,borrower]) await loans.approve(terms.id,String(key.publicKey),sign(key,loanMessage(terms)));
  now=epoch+2*w;complete(parent);
  now=terms.startAt;complete(borrower);
  const progress=(k)=>report(k,desk()).players[0].developmentPromise;
  assert.equal(progress(parent).creditedWeeks,1);assert.deepEqual(progress(borrower),progress(parent));
  now=epoch+3*w;complete(borrower,'crossing');assert.equal(progress(parent).creditedWeeks,1);
  now=p.endWeek;complete(borrower);assert.equal(progress(parent).creditedWeeks,1);
  assert.equal(progress(parent).remedy.remainingWeeks,3);
  now=terms.endAt;assert.equal(report(borrower).players.length,0);
  complete(parent);assert.equal(progress(parent).remedy.remainingWeeks,2);
  const absence={kind:'week',mint:p.mint,event:String(epoch+w),previous:0,verdict:'injured',source:'private_001'};
  assert.throws(()=>training.rule({...absence,event:String(epoch+2*w)}),/completed work/);
  assert.throws(()=>training.rule({...absence,event:String(now)}),/completed training week/);
  training.rule(absence);
  assert.equal(progress(parent).windows[0].endWeek,p.endWeek+w);
  assert.equal(progress(parent).windows[0].creditedWeeks,2);
  const session=db.prepare('SELECT id FROM focused_sessions WHERE week=?').get(p.endWeek);
  const fix={...absence,kind:'session',event:session.id,verdict:'skipped',source:'private_002'};
  training.rule(fix);
  assert.equal(progress(parent).windows[0].creditedWeeks,1);
  const disputed={...absence,event:String(p.endWeek),source:'dispute_001'};
  training.rule(disputed);
  assert.throws(()=>training.rule({...fix,previous:1,verdict:'completed',source:'private_003'}),/full absence/);
  training.rule({...disputed,previous:1,verdict:'available',source:'dispute_002'});
  training.rule({...fix,previous:1,verdict:'completed',source:'private_003'});
  assert.equal(progress(parent).windows[0].creditedWeeks,2);
  assert.equal(JSON.stringify(progress(parent)).includes('private_'),false);
  const late=(await loans.propose({...request,startAt:epoch+14*w,endAt:epoch+19*w})).terms;
  assert.equal(late.developmentPromise,a.id,'a calendar estimate cannot extinguish a signed promise');
  register.observe({...sale,reference:'later-purchase'});register.finalize('later-purchase',{slot:27,position:0,effectiveAt:now},()=>now);
  assert.equal(progress(parent),undefined);
  await assert.rejects(training.signPromise(p,sig,origin),/current designated/);
  const next={...report(parent).players[0].promiseOffer,skill:'passing'};
  assert.equal(next.reference,'later-purchase');
  await loans.propose({...request,startAt:now+1000,endAt:now+5*w});
  assert.equal(report(parent).players[0].promiseOffer,undefined);
  await assert.rejects(training.signPromise(next,sign(parent,developmentPromiseMessage(origin,next)),origin),/loan status/);
});

test('a free incoming loan waits for full repayment and rechecks the borrower at the last approval',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const {rpc,register,sale,pilot,parent,borrower}=pilotTitle(db), now=startAt-1000;
  register.finalize(sale.reference,{slot:25,position:0,effectiveAt:now-1},()=>now);
  const desk=loanAgreements(db,rpc,()=>pilot,()=>now);
  db.exec("CREATE TABLE wage_closings(club,year,arrears); CREATE TABLE world_clock(id,start_at)");
  db.prepare('INSERT INTO world_clock VALUES(1,?)').run(now-2*GAME_YEAR_MS);
  const add=db.prepare('INSERT INTO wage_closings VALUES(?,?,?)');
  add.run('eastport',1,'900');add.run('northbank',1,'0');add.run('northbank',2,'0');
  const terms=(await desk.propose({...request,borrowerWageBps:0})).terms;
  const approve=k=>desk.approve(terms.id,String(k.publicKey),Buffer.from(ed25519.sign(Buffer.from(loanMessage(terms)),k.secretKey.slice(0,32))).toString('base64'));
  await approve(parent);
  const balance=db.prepare("UPDATE wage_closings SET arrears=? WHERE club='northbank' AND year=1");
  for (const overdue of ['100','1']) {
    balance.run(overdue);
    await assert.rejects(desk.propose(request),/overdue wages/);
    await assert.rejects(approve(borrower),/overdue wages/);
    assert.equal(desk.get(terms.id).confirmedAt,null);
  }
  balance.run('0');
  assert.equal((await approve(borrower)).confirmedAt,now);
  balance.run('25');
  assert.equal((await approve(borrower)).confirmedAt,now);
});

test('only the current parent can request the signed arrears clause after four weeks',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const {rpc,register,sale,pilot,parent,borrower,holding}=pilotTitle(db);
  let now=startAt-1;
  register.finalize(sale.reference,{slot:25,position:0,effectiveAt:now},()=>now);
  db.exec('CREATE TABLE wage_closings(club,year,arrears); CREATE TABLE world_clock(id,start_at)');
  db.prepare('INSERT INTO world_clock VALUES(1,?)').run(now);
  const desk=loanAgreements(db,rpc,()=>pilot,()=>now);
  const offer={...request,endAt:startAt+6*GAME_WEEK_MS};
  await assert.rejects(desk.propose({...offer,arrearsRecall:'true'}),/true or false/);
  const ordinary=(await desk.propose(offer)).terms;
  assert.equal(desk.get(ordinary.id).recall,undefined);
  const sign=(key,text)=>Buffer.from(ed25519.sign(Buffer.from(text),key.secretKey.slice(0,32))).toString('base64');
  const terms=(await desk.propose({...offer,arrearsRecall:true})).terms;
  await assert.rejects(desk.approve(terms.id,String(borrower.publicKey),sign(borrower,loanMessage({...terms,arrearsRecall:false}))),/signature/);
  for (const key of [parent,borrower]) await desk.approve(terms.id,String(key.publicKey),sign(key,loanMessage(terms)));
  const wallet=String(parent.publicKey);
  const authority={club:'eastport',wallet,reference:sale.reference};
  const submit=(key=parent,expiresAt=now+120000,message=recallMessage(terms,authority,expiresAt))=>
    desk.requestRecall(terms.id,{wallet:String(key.publicKey),expiresAt,signature:sign(key,message)});
  now=startAt+4*GAME_WEEK_MS-1;
  await assert.rejects(submit(),/window/);
  now++;
  await assert.rejects(submit(borrower),/current parent/);
  await assert.rejects(submit(parent,now),/Refresh/);
  await assert.rejects(submit(parent,now+120000,loanMessage(terms)),/Sign the current recall/);
  await assert.rejects(submit(),/requires recorded overdue/);
  const stale=recallMessage(terms,authority,now+120000);
  register.observe({...sale,reference:'replacement-title'});
  register.finalize('replacement-title',{slot:27,position:0,effectiveAt:now},()=>now);
  await assert.rejects(submit(parent,now+120000,stale),/Sign the current recall/);
  authority.reference='replacement-title';
  db.prepare('INSERT INTO wage_closings VALUES(?,?,?)').run('northbank',1,'1');
  holding.balance=0n;
  await assert.rejects(submit(),/registered owner/);
  holding.balance=1n;
  const prior=rpc.getMultipleAccountsInfoAndContext;
  rpc.getMultipleAccountsInfoAndContext=async(...args)=>{
    const result=await prior(...args);
    db.exec("UPDATE wage_closings SET arrears='0'");
    return result;
  };
  await assert.rejects(submit(),/requires recorded overdue/);
  rpc.getMultipleAccountsInfoAndContext=prior;
  db.exec("UPDATE wage_closings SET arrears='1'");
  const [one,two]=await Promise.all([submit(),submit()]);
  assert.deepEqual(one,two);
  assert.equal(one.recall.status,'pending settlement');
  assert.equal(one.status,'active');
  assert.equal(db.prepare('SELECT count(*) AS n FROM loan_recall_requests').get().n,1);
  now=terms.endAt;
  assert.equal(desk.get(terms.id).recall.status,'closed at loan end');
  await assert.rejects(submit(),/window/);
});

test('a loan quote requires matching finalized title and cannot change sporting rights',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const {rpc,register,sale,pilot,holding}=pilotTitle(db);
  const review=(config=pilot)=>reviewLoan(db,rpc,config,request,()=>startAt);
  await assert.rejects(review(),/finalized player registration/);
  register.finalize(sale.reference,{slot:25,position:0,effectiveAt:startAt-1},()=>startAt);
  const changes=()=>db.prepare('SELECT total_changes() AS count').get().count;
  const before=changes();
  const terms=await review();
  assert.equal(terms.status,'proposal');
  assert.equal(terms.parent,'eastport');
  assert.equal(terms.ownershipReference,sale.reference);
  assert.equal(terms.checkedSlot,27);
  holding.balance=0n;
  await assert.rejects(review(),/registered owner/);
  await assert.rejects(review({...pilot,sponsor:'different'}),/match this pilot/);
  assert.equal(changes(),before);
  holding.balance=1n;
  const snapshot=rpc.getMultipleAccountsInfoAndContext;
  rpc.getMultipleAccountsInfoAndContext=async(...args)=>{
    const evidence=await snapshot(...args);
    register.observe({...sale,reference:'new-purchase'});
    register.finalize('new-purchase',{slot:26,position:0,effectiveAt:startAt},()=>startAt);
    return evidence;
  };
  await assert.rejects(review(),/changed during review/);
});

test('a cutoff decision rechecks parent authority, preserves signed terms and cannot replay a cancelled request',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const {rpc,register,sale,pilot,parent,borrower}=pilotTitle(db);
  let now=startAt-1;
  register.finalize(sale.reference,{slot:25,position:0,effectiveAt:now},()=>now);
  db.exec('CREATE TABLE wage_closings(club,year,arrears); CREATE TABLE world_clock(id,start_at)');
  db.prepare('INSERT INTO world_clock VALUES(1,?)').run(now);
  const desk=loanAgreements(db,rpc,()=>pilot,()=>now);
  const sign=(key,msg)=>Buffer.from(ed25519.sign(Buffer.from(msg),key.secretKey.slice(0,32))).toString('base64');
  const {terms}=await desk.propose({...request,endAt:startAt+6*GAME_WEEK_MS,arrearsRecall:true});
  for (const key of [parent,borrower]) await desk.approve(terms.id,String(key.publicKey),sign(key,loanMessage(terms)));
  const wallet=String(parent.publicKey);
  now=startAt+4*GAME_WEEK_MS;
  db.exec("INSERT INTO wage_closings VALUES('northbank',1,'60')");
  async function submit() {
    const {expiresAt,parent:authority}=desk.get(terms.id).recall;
    const input={wallet,expiresAt,signature:sign(parent,recallMessage(terms,authority,expiresAt))};
    await desk.requestRecall(terms.id,input);
    return input;
  }
  const original=await submit();
  let debt='60',onRead=()=>{};
  const payroll={reconcileCutoff:async()=>{onRead();return ()=>({years:[{arrears:debt}]});}};
  const settle=()=>desk.settleRecall(terms.id,payroll);
  await assert.rejects(settle(),/Record the settlement cutoff/);
  rpc.getSlot=async()=>27;
  rpc.getBlock=async()=>({blockhash:wallet,blockTime:Math.floor(startAt/1000)});
  await desk.captureRecallCutoff();
  onRead=()=>{delete pilot.loanManagers.eastport;};
  assert.equal((await settle()).status,'parent authority changed');
  assert.equal(desk.get(terms.id).status,'active');
  pilot.loanManagers.eastport=wallet;onRead=()=>{};now++;
  await assert.rejects(desk.requestRecall(terms.id,original),/already been settled/);
  const renewed=await submit();
  await desk.captureRecallCutoff();
  debt='0';db.exec("UPDATE wage_closings SET arrears='0'");
  assert.equal((await settle()).status,'cancelled after repayment');
  assert.deepEqual(desk.get(terms.id).terms,terms);
  db.exec("UPDATE wage_closings SET arrears='1'");
  await assert.rejects(desk.requestRecall(terms.id,renewed),/already been settled/);
  now++;await submit();await desk.captureRecallCutoff();
  onRead=()=>{now=terms.endAt;};
  assert.equal((await settle()).status,'closed at loan end');
  assert.equal(db.prepare('SELECT count(*) AS n FROM loan_recall_decisions').get().n,2);
});

test('two designated managers approve one immutable revision and activate once across connections',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'ballerz-loan-'));
  const file=join(directory,'sporting.sqlite');
  const db=new DatabaseSync(file), other=new DatabaseSync(file);
  try {
    const {rpc,register,sale,pilot,holding,parent,borrower}=pilotTitle(db);
    let now=startAt-1000;
    register.finalize(sale.reference,{slot:25,position:0,effectiveAt:now},()=>now);
    const desk=loanAgreements(db,rpc,()=>pilot,()=>now);
    const peer=loanAgreements(other,rpc,()=>pilot,()=>now);
    const signature=(terms,signer)=>Buffer.from(ed25519.sign(Buffer.from(loanMessage(terms)),signer.secretKey.slice(0,32))).toString('base64');
    const approve=(connection,terms,signer)=>connection.approve(terms.id,String(signer.publicKey),signature(terms,signer));
    await assert.rejects(desk.propose({...request,recall:true}),/supported ordinary loan terms/);
    const priorManager=Keypair.generate().publicKey.toBase58();
    register.observe({...sale,reference:'other-sale',terms:{buyer:priorManager}});
    pilot.loanManagers.northbank=priorManager;
    pilot.wallets[priorManager]='northbank';
    await assert.rejects(desk.propose(request),/wallets/);
    pilot.loanManagers.northbank=String(borrower.publicKey);
    const initial=(await desk.propose(request)).terms;
    assert.equal((await peer.propose(request)).terms.id,initial.id);
    const one=await approve(desk,initial,borrower);
    assert.equal(one.borrowerApproved,true);
    assert.equal(one.confirmedAt,null);
    assert.throws(()=>register.observe({...sale,reference:'reassigned-manager',terms:{buyer:String(borrower.publicKey)}}),/club mapping/);
    const revised=(await desk.propose({...request,borrowerWageBps:6500})).terms;
    assert.equal(peer.get(initial.id).status,'superseded');
    await assert.rejects(approve(peer,initial,parent),/replaced/);
    await assert.rejects(peer.approve(revised.id,String(borrower.publicKey),signature(initial,borrower)),/signature/);
    await assert.rejects(approve(peer,revised,Keypair.generate()),/designated manager/);
    await assert.rejects(peer.approve(revised.id,String(parent.publicKey),signature(revised,borrower)),/signature/);
    for (const patch of [{borrowerWageBps:1},{endAt:request.endAt+1},{genesis:'another cluster'},
      {ownerWallet:String(borrower.publicKey)},{ownershipReference:'different'}]) {
      await assert.rejects(peer.approve(revised.id,String(parent.publicKey),signature({...revised,...patch},parent)),/signature/);
    }
    await approve(desk,revised,parent);
    holding.balance=0n;
    await assert.rejects(approve(peer,revised,borrower),/registered owner/);
    holding.balance=1n;
    holding.slot=26;
    await assert.rejects(approve(peer,revised,borrower),/registered owner/);
    holding.slot=27;
    pilot.loanManagers.eastport=String(Keypair.generate().publicKey);
    await assert.rejects(approve(peer,revised,borrower),/wallets/);
    pilot.loanManagers.eastport=String(parent.publicKey);
    assert.equal(desk.get(revised.id).borrowerApproved,false);
    db.exec(`CREATE TABLE activations(id TEXT UNIQUE);
      CREATE TRIGGER count_activations AFTER UPDATE OF confirmedAt ON loan_agreements
      BEGIN INSERT INTO activations VALUES(NEW.id); END;`);
    const [a,b]=await Promise.all([approve(peer,revised,borrower),approve(desk,revised,borrower)]);
    assert.deepEqual(a,b);
    assert.equal(a.ownershipSlot,27);
    assert.equal(a.status,'scheduled');
    assert.equal(a.confirmedAt,now);
    assert.equal(db.prepare('SELECT count(*) AS n FROM activations').get().n,1);
    await assert.rejects(desk.propose(request),/already has an agreement/);
    const following=(await desk.propose({...request,startAt:request.endAt,endAt:request.endAt+4*GAME_WEEK_MS})).terms;
    const later=(await desk.propose({...request,startAt:following.endAt,endAt:following.endAt+4*GAME_WEEK_MS})).terms;
    await Promise.all([approve(peer,later,parent),approve(desk,later,borrower)]);
    assert.equal(peer.get(later.id).status,'scheduled');
    assert.equal(db.prepare('SELECT count(*) AS n FROM activations WHERE id=?').get(later.id).n,1);
    now=startAt;
    assert.equal(peer.get(revised.id).status,'active');
    now=request.endAt;
    assert.equal((await approve(peer,revised,parent)).status,'ended');
    await assert.rejects(approve(peer,following,borrower),/deadline/);
    assert.equal(peer.get(following.id).status,'expired');
  } finally {other.close();db.close();rmSync(directory,{recursive:true,force:true});}
});
