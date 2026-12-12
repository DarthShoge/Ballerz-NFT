import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {ed25519} from '@noble/curves/ed25519';
import {pilotTitle} from '../test-support/pilot-title.mjs';
import {openStore} from '../src/local-store.js';
import {loanAgreements} from '../src/loan-agreements.js';
import {loanTraining} from '../src/loan-training.js';
import {loanApi} from '../src/loan-desk.js';
import {retirementPilot} from '../src/retirement.js';
import {trainingAccess} from '../public/training-message.js';
import {termsMessage} from '../public/role-terms.js';
import {loanMessage} from '../public/loan-message.js';
import {contract,purchaseDigest,digest} from '../src/role-register.js';
import {minimumRole,median,opportunity,renewalOutcome,canClaim} from '../src/role-policy.js';
import {GAME_WEEK_MS as day} from '../src/world-clock.js';

const origin='http://localhost:4173',epoch=Date.UTC(2025,0,1);
const sign=(k,text)=>Buffer.from(ed25519.sign(Buffer.from(text),k.secretKey.slice(0,32))).toString('base64');
function setup(t,connected=false) {
  const dir=mkdtempSync(join(tmpdir(),'terms-')),file=join(dir,'world.sqlite');
  let now=epoch+10*day;
  const clock=()=>now,store=openStore(file,clock),db=new DatabaseSync(file);
  t.after(()=>{db.close();store.close();rmSync(dir,{recursive:true,force:true});});
  store.worldStart(epoch);
  const {rpc,register,sale,pilot,parent,borrower,holding}=pilotTitle(db);
  pilot.roleGroups={eastport:'original',northbank:connected?'original':'other'};
  const {mint,player}=sale;
  pilot.saleLedger=join(dir,'grant.sqlite');
  const grants=new DatabaseSync(pilot.saleLedger);
  grants.exec(`CREATE TABLE purchase_grants(mint TEXT PRIMARY KEY,bb TEXT,sponsor TEXT,owner TEXT);
    CREATE TABLE grant_market(genesis TEXT);CREATE TABLE grant_sales(mint TEXT,receipt TEXT);`);
  grants.prepare('INSERT INTO grant_market VALUES(?)').run(pilot.genesis);
  grants.prepare('INSERT INTO purchase_grants VALUES(?,?,?,?)').run(mint,pilot.bbMint,pilot.sponsor,String(parent.publicKey));
  grants.close();
  db.prepare('UPDATE sporting_sales SET terms=? WHERE reference=?')
    .run(JSON.stringify({...sale.terms,listing:{grant:{relationship:'independent'}}}),sale.reference);
  register.finalize(sale.reference,{slot:25,position:0,effectiveAt:epoch},clock);
  const desk=loanAgreements(db,rpc,()=>pilot,clock),training=loanTraining(db,()=>pilot,clock,rpc);
  retirementPilot(db,clock).enrol(mint,1,18);
  db.prepare('INSERT INTO player_wage_rates VALUES(?,?,?,?)').run(mint,1,epoch,6000);
  for(let i=1;i<=36;i++) db.prepare('INSERT INTO wage_weekly_ability VALUES(?,?,?,?)')
    .run(mint,i,200+i,epoch+(i-1)*day);
  const expires=epoch+30*day;
  const operate=(action,extra={})=>desk.roles.operate({action,mint,...extra});
  operate('enrol',{expires});
  function report(key) {
    const wallet=String(key.publicKey),ticket=training.challenge(wallet,origin);
    return training.read({wallet,nonce:ticket.nonce,signature:sign(key,trainingAccess(origin,wallet,ticket))},origin);
  }
  const options=k=>report(k).contracts[0].offers;
  const approve=(key,offer)=>desk.roles.sign({offer,signature:sign(key,termsMessage(origin,offer))},origin);
  function play(n) {
    for (let i=1;i<=n;i++) {
      const at=epoch+10*day+i*10000,id='game-'+i;
      const state={appearanceApproval:{},schedule:{competition:'league',deadlineAt:at,kickoffAt:at+1},
        registrations:{[player]:{club:'eastport',reference:sale.reference}},result:{kind:'forfeit'}};
      db.prepare('INSERT INTO fixtures(id,version,state) VALUES(?,1,?)').run(id,JSON.stringify(state));
      db.prepare("INSERT INTO playing_time_evidence VALUES(?,?,'own-forfeit',0)").run(id,mint);
      training.availability({fixture:id,mint,verdict:'fit',source:'fixture_'+i});
    }
    now+=day;
  }
  return {desk,training,db,report,options,approve,operate,play,expires,mint,pilot,parent,borrower,
    sale,holding,register,clock,set:time=>{now=time;}};
}

test('position peers, exact goalkeeper limit and notice boundaries',()=>{
  assert.equal(median([2,4,1,3,9,8,7,6]),5);
  assert.deepEqual(minimumRole(18,210,[180,240],false).roles,['development','rotation','regular']);
  assert.deepEqual(minimumRole(18,210,[180,240],true).roles,['rotation','regular']);
  const keeper={id:'a',positions:['GK'],role:'regular',start:1};
  assert.equal(opportunity([keeper,{...keeper,id:'b'}]),undefined);
  assert.equal(opportunity([keeper,{...keeper,id:'b',role:'rotation'}]).tight,true);
  const notice={at:0,misses:2,completed:2},bad={met:false},good={met:true};
  const outcome={misses:2,windows:[bad,bad]};
  assert.throws(()=>renewalOutcome(outcome,notice,3*day-1,3*day),/72/);
  assert.equal(renewalOutcome(outcome,notice,3*day,3*day),'refused');
  assert.equal(renewalOutcome({...outcome,windows:[bad,bad,good,bad,bad]},notice,3*day,3*day),'eligible');
  assert.equal(canClaim('refused',true,0,7*day-1),false);
  assert.equal(canClaim('refused',true,0,7*day),true);
  assert.equal(canClaim('expired',true,0,0),true);
});

test('role offers are private, immutable and checked at both loan signatures',async t=>{
  const {desk,report,parent,borrower,options,approve,pilot,clock,play,training,db}=setup(t);
  const wallet=String(parent.publicKey),ticket=training.challenge(wallet,origin);
  assert.equal(ticket.scope,'contracts');
  assert.throws(()=>training.read({wallet,nonce:ticket.nonce,signature:sign(parent,trainingAccess(origin,wallet,{...ticket,scope:undefined}))},origin),/Verify/);
  assert.equal(report(borrower).contracts.length,0);
  const o=options(parent)[0];
  assert.equal(o.assessment.ability,211);
  await assert.rejects(approve(borrower,o),/signature/);
  await assert.rejects(approve(parent,{...o,role:'development',skill:'passing'}),/Stale/);
  const req=new Request(origin+'/api/loans/training/role',{method:'POST',headers:{'Content-Type':'application/json',
    host:new URL(origin).host,origin:'http://example.org'},body:'{}'});
  assert.equal((await loanApi(req,desk)).status,403);
  const approved=await approve(parent,o);
  assert.deepEqual(await approve(parent,o),approved);
  assert.equal(report(parent).players[0].promiseOffer,undefined);
  const {terms}=await desk.propose({player:o.player,borrower:'northbank',startAt:clock()+2*day,endAt:clock()+8*day});
  assert.match(terms.rolePlan,/^[0-9a-f]{64}$/);
  const privatePlan=JSON.parse(db.prepare('SELECT plan FROM role_loan_plans WHERE id=?').get(terms.id).plan);
  assert.equal(digest(privatePlan),terms.rolePlan);
  assert.ok(!JSON.stringify(terms).includes(privatePlan.nonce));
  const retry=await desk.propose({player:o.player,borrower:'northbank',startAt:terms.startAt,endAt:terms.endAt});
  assert.equal(retry.terms.id,terms.id);
  assert.ok(!JSON.stringify(terms).includes('remainingMs'));
  const approveLoan=k=>desk.approve(terms.id,String(k.publicKey),sign(k,loanMessage(terms)));
  await approveLoan(parent);play(1);
  await assert.rejects(approveLoan(borrower),/opportunity changed/);
  pilot.roleGroups.eastport='changed';
  assert.throws(()=>report(parent),/control group/);
  assert.ok(!JSON.stringify(desk.buyers.list()).includes('misses'));
});

for(const connected of [false,true]) test('finalized purchase checks the exact commitment, connected = '+connected,async t=>{
  const {mint,register,report,clock,sale,db,parent,borrower,approve,options,operate,play,holding}=setup(t,connected);
  const original=await approve(parent,options(parent)[0]);play(1);
  const ref=sale.reference,wallet=String(borrower.publicKey),relationship=connected?'connected':'independent';
  const view={mint,reference:ref};
  assert.throws(()=>purchaseDigest(db,view,wallet,relationship,'ack',clock()),/signed role/);
  operate('invite',{club:'northbank'});
  const o=options(borrower).at(-1);
  assert.equal(o.carry,connected?original.id:null);
  assert.equal(o.history.periods,5);
  const signed=await approve(borrower,o);
  assert.throws(()=>purchaseDigest(db,view,wallet,connected?'independent':'connected','ack',clock()),/relationship/);
  const disclosures=purchaseDigest(db,view,wallet,relationship,'ack',clock());
  db.prepare('INSERT INTO transfer_acknowledgements VALUES(?,?,?)').run('ack',wallet,'signed');
  const saleTo=(reference,digest)=>register.observe({...sale,seller:'eastport',buyer:'northbank',reference,
    terms:{buyer:wallet,listing:{seller:String(parent.publicKey),grant:{relationship},disclosures:digest}}});
  const finalize=reference=>register.finalize(reference,{slot:27,position:0,effectiveAt:clock()},clock);
  saleTo('bad','changed');assert.throws(()=>finalize('bad'),/signed role/);
  assert.equal(contract(db,mint).reference,ref);
  saleTo('new',disclosures);finalize('new');finalize('new');holding.owner=borrower.publicKey;
  db.prepare('UPDATE resale.purchase_grants SET owner=? WHERE mint=?').run(wallet,mint);
  const after=report(borrower).players[0].playingTimePromise;
  assert.equal(after.id,connected?original.id:signed.id);
  assert.equal(after.fixtures,connected?1:0);
  assert.equal(report(parent).players.length,0);
  operate('invite',{club:'eastport'});
  const back=report(parent).contracts[0];
  assert.equal(back.ownHistory.length,1);
  assert.equal(back.offers[0].carry,original.id);
  await approve(parent,back.offers[0]);
  const destination=String(parent.publicKey);
  const restored=purchaseDigest(db,{mint,reference:'new'},destination,relationship,'ack-return',clock());
  db.prepare('INSERT INTO transfer_acknowledgements VALUES(?,?,?)').run('ack-return',destination,'signed');
  register.observe({...sale,reference:'returned',terms:{buyer:destination,listing:{seller:wallet,grant:{relationship},disclosures:restored}}});
  register.finalize('returned',{slot:28,position:0,effectiveAt:clock()+1},clock);
  assert.equal(contract(db,mint).root,original.id);
  assert.equal(report(parent).players[0].playingTimePromise.fixtures,1);
});

test('notice uses eight verified weeks, double miss blocks former group and draw is once only',async t=>{
  const {operate,parent,borrower,options,approve,set,play,expires,db,mint}=setup(t);
  await approve(parent,options(parent)[0]);play(12);
  set(expires-3*day);
  const notice=operate('notice');
  assert.equal(notice.assessment.ability,224.5);
  assert.equal(notice.misses,2);
  await approve(parent,options(parent)[0]);
  set(expires-1);assert.throws(()=>operate('decide'),/72/);
  set(expires);assert.equal(operate('decide').state,'refused');
  assert.deepEqual(options(parent),[]);
  const hold={round:expires,club:'northbank',amount:6000,receipt:'escrow_001'};
  assert.throws(()=>operate('reserve',{...hold,club:'eastport'}),/eligibility/);
  const offer=options(borrower)[0];await assert.rejects(approve(borrower,offer),/Reserve wages/);
  operate('reserve',hold);await approve(borrower,offer);
  assert.throws(()=>operate('draw',hold),/24 hours/);
  set(expires+day);
  const draw=operate('draw',hold);assert.deepEqual(operate('draw',hold),draw);
  assert.equal(draw.winner,'northbank');assert.equal(draw.entries,1);
  assert.equal(db.prepare('SELECT status FROM role_reserves WHERE mint=?').get(mint).status,'selected');
});

test('correction before the decision rescinds refusal, ordinary expiry releases losing holds',async t=>{
  const {operate,parent,borrower,options,approve,set,play,expires,db,mint,training}=setup(t);
  await approve(parent,options(parent)[0]);play(12);set(expires-3*day);operate('notice');
  training.rule({mint,kind:'fixture',event:'game-1',previous:0,source:'operator_fix',verdict:'service'});
  set(expires);assert.equal(operate('decide').state,'expired');
  for (const [club,key] of [['eastport',parent],['northbank',borrower]]) {
    operate('reserve',{club,receipt:'receipt_'+club,amount:6000,round:expires});
    await approve(key,options(key)[0]);
  }
  set(expires+day);
  assert.equal(operate('draw',{round:expires}).entries,2);
  assert.deepEqual(db.prepare('SELECT status FROM role_reserves ORDER BY status').all().map(r=>r.status),['released','selected']);
});

test('late notice extends the deadline and one group cannot claim twice after ordinary expiry',async t=>{
  const {operate,parent,borrower,options,approve,set,expires}=setup(t,true);
  await approve(parent,options(parent)[0]);set(expires-day);
  operate('notice');set(expires);assert.throws(()=>operate('decide'),/72/);
  const round=expires+2*day;set(round);
  assert.equal(operate('decide').state,'expired');
  for(const club of ['eastport','northbank']) operate('reserve',{club,receipt:'escrow__'+club,amount:6000,round});
  await approve(parent,options(parent)[0]);
  await assert.rejects(approve(borrower,options(borrower)[0]),/One claim per group/);
  set(round+day);assert.equal(operate('draw',{round}).entries,1);
});

test('a stale invitation cannot be replayed and missing readings withhold renewal',async t=>{
  const {operate,parent,borrower,options,approve,set,expires,db,mint}=setup(t);
  await approve(parent,options(parent)[0]);
  operate('invite',{club:'northbank'});
  const stale=options(borrower)[0];
  operate('release');assert.equal(db.prepare('SELECT * FROM role_invitations').all().length,0);
  operate('invite',{club:'northbank'});
  await assert.rejects(approve(borrower,stale),/Stale/);
  set(expires-3*day);
  db.prepare('DELETE FROM wage_weekly_ability WHERE mint=? AND week=25').run(mint);
  assert.throws(()=>operate('notice'),/Eight consecutive/);
});

test('a developing player who catches the positional peer can insist on rotation at renewal',async t=>{
  const {operate,parent,options,approve,set,expires,db,mint,register,sale,clock,pilot}=setup(t);
  const peer={...sale,reference:'other',mint:'same-position',player:'eastport-8'};
  pilot.players[peer.mint]=peer.player;
  register.observe(peer);
  register.finalize(peer.reference,{slot:20,position:0,effectiveAt:epoch},clock);
  const read=db.prepare('INSERT INTO wage_weekly_ability VALUES(?,?,?,?)');
  read.run(peer.mint,11,300,epoch+10*day);
  const offer=options(parent).find(o=>o.role==='development' && o.skill==='passing');
  assert.equal(offer.assessment.comparison,300);
  await approve(parent,offer);
  set(expires-3*day);
  assert.throws(()=>operate('notice'),/Eight consecutive/);
  for(let i=21;i<=28;i++) read.run(peer.mint,i,200+i,epoch+(i-1)*day);
  const notice=operate('notice');
  assert.equal(notice.assessment.comparison,notice.assessment.ability);
  assert.deepEqual(notice.assessment.roles,['rotation','regular']);
  assert.equal(options(parent).some(o=>o.role==='development'),false);
  assert.equal(contract(db,mint).state,'active');
});

test('a short first term cannot refuse a signed renewal, even if the first review missed',async t=>{
  const {operate,parent,options,approve,set,play,expires}=setup(t);
  await approve(parent,options(parent)[0]);play(6);
  set(expires-3*day);operate('notice');
  await approve(parent,options(parent)[0]);
  set(expires);const decision=operate('decide');
  assert.equal(decision.state,'renewed');assert.deepEqual(operate('decide'),decision);
});

test('an unresolved refusal restricts a former group until the exact seventh day',async t=>{
  const {operate,parent,options,approve,set,play,expires}=setup(t);
  await approve(parent,options(parent)[0]);play(12);
  set(expires-3*day);operate('notice');set(expires);
  assert.equal(operate('decide').state,'refused');
  set(expires+day);assert.equal(operate('draw',{round:expires}).winner,null);
  set(expires+7*day-1);operate('reopen',{round:expires});
  assert.equal(options(parent).length,0);
  set(expires+7*day);
  assert.equal(options(parent)[0].action,'claim');
});
