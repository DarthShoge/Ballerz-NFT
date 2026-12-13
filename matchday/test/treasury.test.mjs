import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@solana/web3.js';
import {DatabaseSync} from 'node:sqlite';
import {treasury,appearanceOrder,poolState,obligation} from '../src/treasury.js';
import {launchIdentity,treasuryJournal,projectLedger} from '../src/treasury-journal.js';

const pk=()=>String(Keypair.generate().publicKey);
const manifest={program:pk(),operator:pk(),mint:pk(),trustees:[pk(),pk(),pk()],network:'test'};
const bank=treasury(manifest),id=pk(),club=pk(),recipient=String(bank.clubVault(club)),funder=pk();
const opening={book:String(bank.book),mint:manifest.mint,network:'test',program:manifest.program,club,recipient,id,
  unit:8000,amount:16000,purpose:'appearance',source:'initial',action:'open',funder,fee:20000,rent:2500000};
const obligationRef=pk();
function step(action){
  return {...opening,action,amount:8000,reference:obligationRef,fee:5000,rent:action==='reserve'?1600000:0};
}
test('canonical quorum, fund source, environment, amount, signer and decoding checks',()=>{
  const quorum=manifest.trustees.slice(0,2);
  assert.equal(String(treasury({...manifest,trustees:[...manifest.trustees].reverse()}).book),String(bank.book));
  assert.notEqual(String(treasury({...manifest,network:'launch'}).book),String(bank.book));
  for(const patch of [{operator:quorum[0]},{network:'devnet'},{trustees:[...quorum,quorum[0]]}])
    assert.throws(()=>treasury({...manifest,...patch}));
  for(const votes of [[],[quorum[0]],[quorum[1],quorum[1]],[quorum[0],pk()]])
    assert.throws(()=>bank.instruction('open',id,opening,votes));
  for(const patch of [{amount:2**53},{amount:-1},{amount:1.5},{amount:0},{amount:8100},{source:'sponsor'},
    {unit:4000},{recipient:funder},{purpose:'other'}])assert.throws(()=>bank.instruction('open',id,{...opening,...patch},quorum));
  assert.throws(()=>poolState(Buffer.alloc(192)));
  assert.throws(()=>obligation(Buffer.alloc(112)));
});
test('approval binds the fixture, pool and two distinct controllers before an appearance can accrue',()=>{
  const fixture='final-1',sides=[{club,pool:id,group:'one'},{club:pk(),pool:pk(),group:'two'}];
  const approval={fixture,sides,book:opening.book};
  const state={budgetApproval:approval,schedule:{deadlineAt:10},plans:[{},{}],receivedAt:[5,5],result:{engineVersion:'3',score:[1,0]}};
  const get=(row=state,p=opening)=>appearanceOrder(row,fixture,p,0);
  const first=get();
  assert.equal(first.amount,8000);
  assert.deepEqual(get({...state,result:{...state.result,score:[0,1]}}),first);
  for(const patch of [{appearanceApproval:{}},{appearanceReceipt:{}},{computerAway:true},{receivedAt:[10,10]},
    {budgetApproval:{...approval,sides:[sides[0],{...sides[1],group:'one'}]}},{budgetApproval:{...approval,fixture:'other'}}])
    assert.throws(()=>get({...state,...patch}));
  for(const patch of [{purpose:'wage'},{book:pk()},{club:pk()},{id:pk()}])assert.throws(()=>get(state,{...opening,...patch}));
});
test('funded escrow conserves BB independently from SOL, zero receipts cannot cover an obligation',()=>{
  const reserve=step('reserve'),accrue=step('accrue'),pay=step('pay');
  const rows=[opening,reserve,accrue,pay];
  for(const bad of [[reserve],[opening,accrue],[opening,reserve,pay],[...rows,pay],[...rows,reserve],
    [opening,{...reserve,amount:24000}],[opening,{...reserve,network:'launch'}],[...rows.slice(0,3),{...pay,recipient:pk()}]])
    assert.throws(()=>projectLedger(bad));
  for(let i=1;i<=rows.length;i++){
    const state=projectLedger(rows.slice(0,i)),p=state.pools.get(id);
    assert.equal(p.available+p.reserved+p.accrued,p.escrow);
    assert.equal(p.escrow+p.paid,-state.changes.get(funder));
  }
  const paid=projectLedger(rows);
  assert.equal(paid.changes.get(recipient),8000);assert.equal(paid.fees,35000);assert.equal(paid.rent,4100000);
  assert.equal(paid.receipts[0].restricted,false);
  assert.equal(projectLedger(rows.map(e=>({...e,purpose:'presentation',source:'sponsor'}))).receipts[0].restricted,true);
});
test('journal entries are immutable and migration exports sporting history without any test asset or authority',()=>{
  const db=new DatabaseSync(':memory:');
  const j=treasuryJournal(db);
  assert.equal(j.wallet(club).currency,'test BB');
  db.prepare('INSERT INTO treasury_postings VALUES(?,?,?)').run('test','s',JSON.stringify(opening));
  assert.throws(()=>db.exec("UPDATE treasury_postings SET network='launch'"),/immutable/);
  assert.throws(()=>db.exec('DELETE FROM treasury_postings'),/immutable/);
  assert.equal(j.ledger('launch').pools.size,0);db.close();
  const profile={id:club,name:'West',handle:'west',aliases:[{name:'East',handle:'east'}],matches:[{id:'f',finished:1,score:[1,0]}]};
  assert.deepEqual(launchIdentity({...profile,owner:pk(),guardian:pk(),wallet:{unrestricted:1e12},convertedBB:9}),{...profile,convertedBB:0});
});

test('founder journal rejects duplicated group, rank, overdraw and payments while frozen',()=>{
  const activate={...opening,action:'activate',id:club,version:0,rank:100000,group:pk()};
  const kit={...opening,purpose:'founderKit',unit:5000,amount:5000};
  const claim={...step('reserve'),amount:5000};
  const first={...activate,rank:1};
  for(const duplicate of [{...first,id:pk(),group:pk()},{...first,id:pk(),rank:2}])
    assert.throws(()=>projectLedger([first,duplicate]));
  assert.throws(()=>projectLedger([kit,claim]));
  assert.throws(()=>projectLedger([kit,activate,claim]));
  const freeze={...first,action:'freeze',version:1};
  assert.throws(()=>projectLedger([kit,first,claim,freeze,{...claim,action:'accrue'}]));
  const ledger=projectLedger([kit,first,claim,freeze,{...first,action:'resume',version:2},{...claim,action:'accrue'}]);
  assert.equal(ledger.seats.get(club).credit,245000);
});
