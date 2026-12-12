import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {PublicKey} from '@solana/web3.js';
import {DAY,YEAR,claimTerms,verifyDraw,hash,decodeTerm} from '../src/paid-term.js';
import {initPaid,slotStatus,rights} from '../src/paid-records.js';
import {bindingWage} from '../src/paid-policy.js';

test('binding quote uses the most recent eight consecutive observations and never a future reading',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE world_clock(id,start_at);INSERT INTO world_clock VALUES(1,0);CREATE TABLE wage_weekly_ability(mint,week,ability,recordedAt)');
 const insert=db.prepare("INSERT INTO wage_weekly_ability VALUES('a',?,?,?)");
 for(let i=0;i<10;i++)insert.run(i+1,i===0?1000:i*50,i*DAY*1000);
 assert.throws(()=>bindingWage(db,'a',DAY*6999));
 const quote=bindingWage(db,'a',8*DAY*1000);
 assert.equal(quote.median,225);
 assert.equal(quote.annualBB,4800);
 db.exec('DELETE FROM wage_weekly_ability WHERE week=8');
 assert.throws(()=>bindingWage(db,'a',9*DAY*1000));
 db.close();
});

test('exact cutoff and rolling seven-day lock across a new wage year',()=>{
 const state={mode:'active',end:2*YEAR,lockedUntil:YEAR+6*DAY};
 assert.equal(rights(state,state.lockedUntil*1000-1).move,false);
 assert.equal(rights(state,state.lockedUntil*1000).move,true);
 assert.equal(rights(state,state.end*1000).play,false);
 assert.equal(rights({...state,mode:'open'},0).play,false);
 assert.deepEqual(claimTerms(0,DAY,5200),{next:YEAR,amount:5100});
 assert.equal(claimTerms(0,YEAR-3*DAY,5200).amount,5500);
 assert.throws(()=>claimTerms(20,19,10));
 assert.throws(()=>decodeTerm(Buffer.alloc(4)));
});

test('draw is reproducible regardless of order. Tampered seed and bad eligibility masks fail',()=>{
 const a={club:new PublicKey(hash('a')).toString()},b={club:new PublicKey(hash('b')).toString()};
 const seed=hash('fixed seed'),commit=hash(seed);
 assert.equal(verifyDraw(commit,seed,[a,b],3),verifyDraw(commit,seed,[b,a],3));
 assert.equal(verifyDraw(commit,seed,[a,b],2),b);
 assert.equal(verifyDraw(commit,seed,[a,b],0),null);
 assert.throws(()=>verifyDraw(commit,hash('new'),[a,b],3));
 assert.throws(()=>verifyDraw(commit,seed,[a,null],2));
});

test('a club sale retains the club debit and the original group debit independently',()=>{
 const db=new DatabaseSync(':memory:');initPaid(db);
 const state={mode:'active',club:'club A',group:'original',lockedUntil:7*DAY};
 db.prepare("INSERT INTO paid_history VALUES('a',1,'sig',0,0,'draw',?,'{}')").run(JSON.stringify(state));
 assert.deepEqual(slotStatus(db,'club A','new',1),{club:1,group:2});
 assert.deepEqual(slotStatus(db,'club B','original',1),{club:2,group:1});
 assert.deepEqual(slotStatus(db,'club A','original',7*DAY*1000),{club:2,group:2});
 db.close();
});

test('compare one, two and three slots against identical seeded demand over four weeks',t=>{
 let seed=75;
 const roll=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
 const draws=Array.from({length:112},(_,i)=>({day:Math.floor(i/4),claims:Array.from({length:roll(6)},()=>roll(12))}));
 const simulate=limit=>{
  const wins=[],clubs=new Set();let blocked=0,empty=0;
  for(const {day,claims} of draws){
   const seen=new Set(),eligible=[];
   for(const club of claims){
    const group=Math.floor(club/2);
    if(seen.has(group))continue;
    seen.add(group);
    if(wins.filter(w=>w.day>day-7 && w.group===group).length>=limit){blocked++;continue;}
    eligible.push({day,club,group});
   }
   if(!eligible.length){empty++;continue;}
   const win=eligible[0];wins.push(win);clubs.add(win.club);
   assert.ok(wins.filter(w=>w.day>day-7 && w.group===win.group).length<=limit);
  }
  const share=Math.max(...Array.from({length:6},(_,g)=>wins.filter(w=>w.group===g).length))/wins.length;
  return {limit,blocked,empty,unique:clubs.size,wins:wins.length,largestShare:share.toFixed(3)};
 };
 const results=[1,2,3].map(simulate);t.diagnostic(JSON.stringify(results));
 assert.ok(results[0].wins<results[1].wins && results[1].wins<results[2].wins);
});
