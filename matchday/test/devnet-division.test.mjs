import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair,Transaction} from '@solana/web3.js';
import {DatabaseSync} from 'node:sqlite';
import bs58 from 'bs58';
import {openStore} from '../src/local-store.js';
import {receiptQueue,enqueue} from '../src/division-receipts.js';
import {fixtureApi} from '../src/fixtures.js';
import {a,b,addr,setup,origin} from '../test-support/club-office.mjs';

test('signed free club plays all 18 rounds, including return legs, restarts and stale tabs',async t=>{
  const ctx=setup(t);
  const wallet=addr(a),payer=Keypair.generate();
  let store=openStore(ctx.file),division=store.division({wallet,payer});
  ctx.track({close:()=>store.close()});
  const call=(body,key=wallet)=>division.api(new Request(origin+'/api/division',
    body?{method:'POST',body:JSON.stringify(body)}:{}),{wallet:key,epoch:ctx.office.version(key)});
  const view=async()=>(await call()).json();
  const start=await view(),{season}=start;
  assert.equal(start.club,null);
  assert.equal(start.games.length,90);
  assert.equal(new Set(start.games.map(g=>g.sides.join('/'))).size,90);
  assert.equal((await call(null,addr(b))).status,403);
  assert.equal((await call({season,round:1})).status,409);
  const {id,squad}=ctx.register(a,'Hazel Shore');
  assert.equal((await call({season,round:1})).status,409);
  ctx.act(a,'squadFree',{version:squad.version,offer:squad.free},id);
  assert.equal((await call({season,round:1,score:[9,0]})).status,409);
  assert.equal((await call({season,round:2})).status,409);
  assert.equal((await call({season:'other',round:1})).status,409);
  assert.equal((await call({season,round:1},addr(b))).status,403);
  assert.throws(()=>store.division({wallet:addr(b),payer}));
  assert.throws(()=>store.division({wallet,payer:Keypair.generate()}));
  for(let round=1;round<=18;round++){
    const open=async()=>(await call({season,round})).json();
    const {fixture}=await open();
    assert.ok(fixture);
    assert.equal((await open()).fixture,fixture);
    let receivedAt=1711111111000+round*86400000;
    const match=async(path='',body)=>{
      receivedAt+=1700;
      const response=await fixtureApi(new Request(origin+'/api/fixtures/'+fixture+path,{
        headers:{authorization:'Bearer club'},method:path?'POST':'GET',body:JSON.stringify(body)
      }),store,{wallet,playtest:true,receivedAt});
      assert.equal(response.status,200);
      return response.json();
    };
    assert.equal((await ctx.fixture(b,'/'+fixture)).status,403);
    let model=await match();
    assert.equal(model.clubs[0].name,'Hazel Shore');
    const game=start.games.find(g=>g.round===round && g.sides.includes('manager'));
    assert.ok(game.sides.includes(model.clubs[1].id));
    model=await match('/ready',model.defaults[0]);
    if(round===1){
      store.close();
      store=openStore(ctx.file);
      division=store.division({wallet,payer});
      assert.ok((await match()).live);
      assert.equal((await view()).fixture,fixture);
    }
    division.settle();
    assert.equal((await view()).completed,round-1);
    for(let step=0;!model.result && step<24;step++)model=await match('/fast-forward');
    assert.ok(model.result,'Round '+round+' still in '+model.live?.phase+' at '+model.live?.second);
    const report=ctx.office.report(wallet,id,'division',fixture);
    assert.equal(report.away,game.sides[1]==='manager');
    assert.equal(model.plans[1].tactic,start.teams.find(t=>t.id===model.clubs[1].id).style);
    division.settle();
    division.settle();
    const saved=await view();
    assert.equal(saved.completed,round);
    assert.equal(saved.receipts.length,round+1);
    assert.ok(saved.table.every(r=>r.played===round && r.ready===0));
    assert.equal(saved.games.filter(g=>g.final).length,5*round);
    assert.deepEqual(saved.games.find(g=>g.id===game.id).final.score,
      game.sides[0]==='manager' || !model.result.score?model.result.score:model.result.score.slice().reverse());
    assert.equal((await call({season,round})).status,409);
    const receipt=JSON.parse(saved.receipts.at(-1).payload);
    assert.equal(receipt.previous,saved.receipts.at(-2).hash);
    assert.equal(receipt.results.length,5);
    assert.ok(!JSON.stringify(receipt).includes(wallet));
  }
  assert.equal((await call({season,round:19})).status,409);
  assert.equal(ctx.find(a,id).matches.length,0);
});

test('Devnet only, capped fee, exact signed bytes survive lost responses, tampering and expiry',async t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const payer=Keypair.generate(),sent=[];
  const genesis='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
  let network='other',height=1,receipt=null,fee=10001;
  const rpc={
    getGenesisHash:async()=>network,getBlockHeight:async()=>height,
    getLatestBlockhash:async()=>({blockhash:addr(Keypair.generate()),lastValidBlockHeight:100}),
    getFeeForMessage:async()=>({value:fee}),getTransaction:async()=>receipt,
    sendRawTransaction:async raw=>{sent.push(raw);throw Error('lost reply');}
  };
  const queue=receiptQueue(db,payer,rpc);
  enqueue(db,0,{season:'abc'});
  assert.throws(()=>enqueue(db,0,{}));
  assert.throws(()=>enqueue(db,19,{}));
  await assert.rejects(queue.publish());
  network=genesis;
  await assert.rejects(queue.publish());
  assert.equal(sent.length,0);
  fee=5000;
  await assert.rejects(Promise.all([queue.publish(),queue.publish()]),/lost reply/);
  const again=receiptQueue(db,payer,rpc);
  await assert.rejects(again.publish(),/lost reply/);
  assert.equal(sent.length,2);
  assert.deepEqual(sent[0],sent[1]);
  const tx=Transaction.from(sent[0]);
  assert.equal(tx.instructions.length,1);
  assert.ok(tx.verifySignatures());
  assert.equal(tx.instructions[0].data.toString(),'ballerz:division:v1:'+queue.list()[0].hash);
  height=101;
  await assert.rejects(again.publish(),/expired/);
  assert.equal(sent.length,2);
  receipt={meta:{err:null},slot:42,transaction:{signatures:[bs58.encode(tx.signature)],message:{serialize:()=>Buffer.of(1)}}};
  await assert.rejects(again.publish());
  receipt.transaction.message=tx.compileMessage();
  receipt.meta.err='failed';
  await assert.rejects(again.publish());
  assert.equal(queue.list()[0].slot,null);
  receipt.meta.err=null;
  await again.publish();
  await again.publish();
  assert.equal(queue.list()[0].slot,42);
  assert.equal(sent.length,2);
});
