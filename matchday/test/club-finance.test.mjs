import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Keypair,Transaction} from '@solana/web3.js';
import {clubFinance} from '../src/club-finance.js';
import {payroll,reserveQuote,liquidity,allocation} from '../src/club-payroll.js';
import {incomingStatus} from '../src/incoming-transfers.js';
import {GAME_YEAR_MS} from '../src/world-clock.js';
const day=86400;
const addr=()=>String(Keypair.generate().publicKey);

function world(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE office_clubs(id TEXT PRIMARY KEY,owner TEXT,doc TEXT);
    CREATE TABLE sporting_wallets(wallet TEXT,club TEXT);
    CREATE TABLE world_clock(id INTEGER,start_at INTEGER);
    INSERT INTO world_clock VALUES(1,0);
    CREATE TABLE wage_closings(club TEXT,year INTEGER,arrears TEXT);
    CREATE TABLE player_wage_rates(mint TEXT,year INTEGER,startAt INTEGER,annualBB INTEGER);
    CREATE TABLE loan_agreements(mint TEXT,startAt INTEGER,endAt INTEGER,terms TEXT,confirmedAt INTEGER);
    INSERT INTO player_wage_rates VALUES('player',2,${GAME_YEAR_MS},10400);`);
  const key=Keypair.generate(),c={id:addr(),owner:String(key.publicKey)};
  db.prepare('INSERT INTO office_clubs VALUES(?,?,?)').run(c.id,c.owner,JSON.stringify(c));
  const now=91*day*1000;
  const finance=clubFinance(db,()=>now);
  return {key,c,db,now,finance,book:finance.book};
}
test('fee and remaining wage use the live annual lock, including the last second and exact zero liquidity',t=>{
  const {book,c}=world(t);
  const seller={title:'player',owner:addr(),price:300};
  const b={...c,reserved:1200,committed:400,arrears:0};
  book.hold(c.id,'lease',400);book.hold(c.id,'lease',400);
  assert.throws(()=>book.hold(c.id,'lease',401));
  assert.equal(book.purchase(seller,b,4500).total,2900);
  assert.throws(()=>book.purchase(seller,b,4499));
  assert.throws(()=>book.purchase(seller,{...b,committed:0},4500));
  assert.throws(()=>book.purchase(seller,{...b,arrears:1},4500));
  assert.equal(reserveQuote({price:1,annualBB:10400,quoted:1234,end:1235}).wages,1);
  assert.throws(()=>reserveQuote({price:1,annualBB:10400,quoted:1234,end:1234}));
  assert.equal(liquidity(1600,b).available,0);
  assert.equal(book.commitments(c.id).status,'eligible');
  book.release(c.id,'lease');assert.throws(()=>book.release(c.id,'lease'));
  assert.throws(()=>book.hold(c.id,'lease',400));
});
test('effective time, signed loan, borrower purchase, year end and funding proportions conserve BB',t=>{
  const {db}=world(t);
  const hold={start:13*day,end:52*day,annualBB:10400,deposit:7800,revision:2,mint:'m'};
  const loan={parentWageBps:2500,borrower:'guest',endAt:39*day*1000};
  db.prepare('INSERT INTO loan_agreements VALUES(?,?,?,?,1)').run('m',26*day*1000,39*day*1000,JSON.stringify(loan));
  assert.deepEqual(allocation(db,'home',hold,39*day,2600),{revision:2,earned:3250,club:3033,bursary:1517});
  assert.equal(allocation(db,'guest',hold,hold.end).earned,7800);
  assert.throws(()=>allocation(db,'home',{...hold,settled:1},hold.end));
  assert.throws(()=>allocation(db,'home',hold,hold.end+1));
  for(let hours=0;hours<=39*24;hours++){
    const {earned,club,bursary}=allocation(db,'home',hold,hold.start+hours*3600,2600);
    assert.equal(earned+club+bursary,hold.deposit);
    assert.ok(club<=5200 && bursary<=2600);
  }
});
test('permanent payroll binding lifts the ban only after every last BB is covered',t=>{
  const {book,c,db,now}=world(t);
  db.prepare("INSERT INTO sporting_wallets VALUES(?,'eastport')").run(c.owner);
  db.exec("INSERT INTO wage_closings VALUES('eastport',1,'500')");
  book.bind(c.id);assert.throws(()=>book.bind(c.id));
  const status=()=>incomingStatus(db,c.id,now);
  assert.equal(status().status,'banned');
  db.exec("UPDATE wage_closings SET arrears='1'");
  assert.equal(book.commitments(c.id).arrears,1);
  db.exec("UPDATE wage_closings SET arrears='0'");
  assert.equal(status().status,'eligible');
  assert.equal(payroll(db,()=>now).commitments(c.id).arrears,0);
});
test('a signed withdrawal binds club, owner, amount, payroll and freshness, and survives retry without a second order',t=>{
  const {finance:f,key,c,db,now}=world(t);
  const cfg={league:addr(),bb:addr(),program:addr()};
  const q={cfg,state:{...c,reserved:300,committed:0,arrears:0,rev:5},destination:true,
    balance:1000,blockhash:addr(),expires:now/1000+60};
  const save=()=>db.prepare('INSERT OR REPLACE INTO club_quotes VALUES(?,?)').run(c.id,JSON.stringify(q));
  const request=(amount,signed,wallet=c.owner)=>f.request(wallet,{id:c.id,amount,signed});
  assert.throws(()=>request(1));
  save();
  for(const n of [0,-1,701,1.5,'2',Number.MAX_SAFE_INTEGER])assert.throws(()=>request(n));
  assert.throws(()=>request(100,undefined,addr()));
  const quote=request(700);
  assert.equal(quote.after,300);
  const tx=Transaction.from(Buffer.from(quote.wire,'base64'));
  assert.throws(()=>request(700,quote.wire));
  tx.partialSign(key);
  const signed=tx.serialize({requireAllSignatures:false}).toString('base64');
  assert.throws(()=>request(701,signed));assert.throws(()=>request(699,signed));
  q.state.due=1;save();assert.throws(()=>request(700,signed));
  q.state.due=0;q.state.arrears=1;save();assert.throws(()=>request(700,signed));
  q.state.arrears=0;save();
  f.book.hold(c.id,'pending',50);assert.throws(()=>request(700,signed));
  f.book.release(c.id,'pending');
  assert.throws(()=>clubFinance(db,()=>now+60000).request(c.owner,{id:c.id,amount:700,signed}));
  request(700,signed);assert.throws(()=>request(700,signed));
  assert.ok(clubFinance(db,()=>now).view(c).pending);
});
