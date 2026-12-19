import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import { randomUUID } from 'node:crypto';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { Keypair } from '@solana/web3.js';
import { ed25519 } from '@noble/curves/ed25519';
import { openStore } from '../src/local-store.js';
import { loanAgreements } from '../src/loan-agreements.js';
import {weeklyTraining,trainingApi} from '../src/weekly-training.js';
import {weekMessage} from '../public/week-message.js';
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
  const weekly=weeklyTraining(db,()=>now),restart=weeklyTraining(peer,()=>now);
  weekly.useMarket(desk.trainingPool);restart.useMarket(other.trainingPool);
  return {weekly,restart,file,epoch,tick:ms=>{now=epoch+ms;},parent,borrower,buyer,config,desk,other,db,read,order,submit,sale,sign,origin,key};
}

function planner(t){
  const w=world(t,['northbank-7','northbank-1','northbank-5','northbank-8']);
  const {parent,weekly,origin,key}=w;
  const view=(manager=parent)=>weekly.view(key(manager));
  const team=manager=>view(manager).teams[0];
  const target=(i,manager)=>{
    const {mint,name,proof}=team(manager).players[i];return {mint,name,proof,skill:'passing'};
  };
  const book=(i,backup,repeat=false,who=parent)=>{
    const {week,now,epoch}=view(who);
    return {action:'book',origin,wallet:key(who),epoch,team:team(who).id,id:randomUUID(),week,expires:now+90000,
      primary:target(i,who),backup:backup===undefined?null:target(backup,who),repeat};
  };
  const stop=({primary,backup,repeat,...order})=>({...order,action:'stop'});
  const send=(order,who=parent,service=weekly)=>service.submit(key(who),origin,{order,signature:w.sign(who,weekMessage(order))});
  for(const {mint} of team().players)
    w.db.prepare('INSERT INTO wage_mint_assessments VALUES(?,180,?,?)').run(mint,'verified',w.epoch);
  return {...w,team,view,book,send,stop};
}

test('weekly worker shares manual workload across connections, repeats offline, cancels and expires without catch-up',t=>{
  const {weekly,restart,team,book,send,stop,parent,order,submit,desk,db,tick,epoch,read}=planner(t);
  const plan=book(0,undefined,true);
  send(plan);send(plan,parent,restart);
  assert.equal(team().available,5);
  const manual=order(parent);
  submit(parent,manual);
  assert.throws(()=>send(book(0)),/allowance/);
  assert.equal(desk.finish(manual.id,'completed').weight,100);
  assert.throws(()=>desk.finish('weekly:'+plan.id+':'+epoch,'completed'),/weekly worker/);
  tick(61000);weekly.tick();restart.tick();
  assert.equal(team().trained,4);
  assert.equal(team().report[0].weight,50);
  assert.equal(team().report[0].skillGain,60);
  assert.equal(team().players[0].remaining,0);
  assert.equal(read(parent).available,4);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM development_results').get().n,5);
  tick(GAME_WEEK_MS);restart.tick();weekly.tick();
  assert.equal(team().available,5);
  const a=book(2);send(a);send(stop(a));send(a);
  assert.equal(team().available,5);
  send(book(3));
  tick(4*GAME_WEEK_MS);restart.tick();
  assert.equal(team().available,5);
  tick(4*GAME_WEEK_MS+60001);weekly.tick();restart.tick();
  assert.equal(team().report[0].weight,100);
  assert.equal(team().players[0].ability,181);
  assert.equal(db.prepare("SELECT count(*) n FROM focused_sessions WHERE status='released'").get().n,2);
  assert.equal(db.prepare("SELECT count(*) n FROM training_progress WHERE event LIKE 'team:%'").get().n,12);
  send({...stop(plan),week:epoch+4*GAME_WEEK_MS,expires:epoch+4*GAME_WEEK_MS+90000});
  assert.equal(team().available,5);
  tick(5*GAME_WEEK_MS);weekly.tick();assert.equal(team().available,6);
});

test('an eligible keeper backup uses its own weight, exact skill and single club slot, skips release capacity',t=>{
  const {weekly,book,send,team,tick,epoch,db}=planner(t);
  send(book(1));
  const a=book(0,1,true);a.backup.skill='handling';send(a);
  send(book(0,1));send(book(2));send(book(2,3));send(book(3));
  assert.equal(team().available,0);
  assert.throws(()=>send(book(3)),/allowance/);
  weekly.absence(a.primary.mint,epoch,'protected rest');
  weekly.absence(book(2).primary.mint,epoch,'injury');
  weekly.absence(book(3).primary.mint,epoch,'injury');
  tick(65000);weekly.tick();weekly.tick();
  const report=team().report;
  assert.equal(team().available,4);
  assert.equal(team().players[0].remaining,2);
  assert.equal(team().players[1].remaining,0);
  assert.equal(report.find(r=>r.skill==='handling').weight,50);
  const sub=report.find(r=>r.skill==='handling');
  assert.equal(sub.name,a.backup.name);
  assert.equal(sub.plannedName,a.primary.name);
  assert.equal(sub.plannedSkill,a.primary.skill);
  assert.equal(sub.backupUsed,true);
  assert.equal(sub.playerId,undefined);
  assert.ok(report.every(r=>!('terms' in r) && !('mint' in r)));
  assert.ok(report.filter(r=>r.status==='skipped').every(r=>!r.backupUsed && r.recordedAt===null));
  for(const reason of ['backup at limit','no backup','backup unavailable','protected rest'])
    assert.ok(report.some(r=>r.note.includes(reason)),reason);
  assert.equal(db.prepare('SELECT count(*) n FROM development_skill_changes').get().n,2);
  send(book(2));
  assert.equal(team().available,3);
});

test('weekly signatures bind the complete plan, wallet, origin, authority, skill, nonce and session',async t=>{
  const {weekly,book,send,view,key,parent,borrower,sign,origin,tick}=planner(t);
  const o=book(0,1,true),signature=sign(parent,weekMessage(o)),wallet=key(parent);
  const post=(order,w=wallet,site=origin)=>trainingApi(new Request(origin+'/api/training',
    {method:'POST',headers:{origin:site},body:JSON.stringify({order,signature})}),weekly,{wallet:w,origin});
  for(const changed of [{repeat:false},{action:'stop'},{backup:null},{primary:o.backup},{week:o.week+1},
    {epoch:1},{origin:'https://other.example'},{reason:'injury'},{weight:100}]){
    assert.equal((await post({...o,...changed})).status,403);
  }
  assert.equal((await post(o,key(borrower))).status,403);
  assert.throws(()=>weekly.submit(wallet,origin,{order:o,signature:{length:64}}),/Sign the exact/);
  assert.equal((await post(o,wallet,'https://other.example')).status,403);
  assert.deepEqual(view(borrower).teams,[]);
  assert.throws(()=>send({...o,primary:{...o.primary,proof:'wrong'}}),/eligible/);
  assert.throws(()=>send({...o,backup:{...o.backup,skill:'finishing'}}),/eligible/);
  assert.throws(()=>send({...o,backup:o.primary}),/eligible/);
  assert.equal((await post(o)).status,200);
  assert.throws(()=>send({...o,repeat:false}),/reference/);
  tick(91000);
  assert.equal((await post(o)).status,403);
  assert.doesNotMatch(JSON.stringify(view()),/signature|salt|ceiling|secret/);
});

test('a loan and sale invalidate saved authority without moving used capacity or replaying development',t=>{
  const {weekly,book,team,view,send,tick,epoch,db,borrower,key,sale,buyer,config,parent}=planner(t);
  send(book(0,undefined,true));
  tick(62000);weekly.tick();
  send(book(0,1,true));
  const terms={parent:'eastport',borrower:'northbank',borrowerWallet:key(borrower)};
  db.prepare(`INSERT INTO loan_agreements(id,mint,startAt,endAt,terms,checkedSlot) VALUES('loan',?,?,?,?,1)`)
    .run('mint-northbank-7',epoch+65000,epoch+200000,JSON.stringify(terms));
  db.exec("UPDATE loan_agreements SET parentSignature='p',borrowerSignature='b',confirmedAt=startAt-1,ownershipSlot=1");
  tick(66000);weekly.tick();
  assert.equal(team().plans.length,0);
  assert.equal(team().available,5);
  assert.equal(team(borrower).players[0].remaining,1);
  send(book(0,undefined,true,borrower),borrower);
  tick(130000);weekly.tick();
  assert.equal(team(borrower).report[0].weight,50);
  assert.equal(team(borrower).available,5);
  tick(200000);weekly.tick();
  assert.equal(view(borrower).teams.length,0);
  assert.equal(team().players[0].remaining,0);
  send(book(1,2,true));
  sale('northbank-7',buyer);config.loanManagers.eastport=key(buyer);
  tick(270000);weekly.tick();
  assert.equal(view(parent).teams.length,0);
  assert.equal(team(buyer).players[0].remaining,0);
  assert.equal(team(buyer).plans.length,0);
  assert.equal(db.prepare("SELECT count(*) n FROM training_progress WHERE mint='mint-northbank-7'").get().n,3);
});

test('worker failure rolls back the entire tick and retry commits each fractional result once',t=>{
  const {weekly,book,send,restart,db,tick,team}=planner(t);
  send(book(0));send(book(0));
  db.exec("CREATE TRIGGER fail_save BEFORE INSERT ON development_skill_changes BEGIN SELECT RAISE(ABORT,'interrupted'); END");
  tick(61000);
  assert.throws(()=>weekly.tick(),/interrupted/);
  assert.equal(team().trained,0);assert.equal(team().report[0].status,'reserved');
  db.exec('DROP TRIGGER fail_save');
  restart.tick();weekly.tick();
  assert.deepEqual(team().report.map(r=>r.skillGain),[60,120]);
  assert.equal(team().trained,4);
});

test('18 game weeks preserve equal keeper and outfield progress with or without duplicate ticks',t=>{
  const {weekly,restart,book,send,tick,db}=planner(t);
  for(const i of [0,1])for(let j=0;j<2;j++)send(book(i,undefined,true));
  // Fixed seed selects the competing worker and the number of replays.
  let seed=1402;
  for(let w=0;w<18;w++){
    tick(w*GAME_WEEK_MS+1);weekly.tick();
    tick(w*GAME_WEEK_MS+70000);
    seed=(1664525*seed+1013904223)>>>0;
    for(let j=0;j<=seed%4;j++)(j%2?weekly:restart).tick();
  }
  const gain=mint=>db.prepare('SELECT sum(gain) total FROM training_progress WHERE mint=?').get(mint).total;
  for(const mint of ['mint-northbank-1','mint-northbank-7']){
    assert.equal(gain(mint),9720);
    assert.equal(18*(360+120+120)-gain(mint),1080);
  }
  assert.equal(gain('mint-northbank-5'),6480);
  assert.equal(db.prepare('SELECT count(*) n FROM focused_sessions').get().n,72);
});

test('office training respects coach boundaries, revoked managers, payroll linkage and starter injuries',t=>{
  const {parent,borrower,buyer,weekly,key,db,send,view,origin,tick,team,epoch,order,submit,desk}=planner(t);
  const c={id:'local',name:'Vale',owner:key(parent),manager:key(borrower),coach:key(buyer)};
  const update=()=>db.prepare('INSERT OR REPLACE INTO office_clubs VALUES(?,?,?,?)').run(c.id,c.owner,'vale',JSON.stringify(c));
  update();
  db.prepare('INSERT INTO starter_teams VALUES(?,?)').run(c.id,JSON.stringify({active:true,
    roster:[0,1].map(i=>({kind:'club-bound',id:'bound-local-s'+i,name:'Starter '+i,position:'GK',ability:200})),
    absence:{'bound-local-s0':'injury'}}));
  assert.deepEqual(view(buyer).teams,[]);
  const local=team(borrower);
  assert.equal(local.players[0].ability,200);
  assert.equal(local.players[0].absence,'injury');
  const target=({mint,proof,name})=>({mint,proof,name,skill:'handling'});
  const o={action:'book',origin,wallet:c.manager,epoch:0,team:local.id,id:randomUUID(),week:epoch,
    expires:epoch+90000,primary:target(local.players[0]),backup:target(local.players[1]),repeat:true};
  assert.throws(()=>send({...o,wallet:c.coach},buyer),/wallet/);
  send(o,borrower);
  c.coach=null;update();
  tick(61000);weekly.tick();
  assert.equal(team(borrower).report[0].weight,100);
  assert.equal(team(borrower).report[0].skillGain,120);
  assert.equal(team(borrower).report[0].note,'injury · backup Starter 1');
  const run=team(borrower).report[0];
  assert.equal(run.name,'Starter 1');
  assert.equal(run.plannedName,'Starter 0');
  assert.equal(run.playerId,local.players[1].playerId);
  assert.equal(run.trainingId,local.players[1].mint);
  assert.equal(run.recordedAt,epoch+61000);
  assert.ok(!JSON.stringify(run).includes(c.manager));
  assert.equal(team(borrower).available,5);
  const second={...o,id:randomUUID(),repeat:false};send(second,borrower);
  db.prepare('INSERT INTO office_versions VALUES(?,1)').run(c.manager);
  tick(125000);weekly.tick();
  assert.equal(team(borrower).plans.length,0);
  assert.equal(team(borrower).available,5);
  db.exec("INSERT INTO office_payroll_links VALUES('local','eastport')");
  assert.equal(view().teams[1].available,5);
  const manual=order(parent);submit(parent,manual);
  weekly.absence(manual.mint,epoch,'injury');
  assert.equal(desk.finish(manual.id,'completed').status,'skipped');
  assert.throws(()=>weekly.absence(manual.mint,epoch-1,'fit'));
  c.pending={};update();assert.deepEqual(view(borrower).teams,[]);
});

test('combining office and registered allowances after booking cannot settle a seventh session',t=>{
  const {weekly,db,book,send,order,parent,submit,desk,epoch,tick,team}=planner(t);
  const manual=order(parent);submit(parent,manual);
  send(book(1,2));
  for(let i=0;i<6;i++){
    db.prepare(`INSERT INTO focused_sessions VALUES(?,?,?,?,'local','w','a','passing','proof','completed',100,?)`)
      .run('session'+i,'player'+i,'mint'+i,epoch,epoch);
  }
  db.exec("INSERT INTO office_payroll_links VALUES('local','eastport')");
  assert.equal(desk.finish(manual.id,'completed').status,'skipped');
  tick(62000);weekly.tick();
  assert.equal(team().report[0].note,'Club at weekly limit');
  assert.equal(team().players[1].remaining,2);
  assert.equal(team().available,0);
});

test('unassessed titles get no invented readings, issued caps and retired players survive restart',t=>{
  const {weekly,restart,db,book,send,tick,team,view}=planner(t);
  db.exec(`DELETE FROM wage_mint_assessments WHERE mint='mint-northbank-1';
    INSERT INTO prospect_issues VALUES('mint-northbank-7','ref','{"skills":[["passing",12]]}',181,
      'secret salt','commitment','private wire',1,'batch','request')`);
  send(book(0,undefined,true));send(book(1));
  tick(63000);weekly.tick();
  assert.equal(team().players[1].ability,null);
  assert.equal(team().report.find(r=>r.gain===null).weight,100);
  assert.equal(db.prepare('SELECT beforeMilli FROM development_skill_changes').get().beforeMilli,12000);
  assert.doesNotMatch(JSON.stringify(view()),/secret salt|private wire|ceiling/);
  for(let i=1;i<5;i++){
    tick(i*GAME_WEEK_MS);weekly.tick();
    tick(i*GAME_WEEK_MS+61000);restart.tick();
  }
  assert.equal(team().players[0].ability,181);
  assert.equal(team().report[0].gain,0);
  db.exec("INSERT INTO career_year_ends VALUES('mint-northbank-7',1,39,100,1,'{}')");
  restart.tick();
  assert.equal(team().plans.length,0);
  assert.ok(!team().players.some(p=>p.mint==='mint-northbank-7'));
});

test('private operator command accepts a current rest day and rejects a stale week',t=>{
  const {db,file,epoch}=planner(t);
  db.exec(`INSERT INTO office_clubs VALUES('c','w','club','{"id":"c","owner":"w"}');
    INSERT INTO starter_teams VALUES('c','{"active":true,"absence":{},"roster":[{"kind":"club-bound","id":"bound-c-s0"}]}')`);
  const script=fileURLToPath(new URL('../scripts/training-absence.mjs',import.meta.url));
  const run=week=>spawnSync(process.execPath,[script,file,'bound-c-s0',String(week),'protected rest']);
  assert.notEqual(run(epoch).status,0);
  const now=Date.now();
  const week=epoch+Math.floor((now-epoch)/GAME_WEEK_MS)*GAME_WEEK_MS;
  assert.equal(run(week).status,0);
  assert.equal(db.prepare('SELECT reason FROM training_absences').get().reason,'protected rest');
});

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
