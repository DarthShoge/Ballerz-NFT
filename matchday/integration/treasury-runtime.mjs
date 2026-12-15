import test from 'node:test';
import assert from 'node:assert/strict';
import {treasuryWorld,freshId} from './treasury-world.mjs';
import {treasury} from '../src/treasury.js';
import bs58 from 'bs58';
import {assess,cases} from '../test-support/fixture-outcomes.mjs';
import {award,payments} from '../src/league.js';

test('real signatures pin governance, mint and environment before any spending',()=>{
  const {bank,first,open,send,signers,a,board,svm,cash,manifest,base,ix}=treasuryWorld();
  function reject(mutate,keys=[signers[0]]){
    const tx=open();mutate(tx);
    send([bank.setup(first),tx],[a,...keys],true);
    assert.equal(svm.getAccount(bank.address(first)),null);
    assert.equal(cash(a),100000);
  }
  const demote=tx=>{tx.keys.find(k=>k.pubkey.equals(signers[1].publicKey)).isSigner=false;};
  reject(demote);
  reject(tx=>{
    const duplicate=tx.keys.find(k=>k.pubkey.equals(signers[0].publicKey));
    tx.keys[tx.keys.findIndex(k=>k.pubkey.equals(signers[1].publicKey))]=duplicate;
  });
  reject(tx=>{tx.data[74]=2;tx.data[75]=1;},signers);
  reject(tx=>{tx.data[1]=1;},signers);
  reject(tx=>{tx.keys[8].pubkey=bank.account(a.publicKey);},signers);
  const alternative=[board[1],board[2]];
  send([bank.setup(first),ix('open',first,base,alternative.map(k=>k.publicKey))],[a,...alternative]);
  assert.equal(cash(a),76000);
  send(open(),[a,...signers],true);
  const launch=treasury({...manifest,network:'launch'});
  send(launch.instruction('reserve',first,{reference:freshId(),amount:8000}),[],true);
  send([launch.setup(first),launch.instruction('open',first,base,alternative.map(k=>k.publicKey))],[a,...alternative],true);
  assert.equal(svm.getAccount(launch.address(first)),null);
});
test('zero inflow, accrual, rollback, redirected funds, replays and exact exhaustion',()=>{
  const {create,send,first,other,base,ix,balance,pool,record,bank,seller,amount,buyer,cash,a}=treasuryWorld();
  create();create(other,{amount:8000});
  for(let i=0;i<3;i++){
    const terms={reference:freshId(),amount:8000,recipient:base.recipient};
    const step=(op,bad=false)=>send(ix(op,first,terms),[],bad);
    step('accrue',true);step('reserve');step('reserve',true);
    send(ix('reserve',other,terms),[],true);
    assert.equal(pool(first).reserved,8000);
    step('pay',true);step('accrue');step('accrue',true);
    assert.equal(pool(first).accrued,8000);
    send(ix('pay',first,{...terms,recipient:buyer.address}),[],true);
    send(ix('pay',first,{...terms,amount:1}),[],true);
    assert.equal(record(terms.reference).action,'accrue');
    assert.equal(balance(first),24000-8000*i);
    step('pay');step('pay',true);
    assert.equal(pool(first).escrow,balance(first));
    assert.equal(record(terms.reference).action,'pay');
  }
  send(ix('reserve',first,{amount:8000,reference:freshId()}),[],true);
  assert.equal(pool(first).available,0);
  assert.equal(amount(seller.treasury),24000);
  assert.equal(cash(a),68000);
  assert.equal(amount(bank.account(buyer.address)),4000);
});
test('two trustees can move only free money without laundering a sponsor restriction',()=>{
  const {create,send,a,board,first,other,ix,approvals,signers,pool,balance,record}=treasuryWorld();
  const sponsor=freshId();
  create();create(other,{purpose:'wage',unit:1000,recipient:a.publicKey});
  create(sponsor,{source:'sponsor',purpose:'presentation',unit:1000,recipient:a.publicKey});
  send(ix('reserve',first,{reference:freshId(),amount:8000}));
  const move=(from,amount)=>ix('move',from,{amount,to:other,reference:freshId()},approvals);
  send(move(first,24000),signers,true);
  send(move(sponsor,8000),signers,true);
  const weak=move(first,8000);
  weak.keys.find(k=>k.pubkey.equals(board[1].publicKey)).isSigner=false;
  send(weak,[board[0]],true);
  const reference=freshId(),approved=ix('move',first,{amount:16000,to:other,reference},approvals);
  send(approved,signers);send(approved,signers,true);
  assert.equal(record(reference).action,'move');
  assert.deepEqual([pool(first).available,pool(first).reserved,balance(first),balance(other),balance(sponsor)],[0,8000,8000,40000,24000]);
});

test('a launch rehearsal needs its own approved, funded grant and cannot draw on the test pool',()=>{
  const {create,manifest,bank,send,base,a,b,first,approvals,signers,mintToken,amount,balance}=treasuryWorld();
  create();
  const mint=mintToken([[a,8000],[b,0]]);
  const live=treasury({...manifest,network:'launch',mint});
  const grant={...base,amount:8000,purpose:'starter',recipient:b.publicKey};
  const order={reference:freshId(),amount:8000,recipient:b.publicKey};
  send(live.instruction('reserve',first,order),[],true);
  assert.equal(amount(live.account(b.publicKey)),0);
  const fund=n=>[live.setup(first),live.instruction('open',first,{...grant,amount:n},approvals)];
  send(fund(16000),[a,...signers],true);
  send(fund(8000),[a,...signers]);
  for(const action of ['reserve','accrue','pay'])send(live.instruction(action,first,order));
  assert.equal(amount(live.account(b.publicKey)),8000);
  assert.equal(amount(live.account(a.publicKey)),0);
  assert.equal(balance(first),24000);
  assert.notEqual(String(live.book),String(bank.book));
});

test('S09 prize claims pay the approved club once per reference and cannot redirect or inflate',()=>{
  for(const [kind,amount] of [['result',500],['result',1000],['completion',20000],['rank',14000]]){
    const {create,send,first,other,base,ix,balance,buyer}=treasuryWorld();
    create(first,{purpose:'prize',unit:amount,amount});
    create(other,{purpose:'prize',unit:amount,amount});
    const {reference}=award(base.club,kind,'inaugural',amount);
    const terms={reference,amount,recipient:base.recipient};
    send(ix('reserve',first,{...terms,amount:amount*2}),[],true);
    send(ix('reserve',first,terms));
    send(ix('reserve',other,terms),[],true);
    send(ix('accrue',first,terms));
    send(ix('pay',first,{...terms,recipient:buyer.address}),[],true);
    assert.equal(balance(first),amount);
    send(ix('pay',first,terms));
    send(ix('pay',first,terms),[],true);
    assert.equal(balance(first),0);
  }
});

test('league outcomes settle only earned amounts and replay cannot pay a reference twice',()=>{
  const {create,send,seller,buyer,ix,amount,bank,pool,record}=treasuryWorld(400000);
  const fields=Array.from({length:8},()=>Array.from({length:10},freshId));
  fields[0][0]=seller.read().id;fields[0][9]=buyer.read().id;
  const clubs=[seller,buyer];
  const balances=()=>clubs.map(c=>amount(c.treasury));
  const ledger={pools:new Map(),claims:new Map()};
  const book=String(bank.book);
  for(const c of clubs)for(const unit of [8000,1000,500]){
    const id=freshId();
    create(id,{club:c.read().id,recipient:c.address,amount:unit*16,unit,purpose:unit===8000?'appearance':'prize'});
    assert.equal(pool(id).book,book);
    ledger.pools.set(id,pool(id));
  }
  for(const row of cases()){
    const before=balances();
    const {sides,items}=assess(row,fields);
    assert.deepEqual(sides,clubs.map(c=>c.read().id));
    for(const action of ['reserve','accrue','pay']){
      const {jobs,missing}=payments(items,ledger,book);
      assert.deepEqual(missing,[]);
      assert.equal(jobs.length,items.length);
      for(const job of jobs){
        assert.equal(job.action,action);
        const {id,terms}=job;
        const instruction=ix(action,id,terms);
        const confirmed=send(instruction);
        const signature=bs58.encode(confirmed.signature());
        send(instruction,[],true);
        const receipt=record(terms.reference);
        assert.equal(receipt.action,action);
        assert.equal(receipt.amount,terms.amount);
        assert.equal(receipt.destination,String(terms.recipient));
        assert.equal(receipt.pool,String(bank.address(id)));
        ledger.pools.set(id,pool(id));
        ledger.claims.set(terms.reference,{...terms,id,action,book,network:bank.network,signature});
      }
      if(action!=='pay')assert.deepEqual(balances(),before);
    }
    assert.deepEqual(balances().map((n,i)=>n-before[i]),row.bb,row.label);
    const retry=payments(items,ledger,book);
    assert.deepEqual(retry.jobs,[]);
    assert.equal(retry.paid,row.bb[0]+row.bb[1]);
  }
});
