import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureApi,playDueFixtures } from '../src/fixtures.js';
import { openStore } from '../src/local-store.js';
import { TEAM_SHEET_LOCK_MS } from '../src/world-clock.js';
import { Keypair } from '@solana/web3.js';
import { purchaseListing } from '../src/player-transfer.js';
import { indexTransfers } from '../src/registration-index.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GAME_WEEK_MS } from '../src/world-clock.js';
import { loanAgreements } from '../src/loan-agreements.js';
import { approveFixture } from '../src/fixture-appearance.js';
import {leagueExperience,weeklyExperience} from '../src/league-experience.js';
import {playingTimeProgress} from '../src/playing-time-progress.js';

const start=Date.UTC(2027,0,1);
const first=start+3600000;
const sale={reference:'purchase-1',player:'northbank-7',mint:'winger',bb:'test-bb',sponsor:'operator',
  genesis:'validator',seller:'northbank',buyer:'eastport',terms:{}};
async function call(db,path,time,token,body) {
  const res=await fixtureApi(new Request('http://local/api/fixtures'+path,{
    method:body===undefined?'GET':'POST',headers:token?{Authorization:'Bearer '+token}:{},body:JSON.stringify(body)
  }),db,{worldStart:start,receivedAt:time});
  return {status:res.status,data:await res.json()};
}
async function fixture(db,deadline) {
  const {id,key}= (await call(db,'',start,null,{kickoffAt:deadline+TEAM_SHEET_LOCK_MS})).data;
  const {data}=await call(db,'/'+id,start,key);
  const away=(await call(db,'/'+id+'/join',start,data.invite,{})).data.key;
  return {id,home:key,away,defaults:data.defaults};
}
const requestSale=(db,reference,slot,effectiveAt,indexedAt,position=0)=>
  db.registration.finalize(reference,{slot,effectiveAt,position},()=>indexedAt);

// Seed a persisted agreement in the format shipped by #153. The validator journey
// exercises its creation and both real manager signatures through the normal entry points.
function persistedLoan(t) {
  const directory=mkdtempSync(join(tmpdir(),'ballerz-loan-fixtures-'));
  const filename=join(directory,'sporting.sqlite');
  let now=start;
  let db=openStore(filename,()=>now);
  const ledger=new DatabaseSync(filename);
  loanAgreements(ledger,null,()=>({}),()=>now);
  db.registration.observe(sale);
  requestSale(db,sale.reference,1,start-1000,start);
  const begins=first, ends=begins+4*GAME_WEEK_MS;
  const terms={id:'private-review-link',player:sale.player,borrower:'northbank'};
  ledger.prepare(`INSERT INTO loan_agreements(id,mint,startAt,endAt,terms,checkedSlot,parentSignature,borrowerSignature,
    confirmedAt,ownershipSlot) VALUES(?,?,?,?,?,3,'parent','borrower',?,3)`).run(
    terms.id,sale.mint,begins,ends,JSON.stringify(terms),start);
  t.after(()=>{db.close();ledger.close();rmSync(directory,{recursive:true,force:true});});
  const accounts={mint:Keypair.generate().publicKey,owners:[Keypair.generate().publicKey,Keypair.generate().publicKey]};
  return {begins,ends,ledger,get db(){return db;},restart(at){now=at;db.close();db=openStore(filename,()=>now);},
    record(remaining,at=start) {
      const config={genesis:sale.genesis,bbMint:sale.bb,sponsor:sale.sponsor,players:{[sale.mint]:sale.player}};
      return loanAgreements(ledger,null,()=>config,()=>at).buyers.record({mint:sale.mint,remaining});
    },
    balance:()=>ledger.prepare('SELECT remaining,revision,results FROM transfer_discipline WHERE mint=?').get(sale.mint),
    services:()=>ledger.prepare('SELECT fixture,eligible,served FROM suspension_locks ORDER BY deadline,fixture').all(),
    setWorld:()=>db.worldStart(start),
    approve:(game,league=false)=>approveFixture(db,accounts,game.id,start,{league}),
    minutes:()=>ledger.prepare('SELECT minutes FROM sporting_loan_minutes WHERE agreement=?').all(terms.id).map(r=>r.minutes)};
}
const hasPlayer=(view,side)=>view.clubs[side].squad.some(p=>p.id===sale.player);
const offerView=async(db,game,now)=>(await call(db,'/'+game.id,now,game.home)).data;

// Drive final writes through the same versioned store as the match worker. The
// browser/validator journey also completes a real engine match.
function finish(pilot,game,time,kind,extra={}) {
  const row=pilot.db.read(game.id), state=JSON.parse(row.state);
  state.result={score:[1,0],engineVersion:'test',performances:state.plans.map(plan=>(plan?.xi ?? []).map(playerId=>({playerId}))),
    timeline:[],...extra,...(kind && {kind})};
  assert.ok(pilot.db.update(game.id,row.version,state,time));
  assert.equal(pilot.db.update(game.id,row.version,state,time),false);
  return state;
}
async function submitBoth(pilot,game,time) {
  const view=await offerView(pilot.db,game,time);
  for (const [side,key] of [game.home,game.away].entries())
    assert.equal((await call(pilot.db,'/'+game.id+'/ready',time,key,view.defaults[side])).status,200);
}

test('engine-backed loan season',async t=>{
  const pilot=persistedLoan(t),{ledger,begins}=pilot;
  pilot.setWorld();
  const terms=JSON.parse(ledger.prepare('SELECT terms FROM loan_agreements').get().terms);
  terms.playingTimePromise='proof';
  ledger.prepare('UPDATE loan_agreements SET terms=?').run(JSON.stringify(terms));
  pilot.restart(start);
  const progress=()=>playingTimeProgress(ledger,{id:'proof',recordedAt:start},{...sale,role:'regular',club:sale.buyer},begins+GAME_WEEK_MS);
  for(let i=0;i<6;i++) {
    const lock=begins+(i+1)*3600000;
    const game=await fixture(pilot.db,lock);
    pilot.approve(game,true);
    await submitBoth(pilot,game,start+10);
    const row=pilot.db.read(game.id);
    assert.ok(pilot.db.update(game.id,row.version,{...JSON.parse(row.state),matchSeed:42+i}));
    await playDueFixtures(pilot.db,lock+TEAM_SHEET_LOCK_MS);
    await playDueFixtures(pilot.db,lock+TEAM_SHEET_LOCK_MS+900000);
    const evidence=ledger.prepare('SELECT kind,playedMs FROM playing_time_evidence WHERE fixture=? AND mint=?').get(game.id,sale.mint);
    assert.equal(evidence.kind,'played');
    assert.equal(progress().pending,false);
  }
  const done=progress();
  assert.equal(done.windows[0].playedMs,540*60000);
  assert.equal(done.windows.length,1);
});

test('unused bench evidence requires the complete league report and locked loan registration',t=>{
  const p=persistedLoan(t);p.setWorld();const journal=leagueExperience(p.ledger);
  const xi=[0,1].map(side=>Array.from({length:11},(_,i)=>side+'-'+i));
  const state={appearanceApproval:{},schedule:{competition:'league',kickoffAt:first+100,deadlineAt:first+1},
    plans:xi.map(players=>({xi:players})),receivedAt:[start,start],registrations:{[sale.player]:{club:'northbank',reference:sale.reference,loan:'private-review-link'}},
    result:{engineVersion:7,score:[1,0],unusedBench:[[sale.player],[]],performances:xi.map(team=>team.map(playerId=>({playerId})))}};
  for (const [i,change] of [
    s=>delete s.result.unusedBench,s=>s.result.performances[0].pop(),s=>s.result.performances[1].push({playerId:sale.player}),
    s=>s.registrations[sale.player].reference='unknown',s=>s.registrations[sale.player].returnPending=true,
    s=>s.registrations[sale.player].suspended=true,s=>s.registrations[sale.player].disciplinePending=true,
    s=>s.schedule.competition='friendly',s=>s.schedule.playtestKickoffAt=first,s=>s.result.kind='abandoned',
    s=>s.schedule.deadlineAt=start,s=>s.result.unusedBench.reverse(),s=>s.receivedAt[1]=first+1,s=>delete s.result.score,
    s=>s.registrations[sale.player].loan='other-agreement',s=>s.schedule.deadlineAt=first,s=>s.schedule.deadlineAt=p.ends+1
  ].entries()) {const candidate=structuredClone(state);change(candidate);journal.record('excluded-'+i,candidate);}
  journal.record('complete',state);journal.record('complete',state);
  assert.deepEqual(p.ledger.prepare('SELECT * FROM loan_unused_bench').all().map(row=>({...row})),
    [{fixture:'complete',mint:sale.mint,agreement:'private-review-link',club:'northbank',kickoffAt:first+100}]);
});

test('only designated league appearances credit the same title across a loan return, once per fixture',async t=>{
  const p=persistedLoan(t);p.setWorld();p.restart(start);
  p.ledger.prepare('INSERT INTO scout_orders VALUES(?,?,?)').run('scouting-club',sale.mint,start);
  const end=p.ends,week=start+4*GAME_WEEK_MS;
  const before=await fixture(p.db,end-TEAM_SHEET_LOCK_MS-1000);
  const after=await fixture(p.db,end+60000);
  const friendly=await fixture(p.db,end+70000);
  const forfeit=await fixture(p.db,end+80000);
  for (const game of [before,after,forfeit]) p.approve(game,true);
  p.approve(friendly);
  const credit=()=>leagueExperience(p.ledger).week(sale.mint,week);
  async function played(game,side,role,duration,at) {
    await submitBoth(p,game,start+1);
    const performances=[[],[]];
    performances[side].push({playerId:sale.player,minutes:duration,roleTimeMs:{[role]:duration*60000}});
    return finish(p,game,at,null,{performances});
  }
  const match=await played(before,0,'wideMidfield/winger',60,end-1);
  for (const manager of [before.home,before.away]) {
    const {data}=await call(p.db,'/'+before.id,end,manager);
    const performance=data.result.performances[0].find(player=>player.playerId===sale.player);
    assert.equal(performance.minutes,60);
    assert.equal(Object.hasOwn(performance,'roleTimeMs'),false);
  }
  assert.equal(match.result.performances[0][0].roleTimeMs['wideMidfield/winger'],3600000);
  const row=p.db.read(before.id);
  assert.ok(p.db.update(before.id,row.version,match,end));
  p.restart(end+1);
  await played(after,1,'centralMidfield/central-midfielder',60,end+3600000);
  await played(friendly,1,'centralMidfield/central-midfielder',90,end+3700000);
  finish(p,forfeit,end+3800000,'double-forfeit');
  assert.deepEqual(p.ledger.prepare('SELECT fixture FROM scout_evidence ORDER BY observed').all().map(r=>r.fixture),
    [before.id,after.id]);
  assert.deepEqual(credit().roles.map(r=>r.creditedMs),[2700000,2700000]);
  assert.deepEqual([credit().playedMs,credit().creditedMs],[7200000,5400000]);
  assert.equal(leagueExperience(p.ledger).week(sale.mint,week+GAME_WEEK_MS).creditedMs,0);
});

test('role credit retains fractions and the weekly cap independently of observation order',()=>{
  const row=(family,role,playedMs)=>({family,role,playedMs});
  const quiet=row('goalkeeper','goalkeeper',1800000);
  const busy={...quiet,saves:12,shots:4};
  assert.deepEqual(weeklyExperience([quiet]),weeklyExperience([busy]));
  assert.equal(weeklyExperience([quiet]).creditedMs,30*60000);
  const rows=[quiet,row('wideForward','winger',3600001),row('striker','poacher',1900000)];
  const report=weeklyExperience(rows);
  assert.deepEqual(weeklyExperience([...rows].reverse()),report);
  assert.equal(report.roles.reduce((sum,r)=>sum+r.creditedMs,0),5400000);
});

test('the private operator alone designates league fixtures before lock and accelerated controls stay closed',async t=>{
  const p=persistedLoan(t);p.setWorld();
  const fake=await call(p.db,'',start,null,{kickoffAt:first,competition:'league'});
  const view=await call(p.db,'/'+fake.data.id,start,fake.data.key);
  assert.equal(view.data.schedule.competition,undefined);
  const game=await fixture(p.db,first);
  const accounts={mint:Keypair.generate().publicKey,owners:[Keypair.generate().publicKey,Keypair.generate().publicKey]};
  assert.throws(()=>approveFixture(p.db,accounts,game.id,first,{league:true}),/lineup lock/);
  approveFixture(p.db,accounts,game.id,start,{league:true});
  approveFixture(p.db,accounts,game.id,first,{league:true});
  for (const action of ['kickoff-now','fast-forward']) {
    const request=new Request('http://local/api/fixtures/'+game.id+'/'+action,{method:'POST',headers:{Authorization:'Bearer '+game.home}});
    const response=await fixtureApi(request,p.db,{worldStart:start,receivedAt:start,playtest:true});
    assert.equal(response.status,403);
  }
});

test('suspension follows the mint across a loan return and resale; a missed deadline cannot serve twice',async t=>{
  const pilot=persistedLoan(t), end=pilot.ends;
  pilot.restart(start);
  const borrower=await fixture(pilot.db,end), parent=await fixture(pilot.db,end+5);
  const future=await fixture(pilot.db,end+100), friendly=await fixture(pilot.db,end+50);
  for (const g of [borrower,parent,future]) pilot.approve(g);
  await submitBoth(pilot,borrower,start+1);
  const stale=pilot.db.read(borrower.id);
  pilot.record(2,start+2);
  assert.equal(pilot.db.update(borrower.id,stale.version,JSON.parse(stale.state)),false);
  const excluded=await offerView(pilot.db,borrower,start+3);
  assert.equal(excluded.ready[0],false);
  assert.equal(excluded.fixtureSuspensions[0].player,sale.player);
  assert.ok(!hasPlayer(excluded,0) && !hasPlayer(excluded,1));
  assert.equal((await call(pilot.db,'/'+borrower.id+'/ready',start+3,borrower.home,JSON.parse(stale.state).plans[0])).status,400);
  assert.ok(hasPlayer(await offerView(pilot.db,friendly,start+3),1));
  for (const g of [borrower,parent,future]) await submitBoth(pilot,g,start+4);
  pilot.restart(end+10);
  finish(pilot,parent,end+11);
  assert.equal(pilot.balance().remaining,2);
  const state=finish(pilot,borrower,end+12);
  assert.equal(pilot.balance().remaining,1);
  const replay=pilot.db.read(borrower.id);
  assert.ok(pilot.db.update(borrower.id,replay.version,{...state,appearanceReceipt:{payments:[]}},end+13));
  assert.equal(pilot.balance().remaining,1);
  pilot.db.registration.observe({...sale,reference:'resale',seller:'eastport',buyer:'northbank'});
  requestSale(pilot.db,'resale',2,end+14,end+15);
  await submitBoth(pilot,future,end+20);
  finish(pilot,future,end+101);
  assert.equal(pilot.balance().remaining,0);
  assert.deepEqual(pilot.services().map(r=>[r.eligible,r.served]),[[1,1],[0,0],[1,1]]);
  const next=await fixture(pilot.db,end+500);
  pilot.approve(next);
  assert.ok(hasPlayer(await offerView(pilot.db,next,end+102),0));
});

test('an incomplete performance report leaves the suspension outstanding for reconciliation',async t=>{
  const pilot=persistedLoan(t);
  pilot.restart(start);
  pilot.record(1);
  const game=await fixture(pilot.db,pilot.begins);
  pilot.approve(game);
  await submitBoth(pilot,game,start+1);
  finish(pilot,game,pilot.begins+1,null,{performances:[[],[]]});
  assert.equal(pilot.balance().remaining,1);
  assert.deepEqual(pilot.services().map(row=>row.served),[0]);
  const future=await fixture(pilot.db,pilot.begins+200);
  pilot.approve(future);
  assert.ok((await offerView(pilot.db,future,pilot.begins+2)).fixtureSuspensions[0].pending);
  const other='northbank-3';
  pilot.db.registration.observe({...sale,mint:'defender',player:other,reference:'defender-sale'});
  await submitBoth(pilot,future,pilot.begins+3);
  finish(pilot,future,pilot.begins+201,null,{performances:[[],[]],timeline:[{type:'red-card',playerId:other}]});
  assert.equal(pilot.ledger.prepare('SELECT results FROM transfer_discipline WHERE mint=?').get('defender').results,-1);
});

test('a borrower lock awaiting a ruling preserves priority when the loan ends',async t=>{
  const pilot=persistedLoan(t),end=pilot.ends;
  pilot.restart(start);
  const dismissal=await fixture(pilot.db,pilot.begins+1);
  pilot.approve(dismissal);
  finish(pilot,dismissal,pilot.begins+2,'abandoned',{timeline:[{type:'red-card',playerId:sale.player}]});
  const borrower=await fixture(pilot.db,end),parent=await fixture(pilot.db,end+10);
  for (const game of [borrower,parent]) {pilot.approve(game);await submitBoth(pilot,game,end-2);}
  pilot.record(2,end+1);
  finish(pilot,parent,end+11);
  finish(pilot,borrower,end+12);
  assert.equal(pilot.balance().remaining,2);
  assert.deepEqual(pilot.services().map(row=>[row.eligible,row.served]),[[1,0],[0,0]]);
});

test('upgrading an existing ruling preserves locked sheets and enforces the balance on open sheets',async t=>{
  const pilot=persistedLoan(t);
  pilot.restart(start);
  const locked=await fixture(pilot.db,pilot.begins+10), open=await fixture(pilot.db,pilot.begins+100);
  for (const g of [locked,open]) {pilot.approve(g);await submitBoth(pilot,g,start+1);}
  const original=pilot.db.read(locked.id);
  // Recreate the schema and a verified balance written by the previous release.
  pilot.ledger.exec('ALTER TABLE transfer_discipline DROP COLUMN ruling');
  pilot.ledger.prepare('INSERT INTO transfer_discipline VALUES(?,?,?,0,7)').run(sale.mint,1,start);
  pilot.restart(pilot.begins+11);
  assert.deepEqual(pilot.db.read(locked.id),original);
  const view=await offerView(pilot.db,open,pilot.begins+11);
  assert.ok(!view.ready[0] && !hasPlayer(view,0));
  finish(pilot,locked,pilot.begins+12);
  assert.equal(pilot.balance().remaining,1);
  await submitBoth(pilot,open,pilot.begins+13);
  finish(pilot,open,pilot.begins+101);
  assert.equal(pilot.balance().remaining,0);
  assert.equal(pilot.balance().revision,8);
});

test('a manager cannot serve a suspension by bringing forward a playtest kickoff or scheduling AI opposition',async t=>{
  const pilot=persistedLoan(t);
  pilot.restart(start);
  pilot.record(1);
  const game=await fixture(pilot.db,pilot.begins+100);
  pilot.approve(game);
  await submitBoth(pilot,game,pilot.begins+1);
  const response=await fixtureApi(new Request('http://local/api/fixtures/'+game.id+'/kickoff-now',{
    method:'POST',headers:{Authorization:'Bearer '+game.home}
  }),pilot.db,{worldStart:start,receivedAt:pilot.begins+2,playtest:true});
  assert.equal(response.status,200);
  await playDueFixtures(pilot.db,pilot.begins+900000);
  assert.ok(JSON.parse(pilot.db.read(game.id).state).result.engineVersion);
  assert.equal(pilot.balance().remaining,1);
  const {data:ai}=await call(pilot.db,'',start,null,{opponent:'computer',kickoffAt:pilot.ends});
  assert.throws(()=>pilot.approve(ai),/two-manager/);
  assert.deepEqual(pilot.services(),[]);
});

test('a recall preserves suspension service at the borrower deadline through a worker restart',async t=>{
  const pilot=persistedLoan(t);
  pilot.restart(start);
  const at=pilot.begins+GAME_WEEK_MS;
  const locked=await fixture(pilot.db,at), missed=await fixture(pilot.db,at+1), later=await fixture(pilot.db,at+10);
  pilot.record(2);
  for (const game of [locked,missed,later]) {pilot.approve(game);await submitBoth(pilot,game,start+2);}
  pilot.db.registration.recall('private-review-link',at);
  pilot.restart(at+2);
  finish(pilot,locked,at+3);
  finish(pilot,missed,at+4);
  assert.equal(pilot.balance().remaining,1);
  finish(pilot,later,at+11);
  assert.equal(pilot.balance().remaining,0);
  assert.deepEqual(pilot.services().map(r=>r.served),[1,0,1]);
});

test('delay retains a suspension lock; postponement releases it without serving or reviving a missed deadline',async t=>{
  const pilot=persistedLoan(t), end=pilot.ends;
  pilot.restart(start);
  pilot.setWorld();
  pilot.record(1);
  const original=await fixture(pilot.db,end), missed=await fixture(pilot.db,end+10), next=await fixture(pilot.db,end+11);
  for (const g of [original,missed,next]) {pilot.approve(g);await submitBoth(pilot,g,start+1);}
  const later=end+3*TEAM_SHEET_LOCK_MS;
  assert.equal(pilot.db.registration.reschedule(original.id,'delay',later,end+2).deadlineAt,end);
  assert.ok((await offerView(pilot.db,original,end+3)).ready.every(Boolean));
  assert.throws(()=>pilot.db.registration.reschedule(original.id,'postpone',later,end+4),/later kickoff/);
  const replacement=pilot.db.registration.reschedule(original.id,'postpone',later+100,end+10);
  assert.equal(replacement.deadlineAt,later+100-TEAM_SHEET_LOCK_MS);
  assert.deepEqual((await offerView(pilot.db,original,end+10)).ready,[false,false]);
  finish(pilot,missed,end+12);
  assert.equal(pilot.balance().remaining,1);
  finish(pilot,next,end+13);
  assert.equal(pilot.balance().remaining,0);
  assert.deepEqual(pilot.services().map(r=>r.served),[0,0,1]);
});

test('forfeits, abandonment, friendlies and an old disciplinary ruling cannot serve a new suspension',async t=>{
  const pilot=persistedLoan(t);
  pilot.restart(start);
  pilot.record(2);
  let when=pilot.begins+100;
  for (const kind of ['forfeit','double-forfeit','abandoned','double-abandonment','friendly','superseded']) {
    const game=await fixture(pilot.db,when);
    if (kind!=='friendly') pilot.approve(game);
    if (['friendly','superseded'].includes(kind)) await submitBoth(pilot,game,start+2);
    if (kind==='superseded') pilot.record(3,when+1);
    finish(pilot,game,when+2,['friendly','superseded'].includes(kind)?null:kind);
    assert.equal(pilot.balance().remaining,kind==='superseded'?3:2);
    when+=100;
  }
  const game=await fixture(pilot.db,when);
  pilot.approve(game);
  pilot.record(0,when-2);
  finish(pilot,game,when+1,'abandoned',{timeline:[{type:'red-card',playerId:sale.player}]});
  assert.equal(pilot.balance().results,-1);
  const next=await fixture(pilot.db,when+100);
  pilot.approve(next);
  const view=await offerView(pilot.db,next,when+2);
  assert.ok(view.fixtureSuspensions[0].pending);
  assert.equal(hasPlayer(view,0),false);
  pilot.record(1,when+3);
  assert.equal((await offerView(pilot.db,next,when+4)).fixtureSuspensions[0].pending,false);
});

test('confirmed loans project at strict sheet cutoffs, including after upgrade and resale',async t=>{
  const pilot=persistedLoan(t);
  const {begins,ends}=pilot;
  const past=await fixture(pilot.db,start+1000);
  const before=await fixture(pilot.db,begins);
  const during=await fixture(pilot.db,begins+1);
  const last=await fixture(pilot.db,ends);
  const after=await fixture(pilot.db,ends+1);
  const frozen=pilot.db.read(past.id);
  const stale=pilot.db.read(during.id);
  pilot.restart(start+1500);
  const {db}=pilot;
  assert.deepEqual(db.read(past.id),frozen);
  assert.equal(db.update(during.id,stale.version,JSON.parse(stale.state)),false);
  for (const [game,owner] of [[before,1],[during,0],[last,0],[after,1]]) {
    const view=await offerView(db,game,start+1500);
    assert.ok(hasPlayer(view,owner));
    assert.equal(hasPlayer(view,1-owner),false);
    assert.ok(!JSON.stringify(view).includes('private-review-link'));
  }
  const fresh=await fixture(db,begins+2000);
  const home=await offerView(db,fresh,start+1500);
  for (const [i,key] of [fresh.home,fresh.away].entries())
    assert.equal((await call(db,'/'+fresh.id+'/ready',start+2000,key,home.defaults[i])).status,200);
  const kickoff=when=>fixtureApi(new Request('http://local/api/fixtures/'+fresh.id+'/kickoff-now',{
    method:'POST',headers:{Authorization:'Bearer '+fresh.home}
  }),db,{worldStart:start,receivedAt:when,playtest:true});
  assert.equal((await kickoff(begins-1)).status,409);
  assert.equal((await kickoff(begins+1)).status,200);
  const live=db.read(fresh.id);
  assert.ok(JSON.parse(live.state).live.checkpoint.teams[0].players.some(p=>p.id===sale.player));
  db.registration.observe({...sale,reference:'sale-to-borrower',seller:'eastport',buyer:'northbank'});
  requestSale(db,'sale-to-borrower',2,begins+10,begins+20);
  assert.deepEqual(db.read(fresh.id),live);
  assert.ok((await offerView(db,last,begins+20)).fixtureLoans.some(p=>p.player===sale.player));
  assert.ok(hasPlayer(await offerView(db,after,begins+20),0));
});

test('locked borrower starts hold a return until the last result; missed ticks preserve earlier cutoffs',async t=>{
  const pilot=persistedLoan(t);
  const {begins,ends}=pilot;
  pilot.restart(start);
  const firstLock=await fixture(pilot.db,ends-1000);
  const secondLock=await fixture(pilot.db,ends);
  const missed=await fixture(pilot.db,ends+100);
  const atRelease=await fixture(pilot.db,ends+TEAM_SHEET_LOCK_MS);
  const open=await fixture(pilot.db,ends+TEAM_SHEET_LOCK_MS+1);
  for (const game of [firstLock,secondLock]) {
    pilot.approve(game);
    const v=await offerView(pilot.db,game,begins);
    assert.ok(v.defaults[0].xi.includes(sale.player));
    assert.equal((await call(pilot.db,'/'+game.id+'/ready',begins,game.home,v.defaults[0])).status,200);
  }
  const signed=pilot.db.read(secondLock.id);
  const v=await offerView(pilot.db,open,begins);
  const xi={...v.defaults[1],xi:v.defaults[1].xi.map(id=>id==='eastport-7'?sale.player:id)};
  assert.equal((await call(pilot.db,'/'+open.id+'/ready',begins,open.away,xi)).status,200);
  pilot.restart(ends+101); // The service was offline over the loan end and the next deadline.
  const {db}=pilot;
  assert.deepEqual(db.read(secondLock.id),signed);
  for (const game of [missed,atRelease,open]) {
    const view=await offerView(db,game,ends+101);
    assert.ok(!hasPlayer(view,0) && !hasPlayer(view,1));
    assert.ok(view.fixtureLoans[0].returnPending);
    assert.ok(!JSON.stringify(view).includes('private-review-link'));
  }
  assert.equal((await offerView(db,open,ends+101)).ready[1],false);
  assert.equal((await call(db,'/'+open.id+'/ready',ends+101,open.away,xi)).status,400);
  const changed=JSON.parse(signed.state);changed.plans[0]=null;
  assert.equal(db.update(secondLock.id,signed.version,changed,ends+102),false);
  const firstResult=ends-1000+TEAM_SHEET_LOCK_MS;
  await playDueFixtures(db,firstResult);
  assert.equal(JSON.parse(db.read(firstLock.id).state).result.kind,'forfeit');
  assert.ok(!hasPlayer(await offerView(db,open,firstResult),1));
  await playDueFixtures(db,ends+TEAM_SHEET_LOCK_MS);
  assert.deepEqual(pilot.minutes(),[]);
  assert.ok(!hasPlayer(await offerView(db,atRelease,ends+TEAM_SHEET_LOCK_MS),1));
  assert.ok(hasPlayer(await offerView(db,open,ends+TEAM_SHEET_LOCK_MS),1));
  assert.equal((await call(db,'/'+open.id+'/ready',ends+TEAM_SHEET_LOCK_MS,open.away,xi)).status,200);
  assert.ok(!hasPlayer(await offerView(db,missed,ends+TEAM_SHEET_LOCK_MS),1));
});

test('a bench-only loan fixture does not delay the return',async t=>{
  const pilot=persistedLoan(t);pilot.restart(start);
  const {db,begins,ends}=pilot;
  const last=await fixture(db,ends-1),next=await fixture(db,ends+1);
  pilot.approve(last);
  const home=(await offerView(db,last,begins)).defaults[0];
  const benchOnly={...home,xi:home.xi.map(id=>id===sale.player?'northbank-16':id)};
  assert.equal((await call(db,'/'+last.id+'/ready',begins,last.home,benchOnly)).status,200);
  assert.equal((await call(db,'/'+last.id+'/ready',begins,last.away,last.defaults[1])).status,200);
  const view=await offerView(db,next,ends);
  assert.ok(hasPlayer(view,1));
  assert.equal(view.fixtureLoans.length,0);
  await playDueFixtures(db,ends-1+TEAM_SHEET_LOCK_MS);
  const team=JSON.parse(db.read(last.id).state).live.checkpoint.teams[0];
  assert.ok(!team.bench.some(p=>p.id===sale.player));
});

test('a confirmed recall preserves the locked borrower XI and updates already-created open fixtures',async t=>{
  const pilot=persistedLoan(t);pilot.restart(start);
  const {db,begins}=pilot,returnAt=begins+GAME_WEEK_MS;
  const locked=await fixture(db,returnAt),open=await fixture(db,returnAt+TEAM_SHEET_LOCK_MS+1);
  pilot.approve(locked);
  const plan=(await offerView(db,locked,begins)).defaults[0];
  assert.ok(plan.xi.includes(sale.player));
  assert.equal((await call(db,'/'+locked.id+'/ready',begins,locked.home,plan)).status,200);
  const saved=db.read(locked.id);
  db.registration.recall('private-review-link',returnAt);
  assert.deepEqual(db.read(locked.id),saved);
  const duringHold=await offerView(db,open,returnAt);
  assert.equal(duringHold.fixtureLoans[0].returnPending,true);
  assert.ok(!hasPlayer(duringHold,0) && !hasPlayer(duringHold,1));
  await playDueFixtures(db,returnAt+TEAM_SHEET_LOCK_MS);
  assert.ok(hasPlayer(await offerView(db,open,returnAt+TEAM_SHEET_LOCK_MS),1));
});

test('loan return cancels a queued substitute but protects a substitute who already played',async t=>{
  const pilot=persistedLoan(t);pilot.restart(start);
  const {db,begins,ends}=pilot;
  const next=await fixture(db,ends+1);
  const at=async(kickoff)=>{
    const game=await fixture(db,kickoff-TEAM_SHEET_LOCK_MS);
    const row=db.read(game.id);
    assert.ok(db.update(game.id,row.version,{...JSON.parse(row.state),matchSeed:42}));
    pilot.approve(game);
    const home=game.defaults[0];
    const benchOnly={...home,xi:home.xi.map(id=>id===sale.player?'northbank-16':id)};
    assert.equal((await call(db,'/'+game.id+'/ready',begins,game.home,benchOnly)).status,200);
    assert.equal((await call(db,'/'+game.id+'/ready',begins,game.away,game.defaults[1])).status,200);
    await playDueFixtures(db,kickoff);
    const order={kind:'substitution',outgoingId:'northbank-16',incomingId:sale.player};
    assert.equal((await call(db,'/'+game.id+'/touchline',kickoff+10,game.home,order)).status,200);
    return game;
  };
  const played=await at(ends-90000);
  await playDueFixtures(db,ends-10000);
  assert.ok(JSON.parse(db.read(played.id).state).live.checkpoint.teams[0].players.some(p=>p.id===sale.player));
  const queued=await at(ends-100);
  assert.equal(JSON.parse(db.read(queued.id).state).live.checkpoint.teams[0].pendingSubstitution.incomingId,sale.player);
  const view=await offerView(db,next,ends);
  assert.ok(!hasPlayer(view,1));
  const state=JSON.parse(db.read(queued.id).state);
  assert.equal(state.live.checkpoint.teams[0].pendingSubstitution,null);
  assert.ok(!state.live.checkpoint.teams[0].bench.some(p=>p.id===sale.player));
  await playDueFixtures(db,ends+900000);
  const final=db.read(played.id),result=JSON.parse(final.state);
  const minutes=result.result.performances[0].find(p=>p.playerId===sale.player).minutes;
  assert.ok(minutes>0);
  assert.deepEqual(pilot.minutes(),[minutes]);
  assert.ok(db.update(played.id,final.version,result,ends+900001));
  assert.deepEqual(pilot.minutes(),[minutes]);
});

test('a self-scheduled fixture can rehearse a loan but cannot hold a return or earn minutes',async t=>{
  const pilot=persistedLoan(t);pilot.restart(start);
  const {db,begins,ends}=pilot;
  const game=await fixture(db,ends-1),next=await fixture(db,ends+1);
  for (const [side,key] of [game.home,game.away].entries())
    assert.equal((await call(db,'/'+game.id+'/ready',begins,key,game.defaults[side])).status,200);
  assert.ok(hasPlayer(await offerView(db,next,ends),1));
  await playDueFixtures(db,ends+TEAM_SHEET_LOCK_MS);
  await playDueFixtures(db,ends+TEAM_SHEET_LOCK_MS+900000);
  const {result}=JSON.parse(db.read(game.id).state);
  assert.ok(result.performances[0].some(p=>p.playerId===sale.player && p.minutes>0));
  assert.deepEqual(pilot.minutes(),[]);
});

test('effective time strictly precedes cutoff and late indexing preserves locked sheets and results',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const past=await fixture(db,first-400000);
  const locked=await fixture(db,first);
  const next=await fixture(db,first+3600000);
  for (const f of [past,locked,next]) {
    for (const [side,key] of [f.home,f.away].entries())
      assert.equal((await call(db,'/'+f.id+'/ready',start,key,f.defaults[side])).status,200);
  }
  await playDueFixtures(db,first+TEAM_SHEET_LOCK_MS);
  // Both earlier fixtures have started. Finish their simulation before indexing.
  await playDueFixtures(db,first+TEAM_SHEET_LOCK_MS+900000);
  const historical=db.read(past.id);
  const lockedRow=db.read(locked.id);
  const oldOpen=db.read(next.id);
  db.registration.observe(sale);
  assert.equal(db.registration.status()[0].status,'pending');
  requestSale(db,sale.reference,100,first-1000,first+TEAM_SHEET_LOCK_MS+900001);
  assert.deepEqual(db.read(past.id),historical);
  assert.deepEqual(db.read(locked.id),lockedRow);
  assert.equal(db.update(next.id,oldOpen.version,JSON.parse(oldOpen.state)),false);
  const home=(await call(db,'/'+next.id,first+3000000,next.home)).data;
  assert.equal(home.ready[0],false);
  assert.equal(home.ready[1],true);
  assert.equal(home.transfers[0].firstFixture,next.id);
  assert.equal(home.transfers[0].effectiveAt,first-1000);
  assert.equal(home.clubs[0].squad.some(p=>p.id===sale.player),false);
  assert.equal((await call(db,'/'+next.id+'/ready',first+3000000,next.home,next.defaults[0])).status,400);
  const awayPlan={...next.defaults[1],xi:next.defaults[1].xi.map(id=>id==='eastport-7'?sale.player:id)};
  assert.equal((await call(db,'/'+next.id+'/ready',first+3000000,next.away,awayPlan)).status,200);
  assert.equal((await call(db,'/'+next.id+'/ready',first+3000000,next.home,home.defaults[0])).status,200);
  await playDueFixtures(db,first+3600000+TEAM_SHEET_LOCK_MS);
  const teams=JSON.parse(db.read(next.id).state).live.checkpoint.teams;
  assert.ok(teams[1].players.some(p=>p.id===sale.player));
  assert.ok(![...teams[0].players,...teams[0].bench].some(p=>p.id===sale.player));
});

test('a stale purchase or changed wallet cannot register a player, and retries retain one public reference',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const [operator,home,away]=Array.from({length:3},()=>Keypair.generate());
  const [playerMint,bbMint,version,hash]=Array.from({length:4},()=>Keypair.generate().publicKey);
  const listing={playerMint,bbMint,version,sponsor:operator.publicKey,seller:home.publicKey,
    blockhash:hash.toBase58(),lastValidBlockHeight:50,price:100000,wages:30000};
  const signed=purchaseListing(listing,away.publicKey);
  signed.sign(operator,home,away);
  const journal={listing,buyer:away.publicKey,purchase:signed.serialize().toString('base64')};
  const config={genesis:'validator',players:{[playerMint]:'northbank-7'},bbMint:bbMint.toBase58(),
    sponsor:operator.publicKey.toBase58(),wallets:{[away.publicKey]:'eastport',[home.publicKey]:'northbank'}};
  let height=50, status=null;
  const rpc={getGenesisHash:async()=>'validator',getTransaction:async()=>null,
    getBlockHeight:async()=>height,getSignatureStatuses:async()=>({value:[status]})};
  const read=(journals,settings=config)=>indexTransfers(rpc,db.registration,settings,journals);
  await assert.rejects(read([journal],{...config,genesis:'different'}),/network/);
  await assert.rejects(read([{...journal,listing:{...listing,price:1}}]),/signatures/);
  await assert.rejects(read([{...journal,buyer:version}]),/wallet/);
  assert.deepEqual(db.registration.status(),[]);
  await read([journal,journal]);
  assert.equal(db.registration.status().length,1);
  const replacement={...listing,version:Keypair.generate().publicKey};
  const next=purchaseListing(replacement,away.publicKey);
  next.sign(operator,home,away);
  const newJournal={...journal,listing:replacement,purchase:next.serialize().toString('base64')};
  await assert.rejects(read([newJournal],{...config,wallets:{[home.publicKey]:'eastport',[away.publicKey]:'northbank'}}),/club mapping/);
  await assert.rejects(read([],{...config,bbMint:version.toBase58()}),/different registration/);
  assert.equal(db.registration.status().length,1);
  height=51;
  status={confirmationStatus:'finalized',err:null};
  await read([]);
  assert.equal(db.registration.status()[0].status,'pending');
  status=null;
  await read([]);
  assert.equal(db.registration.status()[0].status,'expired');
  status={confirmationStatus:'finalized',err:{InstructionError:[2,'Custom']}};
  await read([]);
  assert.equal(db.registration.status()[0].status,'failed');
  assert.equal(db.registration.status()[0].firstFixture,null);
});

test('a computer club without a legal XI forfeits and can field a returned goalkeeper',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const scheduled=async deadline=>(await call(db,'',start,null,{
    opponent:'computer',kickoffAt:deadline+TEAM_SHEET_LOCK_MS})).data;
  const firstGame=await scheduled(first);
  for (const number of [1,12]) {
    const player='eastport-'+number;
    db.registration.observe({...sale,player,mint:player,reference:player,seller:'eastport',buyer:'northbank'});
    requestSale(db,player,number,start+1,start+2);
  }
  const nextGame=await scheduled(first+7200000);
  for (const game of [firstGame,nextGame]) {
    const path='/'+game.id;
    const {data}=await call(db,path,start+5,game.key);
    assert.deepEqual(data.ready,[false,false]);
    const preview=await call(db,path+'/preview',start+5,game.key,{
      plan:data.defaults[0],phase:'inPossession',zone:'attack'});
    assert.equal(preview.status,400);
    assert.equal((await call(db,path+'/ready',start+6,game.key,data.defaults[0])).status,200);
  }
  await playDueFixtures(db,first+TEAM_SHEET_LOCK_MS);
  assert.equal(JSON.parse(db.read(firstGame.id).state).result.kind,'forfeit');
  const player='eastport-1';
  db.registration.observe({...sale,player,mint:player,reference:'returned-keeper'});
  requestSale(db,'returned-keeper',13,first+TEAM_SHEET_LOCK_MS+1,first+TEAM_SHEET_LOCK_MS+2);
  const {data}=await call(db,'/'+nextGame.id,first+TEAM_SHEET_LOCK_MS+3,nextGame.key);
  assert.deepEqual(data.ready,[true,true]);
  await playDueFixtures(db,first+7200000+TEAM_SHEET_LOCK_MS);
  assert.ok(JSON.parse(db.read(nextGame.id).state).live);
});

test('cutoff equality, roster snapshots at creation, and delayed earlier slots cannot undo a resale',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const exact=await fixture(db,first);
  const next=await fixture(db,first+1000);
  db.registration.observe(sale);
  requestSale(db,sale.reference,100,first,first);
  assert.equal(JSON.parse(db.read(exact.id).state).registrations,undefined);
  assert.equal(db.registration.status()[0].firstFixture,next.id);
  const other=await fixture(db,first+2000);
  assert.equal(JSON.parse(db.read(other.id).state).registrations[sale.player].club,'eastport');
  const back={...sale,buyer:'northbank',seller:'eastport',reference:'return'};
  db.registration.observe(back);
  requestSale(db,'return',103,first+10,first+11);
  db.registration.observe({...sale,reference:'delayed'});
  requestSale(db,'delayed',102,first+5,first+20);
  assert.equal(JSON.parse(db.read(next.id).state).registrations[sale.player].reference,'return');
  assert.throws(()=>db.registration.observe({...sale,player:'northbank-11'}),/binding/);
  assert.throws(()=>db.registration.observe({...sale,buyer:'northbank'}),/mapping/);
  const unchanged=db.read(other.id);
  requestSale(db,'return',103,first+10,first+25);
  assert.deepEqual(db.read(other.id),unchanged);
});

test('one recorded match award and one development credit survive league restart and repeated final delivery',async t=>{
  const pilot=persistedLoan(t);
  pilot.setWorld();
  pilot.restart(start);
  const lock=pilot.begins+3600000,kickoff=lock+TEAM_SHEET_LOCK_MS,finishAt=kickoff+900000;
  const game=await fixture(pilot.db,lock);
  pilot.approve(game,true);
  await submitBoth(pilot,game,start+10);
  const saved=pilot.db.read(game.id);
  assert.ok(pilot.db.update(game.id,saved.version,{...JSON.parse(saved.state),matchSeed:42}));
  await playDueFixtures(pilot.db,kickoff);
  const checkpoint=pilot.db.read(game.id);
  assert.ok(JSON.parse(checkpoint.state).live);
  pilot.restart(kickoff+1);
  await playDueFixtures(pilot.db,finishAt);
  const final=pilot.db.read(game.id);
  const state=JSON.parse(final.state);
  const {eventVersion,playerOfTheMatch,performances}=state.result;
  assert.equal(eventVersion,1);
  assert.ok(playerOfTheMatch.playerId);
  const line=performances[0].find(p=>p.playerId===sale.player);
  const ms=Object.values(line.roleTimeMs).reduce((a,b)=>a+b,0);
  const evidence=()=>({
    week:leagueExperience(pilot.ledger).week(sale.mint,start),
    minutes:pilot.minutes(),
    award:JSON.parse(pilot.db.read(game.id).state).result.playerOfTheMatch
  });
  const once=evidence();
  assert.equal(once.week.playedMs,ms);
  assert.equal(once.week.creditedMs,5400000);
  assert.deepEqual(once.minutes,[line.minutes]);
  assert.equal(pilot.db.update(game.id,checkpoint.version,state,finishAt+1),false);
  assert.ok(pilot.db.update(game.id,final.version,state,finishAt+2));
  pilot.restart(finishAt+3);
  await playDueFixtures(pilot.db,finishAt+4);
  for(const key of [game.home,game.away]){
    const {status,data}=await call(pilot.db,'/'+game.id,finishAt+5,key);
    assert.equal(status,200);
    assert.deepEqual(data.result.playerOfTheMatch,playerOfTheMatch);
    assert.ok(data.result.performances.flat().every(p=>!Object.hasOwn(p,'roleTimeMs')));
  }
  assert.deepEqual(evidence(),once);
});
