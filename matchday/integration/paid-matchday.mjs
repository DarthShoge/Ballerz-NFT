import {walletLogin} from './wallet-login.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {Transaction} from '@solana/web3.js';
import {FailedTransactionMetadata} from 'litesvm';
import bs58 from 'bs58';
import {ed25519} from '@noble/curves/ed25519';
import {termWorld} from './term-world.mjs';
import {openStore} from '../src/local-store.js';
import {sportingRegister} from '../src/sporting-register.js';
import {loanAgreements} from '../src/loan-agreements.js';
import {loanTraining} from '../src/loan-training.js';
import {loanApi} from '../src/loan-desk.js';
import {retirementPilot,retirementView} from '../src/retirement.js';
import {paid,rights,projectPaid} from '../src/paid-records.js';
import {registeredTitle} from '../src/loan-review.js';
import {trainingAccess} from '../public/training-message.js';
import {termsMessage} from '../public/role-terms.js';
import {checkedPayment} from '../public/term-payment.js';
import {DAY} from '../src/paid-term.js';

const origin='http://localhost:4130';
const sign=(k,message)=>Buffer.from(ed25519.sign(Buffer.from(message),k.secretKey.slice(0,32))).toString('base64');
function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'paid-desk-')),file=join(dir,'fixtures.db');
 const start=1700000000,epoch=(start-10*DAY)*1000;
 let at=start,slot=27,loseReply=false;
 const clock=()=>at*1000;
 const w=termWorld(start),{svm,league,a,b,payroll,caller,bb,program}=w;
 const {market,api,end}=w.title(false);
 const mint=String(market.mint),player='northbank-7',owner=String(a.publicKey);
 const cfg={sponsor:String(league.publicKey),bbMint:String(bb),genesis:'validator',players:{[mint]:player},
  paidProgram:String(program),paidPayroll:String(payroll.publicKey),controlSalt:'7a'.repeat(32),saleLedger:join(dir,'grant.db'),
  roleGroups:{eastport:'one',northbank:'two'},loanManagers:{eastport:owner,northbank:String(b.publicKey)},
  wallets:{[owner]:'eastport',[b.publicKey]:'northbank'}};
 const store=openStore(file,clock);store.worldStart(epoch);
 const db=new DatabaseSync(file);
 t.after(()=>{db.close();store.close();rmSync(dir,{recursive:true,force:true});});
 const register=sportingRegister(db,clock);
 register.observe({player,mint,sponsor:cfg.sponsor,bb:cfg.bbMint,genesis:cfg.genesis,reference:'purchase',buyer:'eastport',
   seller:'northbank',terms:{buyer:owner,listing:{grant:{relationship:'independent'}}}});
 register.finalize('purchase',{slot:25,position:0,effectiveAt:epoch},clock);
 const g=new DatabaseSync(cfg.saleLedger);
 g.exec(`CREATE TABLE purchase_grants(mint TEXT PRIMARY KEY,bb TEXT,sponsor TEXT,owner TEXT,claim INTEGER,revision INTEGER);
 CREATE TABLE grant_market(genesis TEXT,treasury TEXT);CREATE TABLE grant_sales(mint TEXT,receipt TEXT);`);
 g.prepare('INSERT INTO purchase_grants VALUES(?,?,?,?,?,?)').run(mint,cfg.bbMint,cfg.sponsor,owner,5000,1);
 g.prepare('INSERT INTO grant_market VALUES(?,?)').run(cfg.genesis,String(caller.publicKey));g.close();
 const statuses=new Map();
 function account(key){
  const value=svm.getAccount(key);
  return value && {...value,data:Buffer.from(value.data)};
 }
 const rpc={getGenesisHash:async()=>cfg.genesis,getBlockHeight:async()=>slot,getLatestBlockhash:async()=>{
  svm.expireBlockhash();return {blockhash:svm.latestBlockhash(),lastValidBlockHeight:slot+150};
 },getAccountInfoAndContext:async k=>({context:{slot},value:account(k)}),
 getMultipleAccountsInfoAndContext:async keys=>({context:{slot},value:keys.map(account)}),
 getBlockTime:async()=>at,confirmTransaction:async()=>{},getSignatureStatuses:async ids=>({value:ids.map(id=>statuses.get(id))}),
 sendRawTransaction:async bytes=>{
  const tx=Transaction.from(bytes),signature=bs58.encode(tx.signature);
  const result=svm.sendTransaction(tx);
  assert.ok(!(result instanceof FailedTransactionMetadata),result.toString());
  statuses.set(signature,{err:null,confirmationStatus:'finalized',slot:++slot});
  if(loseReply){loseReply=false;throw Error('Lost reply');}
  return signature;
 }};
 const make=()=>loanAgreements(db,rpc,()=>cfg,clock);
 const desk=make(),training=loanTraining(db,()=>cfg,clock,rpc);
 desk.training=training;
 retirementPilot(db,clock).enrol(mint,1,19);
 db.prepare('INSERT INTO player_wage_rates VALUES(?,?,?,?)').run(mint,1,epoch,5200);
 for(let i=1;i<=52;i++)db.prepare('INSERT INTO wage_weekly_ability VALUES(?,?,?,?)').run(mint,i,250,epoch+(i-1)*DAY*1000);
 desk.roles.operate({mint,action:'enrol',expires:end*1000});
 function report(k){
  const wallet=String(k.publicKey),ticket=training.challenge(wallet,origin);
  return training.read({wallet,nonce:ticket.nonce,signature:sign(k,trainingAccess(origin,wallet,ticket))},origin);
 }
 async function role(k,action){
  const offer=report(k).contracts[0].offers.at(-1);assert.equal(offer.action,action);
  return desk.roles.sign({offer,signature:sign(k,termsMessage(origin,offer))},origin);
 }
 const prepare=(action,extra)=>desk.paid.prepare({mint,action,...extra});
 async function approve(k,id){
  const wallet=String(k.publicKey),payment=report(k).payments.find(p=>p.id===id);
  const tx=Transaction.from(Buffer.from(payment.template,'base64'));
  checkedPayment(tx,payment.review,wallet);
  assert.throws(()=>checkedPayment(tx,{...payment.review,mint:cfg.bbMint},wallet));
  const body={id,wallet,signature:sign(k,tx.serializeMessage())};
  const post=o=>loanApi(new Request(origin+'/api/loans/training/payment',{method:'POST',headers:{
   'Content-Type':'application/json',host:new URL(origin).host,origin:o},body:JSON.stringify(body)}),desk);
  assert.equal((await post('http://elsewhere.org')).status,403);
  assert.equal((await post(origin)).status,200);
 }
 async function run(action,keys=[],extra){
  const {id}=await prepare(action,extra);
  for(const k of keys)await approve(k,id);
  return desk.paid.submit(id,league);
 }
 return {...w,cfg,db,api,make,desk,role,report,prepare,approve,run,mint,player,epoch,clock,end,
  set:n=>{at=n;w.time(n);},lose:()=>{loseReply=true;}};
}
test('wallet review, custody, eight readings, cutoff and recovered renewal reach the sporting register once',async t=>{
 const {db,mint,desk,a,b,role,report,prepare,approve,run,end,set,lose,make,league,api,amount}=setup(t);
 await role(a,'initial');
 const job=await prepare('enrol');
 assert.deepEqual(report(b).payments,[]);
 await assert.rejects(desk.paid.submit(job.id,league),/approval/);
 await approve(a,job.id);await desk.paid.submit(job.id,league);
 await run('quote');
 assert.equal(report(a).contracts[0].paid.annualBB,5000);
 await role(a,'renew');
 await assert.rejects(prepare('approve',{amount:4999}));
 await run('approve',[a],{amount:5300});
 set(end-1);await assert.rejects(prepare('settle'));
 set(end);
 const decision=await prepare('settle');
 lose();await assert.rejects(desk.paid.submit(decision.id,league),/Lost reply/);
 assert.equal(registeredTitle(db,'northbank-7').reference,'purchase');
 const receipt=await make().paid.recover(decision.id);
 assert.deepEqual(await desk.paid.recover(decision.id),receipt);
 assert.equal(registeredTitle(db,'northbank-7').reference,receipt.signature);
 assert.equal(amount(api.reserve),5000);assert.equal(paid(db,mint).s.held,0);
 assert.equal(report(a).players.length,1);
});
test('expiry removes sporting rights, preserves career and opens one contested zero-fee claim',async t=>{
 const {db,desk,a,b,role,report,run,mint,end,set,cash,player,epoch,clock}=setup(t);
 await role(a,'initial');await run('enrol',[a]);await run('quote');
 set(end);assert.equal(report(a).players.length,0);
 assert.deepEqual(desk.buyers.list(),[]);
 const sheet={};projectPaid(db,sheet,clock());assert.equal(sheet[player].club,'treasury');
 await run('settle');
 assert.equal(retirementView(db,mint,clock()).service.club,null);
 assert.equal(desk.paid.pool().players.length,1);
 assert.deepEqual(desk.buyers.list(),[]);
 assert.throws(()=>desk.buyers.acknowledge({mint,wallet:String(b.publicKey)}),/unavailable for sale/);
 assert.ok(!JSON.stringify(desk.paid.pool()).includes('refused'));
 assert.throws(()=>desk.roles.operate({action:'draw',mint,round:clock()}));
 for(const k of [a,b]){
  await role(k,'claim');await run('claim',[k],{club:k===a?'eastport':'northbank'});
 }
 assert.equal(cash(a)+cash(b),190000);
 set(end+DAY);const receipt=await run('draw');
 const next=paid(db,mint).s;
 assert.equal(cash(a)+cash(b),195000);
 assert.equal(desk.paid.pool().players.length,0);
 assert.equal(desk.paid.pool().draws.length,1);
 assert.equal(registeredTitle(db,player).reference,receipt.signature);
 const winner=next.manager===String(a.publicKey)?a:b;
 assert.deepEqual(desk.buyers.list(),[]);
 assert.ok(report(a).contracts);
 assert.equal(report(winner).players.length,1);
 assert.equal(next.grant,winner===a?5000:0);
 assert.equal(retirementView(db,mint,clock()).service.years,0);
 await assert.rejects(desk.propose({player,borrower:winner===a?'northbank':'eastport',startAt:clock()+DAY*1000,endAt:clock()+9*DAY*1000}),/locked/);
 assert.equal(rights(next,clock()+7*DAY*1000).move,true);
});

import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {buyerMessage} from '../public/buyer-message.js';
import {slotStatus} from '../src/paid-records.js';

test('a waiting pool stays idle, withdrawal releases the slot, old grant returns and a reviewed resale settles',async t=>{
 const {db,desk,mint,run,prepare,end,set,role,clock,report,a,b,cash,caller}=setup(t);
 await role(a,'initial');await run('enrol',[a]);await run('quote');
 set(end);await run('settle');
 set(end+DAY);await run('draw');
 const current=()=>paid(db,mint).s;
 assert.equal(current().mode,'waiting');
 set(end+2*DAY);await role(a,'claim');
 assert.equal(desk.paid.pool().players[0].close,0);
 await run('claim',[a],{club:'eastport'});
 assert.equal(current().close,end+3*DAY);
 await run('withdraw',[a],{club:'eastport'});
 assert.equal(cash(a),100000);
 set(end+2*DAY+1);await role(a,'claim');await run('claim',[a],{club:'eastport'});
 set(end+3*DAY);await run('draw');
 const s=current();assert.equal(s.grant,5000);
 assert.equal(slotStatus(db,s.club,'new group',clock()).club,1);
 assert.equal(slotStatus(db,'new club',s.group,clock()).group,1);
 assert.throws(()=>desk.roles.operate({mint,action:'invite',club:'northbank'}));
 await assert.rejects(prepare('sale',{club:'northbank',sale:6000}));
 set(end+10*DAY);
 assert.equal(slotStatus(db,s.club,s.group,clock()).group,2);
 desk.roles.operate({mint,action:'invite',club:'northbank'});
 await role(b,'purchase');desk.buyers.record({mint,remaining:0});
 const [{report:view}]=desk.buyers.list(),wallet=String(b.publicKey);
 desk.buyers.acknowledge({mint,wallet,signature:sign(b,buyerMessage(view,wallet))});
 await run('sale',[a,b],{club:'northbank',sale:6000});
 assert.equal(cash(caller),5000);assert.equal(current().grant,0);
 assert.equal(report(a).players.length,0);assert.equal(report(b).players.length,1);
});

test('phone-width browser reads the public pool and approves the exact transaction in the private report',async t=>{
 const {desk,role,prepare,a,league,api,amount,report}=setup(t);
 await role(a,'initial');
 const {id}=await prepare('enrol');
 const server=spawn(process.execPath,['server.js'],{stdio:['ignore','pipe','inherit'],env:{...process.env,HOST:'127.0.0.1',PORT:'0'}});
 t.after(()=>server.kill());
 const [line]=await once(server.stdout,'data'),url=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
 const browser=await chromium.launch();t.after(()=>browser.close());
 const page=await (await walletLogin(url,a)).page(browser,{viewport:{width:390,height:840}});page.setDefaultTimeout(7000);
 const wallet=String(a.publicKey);
 const template=report(a).payments[0].template;
 await page.route('**/api/loans/**',async route=>{
   const r=route.request(),response=await loanApi(new Request(r.url(),{method:r.method(),
     headers:{...await r.allHeaders(),host:new URL(url).host},body:r.postData()}),desk);
   await route.fulfill({status:response.status,contentType:'application/json',body:await response.text()});
 });
 await page.exposeFunction('approveBytes',(bytes,tx)=>{
   const data=Buffer.from(bytes);
   if(tx)assert.deepEqual(data,Transaction.from(Buffer.from(template,'base64')).serializeMessage());
   else assert.ok(data.toString().startsWith('View my Ballerz training report'));
   return [...ed25519.sign(data,a.secretKey.slice(0,32))];
 });
 await page.addInitScript(address=>{
   window.solflare={publicKey:address,connect:async()=>({publicKey:address}),
     signMessage:async data=>new Uint8Array(await window.approveBytes([...data],false)),
     signTransaction:async tx=>{
       const bytes=await window.approveBytes([...tx.serializeMessage()],true);
       tx.addSignature(new solanaWeb3.PublicKey(address),new Uint8Array(bytes));
       return tx;
     }};
 },wallet);
 await page.goto(url+'/');
 await page.getByRole('link',{name:'Free agents',exact:true}).click();
 await page.getByText('No free agents available.').waitFor();
 // Keep one module pending to exercise the interval before wallet handlers exist.
 const open=page.getByRole('button',{name:'Open training report with Solflare'});
 let disabledWhileLoading;
 await page.route('**/term-payment.js',async route=>{
   try {disabledWhileLoading=await open.isDisabled();}
   finally {await route.continue();}
 });
 await page.getByRole('link',{name:/Open your private/}).click();
 await open.click();
 assert.equal(disabledWhileLoading,true);
 await page.getByText(/Place title in custody/).waitFor();
 assert.ok(await page.evaluate(()=>document.body.scrollWidth<=window.innerWidth));
 await page.getByRole('button',{name:'Approve in Solflare'}).click();
 await page.getByText(/Manager approval recorded/).waitFor();
 assert.equal(amount(api.vault),0);
 await desk.paid.submit(id,league);
 assert.equal(amount(api.vault),1);
});

test('a late correction gives 72 hours at the higher price and returns an insufficient approval',async t=>{
 const {db,run,mint,role,end,a,set,cash,report,prepare}=setup(t);
 await role(a,'initial');await run('enrol',[a]);
 set(end-DAY);await run('quote');await role(a,'renew');
 await run('approve',[a],{amount:5000});
 assert.equal(cash(a),95000);
 set(end);
 db.prepare('UPDATE wage_weekly_ability SET ability=500 WHERE mint=?').run(mint);
 await run('quote');assert.equal(cash(a),100000);
 const s=paid(db,mint).s;
 assert.equal(s.end,end+3*DAY);assert.equal(s.price,10000);
 assert.equal(report(a).contracts[0].accepted,undefined);
 await assert.rejects(prepare('settle'));
});

test('a player in treasury continues ageing without club service and cannot be claimed after retirement',async t=>{
 const {db,run,role,end,a,set,clock,mint,desk,epoch}=setup(t);
 await role(a,'initial');await run('enrol',[a]);await run('quote');
 set(end);await run('settle');set(end+DAY);await run('draw');
 db.prepare('UPDATE career_enrolments SET firstAge=38 WHERE mint=?').run(mint);
 set(epoch/1000+52*DAY+2);
 const retired=retirementPilot(db,clock,()=>0);
 retired.settleDue();
 assert.equal(retirementView(db,mint,clock()).status,'retired');
 assert.equal(desk.paid.pool().players.length,0);
 assert.equal(retirementView(db,mint,clock()).service.club,null);
});

test('arrears after manager approval block submission and arrears before draw refund the full wage',async t=>{
 const {db,desk,mint,a,b,role,run,set,end,prepare,approve,cash,league}=setup(t);
 await role(a,'initial');await run('enrol',[a]);await run('quote');set(end);await run('settle');
 await role(b,'claim');
 const args={club:'northbank'},job=await prepare('claim',args);
 await approve(b,job.id);
 db.exec("CREATE TABLE wage_closings(club TEXT,year INTEGER,arrears TEXT);INSERT INTO wage_closings VALUES('northbank',1,'1')");
 await assert.rejects(desk.paid.submit(job.id,league),/overdue/);
 assert.equal(cash(b),100000);
 desk.paid.discard(job.id);
 db.exec("UPDATE wage_closings SET arrears='0'");
 await run('claim',[b],args);assert.equal(cash(b),95000);
 db.exec("UPDATE wage_closings SET arrears='25'");
 set(end+DAY);await run('draw');
 assert.equal(cash(b),100000);assert.equal(paid(db,mint).s.mode,'waiting');
 assert.equal(db.prepare('SELECT arrears FROM wage_closings').get().arrears,'25');
});
