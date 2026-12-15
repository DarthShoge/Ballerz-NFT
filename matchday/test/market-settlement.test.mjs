import test from 'node:test';
import assert from 'node:assert/strict';
import * as sdk from '@solana/web3.js';
import {transferOffice,sign} from '../test-support/transfer-office.mjs';
import {origin,addr,a,b,g,m} from '../test-support/club-office.mjs';
import {officeApi} from '../src/club-office.js';
import {reviewedTransfer,signedTransfer} from '../public/transfer-message.js';

function start(t){
  const f=transferOffice(t);
  const {ctx,listing,seller}=f;
  const request=(key,patch={},options={})=>{
    const wallet=addr(key);
    const session={origin,wallet,epoch:options.epoch??ctx.office.version(wallet)};
    return officeApi(new Request(origin+'/api/office/settlement'+(options.path??''),{
      method:options.method??'POST',headers:{origin:options.origin??origin,'content-type':options.type??'application/json'},
      body:JSON.stringify({club:seller.id,listing,action:'review',...patch})}),ctx.office,session);
  };
  return {...f,request};
}

test('owner review is private, revocable, tied to one wallet, origin, club, action and exact transaction',async t=>{
  const {ctx,prepare,request,listing,seller,buyer,market,relay}=start(t);
  ctx.act(a,'appoint',{role:'manager',wallet:addr(m)},seller.id);
  ctx.act(m,'join',{role:'manager'},seller.id);
  assert.equal((await request(a)).status,403);
  await prepare();
  for(const key of [b,g,m])assert.equal((await request(key)).status,403);
  for(const options of [{method:'PUT'},{origin:'http://localhost:1111'},{path:'?scope=other'},{epoch:99},{type:'text/plain'}])
    assert.equal((await request(a,{},options)).status,403);
  for(const patch of [{listing:'unknown'},{action:'relay'},{signed:''},{program:addr(g)},{club:buyer.id},{action:'sign'}])
    assert.equal((await request(a,patch)).status,403);
  const res=await request(a);
  assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/no-store/);
  const q=await res.json();
  assert.ok(!('deal' in q || 'plan' in q || 'controller' in q));
  const {settlement,listings}=market();
  assert.ok(!JSON.stringify(settlement).includes(q.wire));
  const expected={offer:listings[0],approval:settlement.approvals[0],network:settlement.network,club:seller,wallet:addr(a)};
  const tx=reviewedTransfer(q,expected,sdk);
  for(const patch of [{agreement:addr(g)},{price:1},{wallet:addr(g)},{wire:q.wire+'A'},{sellerKey:addr(g)},
    {buyerId:addr(g)},{bb:addr(g)},{program:addr(g)},{league:addr(g)},{wages:0},{book:addr(g)},{until:q.until-1},
    {recovered:2},{proceeds:1},{sellerRevision:9},{buyerVersion:0},{maximum:6000001},{side:'buyer'}])
    assert.throws(()=>reviewedTransfer({...q,...patch},expected,sdk));
  const changed=reviewedTransfer(q,expected,sdk);
  changed.add(sdk.SystemProgram.transfer({fromPubkey:a.publicKey,toPubkey:g.publicKey,lamports:1}));
  changed.partialSign(a);
  assert.throws(()=>signedTransfer(q,changed));
  tx.partialSign(a);
  const signed=signedTransfer(q,tx);
  assert.equal(signed,sign(a,q.wire));
  assert.equal((await request(b,{action:'sign',club:buyer.id,signed})).status,403);
  assert.equal((await request(a,{action:'sign',signed})).status,200);
  const bid=await (await request(b,{club:buyer.id})).json();
  assert.equal(bid.wire,q.wire);assert.ok(bid.sellerSigned);
  const response=reviewedTransfer(bid,{...expected,offer:market(b).listings[0],club:buyer,wallet:addr(b)},sdk);
  response.partialSign(b);
  assert.equal((await request(b,{club:buyer.id,action:'sign',signed:signedTransfer(bid,response)})).status,200);
  assert.equal(ctx.office.exchange.progress(listing).state,'ready');
  const pending=await relay();
  assert.equal(ctx.office.exchange.progress(listing).state,'pending');
  assert.equal((await request(a,{action:'sign',signed})).status,403);
  const history=market(b).settlement.history;
  assert.equal(history.length,1);assert.equal(history[0].signature,pending.signature);
  assert.ok(!JSON.stringify(history).includes(q.wire));
});

import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localOperator,operate} from '../scripts/club-transfer.mjs';

test('the operator only accepts a local port, positive cap and exact disposable test signer',t=>{
  const {cfg,league}=transferOffice(t);
  const options={...cfg,port:8899};
  for(const patch of [{port:'8899'},{port:0},{port:65536},{network:'launch'},{maxTotalLamports:0}])
    assert.throws(()=>localOperator({...options,...patch}));
  const path=mkdtempSync(join(tmpdir(),'test-sponsor-')),file=join(path,'key.json');
  writeFileSync(file,JSON.stringify([...league.secretKey]),{mode:0o600});
  t.after(()=>{unlinkSync(file);rmdirSync(path);});
  const {key,rpc}=localOperator(options,file);
  assert.equal(rpc.rpcEndpoint,'http://127.0.0.1:8899');
  assert.equal(addr(key),addr(league));
  assert.throws(()=>localOperator({...options,league:addr(g)},file));
  writeFileSync(file,JSON.stringify([...league.secretKey].map(n=>n+256)));
  assert.throws(()=>localOperator(options,file));
});

test('bounded watch sponsors one pair of approvals and checks finality without a second send',async t=>{
  const {cfg,rpc,listing,league,exchange,approve,finalize,ctx,sent}=start(t);
  const run=(action,key,pause)=>operate(exchange(),{rpc,cfg,listing,key,action},()=>{},pause);
  await assert.rejects(run('watch',g));
  await assert.rejects(run('relay'));
  await assert.rejects(run('reconcile',league));
  await assert.rejects(run('sign',league));
  const prepared=await run('prepare');
  assert.equal(prepared.state,'waiting');
  let i=0;
  const result=await run('watch',league,async()=>{
    if(++i===1)approve(a);
    if(i===2)approve(b);
    if(i===3)finalize(Math.floor(ctx.view(a).now/1000));
  });
  assert.equal(result.state,'registered');
  assert.equal((await run('status')).signature,result.signature);
  assert.equal((await run('reconcile')).signature,result.signature);
  assert.equal(sent.length,1);
});

test('watch stops on changed blockhash or no approvals and never submits a replacement',async t=>{
  const {cfg,rpc,listing,league,exchange,approve,ctx,sent,prepare}=start(t);
  const watch=pause=>operate(exchange(),{rpc,cfg,listing,action:'watch',key:league},()=>{},pause);
  await assert.rejects(watch(async()=>{}),/without both/);
  const old=exchange().progress(listing);
  await assert.rejects(watch(async()=>{
    ctx.advance(70000);
    await prepare();approve(a);approve(b);
  }),/Check the local/);
  assert.notEqual(exchange().progress(listing).blockhash,old.blockhash);
  await assert.rejects(exchange().relay(rpc,cfg,listing,league,old));
  assert.equal(sent.length,0);
});
