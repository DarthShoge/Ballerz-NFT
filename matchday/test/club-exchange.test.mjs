import test from 'node:test';
import assert from 'node:assert/strict';
import {Transaction} from '@solana/web3.js';
import bs58 from 'bs58';
import {a,b,g,addr} from '../test-support/club-office.mjs';
import {transferOffice,sign} from '../test-support/transfer-office.mjs';

test('club transfer signatures are private, expire with the quote and lapse on withdrawal',async t=>{
  const {db,prepare,review,approve,ctx,command,listing,interest,relay,sent}=transferOffice(t);
  await prepare();
  assert.throws(()=>review(g));
  const old=review(a);
  const signed=sign(a,old.wire);
  assert.throws(()=>review(a,signed+'AAA'));
  assert.throws(()=>review(b,signed));
  approve(a);
  assert.equal(review(b).wire,old.wire);
  ctx.advance(old.until-ctx.view(a).now);
  assert.throws(()=>approve(b));
  await assert.rejects(relay());
  await prepare();
  assert.equal(review(b).sellerSigned,false);
  assert.throws(()=>review(a,signed));
  approve(a);approve(b);
  command(b,'marketWithdraw',{listing,interest});
  await assert.rejects(relay());
  assert.equal(db.prepare('SELECT count(*) n FROM club_sales').get().n,0);
  assert.equal(sent.length,0);
});

test('no quote with divergent custody, calendar, approval, signer or opening assessment',async t=>{
  const {accounts,db,prepare,cfg,rpc,player,listing}=transferOffice(t);
  const endpoint=rpc.rpcEndpoint;
  rpc.rpcEndpoint='https://remote.invalid';
  await assert.rejects(prepare(),/local test validator/);rpc.rpcEndpoint=endpoint;
  for(const [i,offset] of [[0,192],[1,96],[2,120],[3,64],[4,64],[5,96],[6,32],[7,0]]){
    accounts[i].data[offset]^=1;
    await assert.rejects(prepare());
    accounts[i].data[offset]^=1;
  }
  await prepare();
  db.prepare('UPDATE player_wage_rates SET annualBB=annualBB+1 WHERE mint=?').run(player.mint);
  await assert.rejects(prepare(),/wage evidence/);
  db.prepare('UPDATE player_wage_rates SET annualBB=annualBB-1 WHERE mint=?').run(player.mint);
  db.prepare("UPDATE market_approvals SET proof=json_set(proof,'$.order.params.price','1') WHERE ref=?").run(listing);
  await assert.rejects(prepare(),/negotiation/);
  assert.equal(db.prepare('SELECT count(*) n FROM player_wage_proofs').get().n,1);
  assert.equal(JSON.parse(db.prepare('SELECT doc FROM club_network').get().doc).league,cfg.league);
});

test('sponsor refuses stale decisions or cashouts and retries the same bytes despite ambiguous history',async t=>{
  const {prepare,approve,relay,db,ctx,listing,accounts,cfg,seller,buyer,exchange,rpc,sent}=transferOffice(t);
  await prepare();approve(a);approve(b);
  accounts[1].data.writeBigUInt64LE(2n,0);
  await assert.rejects(relay(),/Fresh approval/);
  accounts[1].data.writeBigUInt64LE(1n,0);
  db.prepare("INSERT INTO club_cashouts VALUES(?,'{}')").run(buyer.id);
  await assert.rejects(relay(),/pending club/);
  db.exec('DELETE FROM club_cashouts');
  cfg.maxTotalLamports=1000;
  await assert.rejects(relay(),/budget/);
  cfg.maxTotalLamports=6000000;
  const first=await relay();
  ctx.restart();
  const again=await relay();
  assert.deepEqual(first,again);
  assert.equal(sent.length,2);assert.ok(sent[0].equals(sent[1]));
  assert.equal(exchange().locked(seller.id),listing);
  assert.equal(exchange().locked(buyer.id),listing);
  assert.throws(()=>ctx.act(a,'handover',{wallet:addr(g)},seller.id));
  rpc.getBlockHeight=async()=>86;
  rpc.getSignatureStatuses=async()=>({value:[{confirmationStatus:'confirmed'}]});
  await assert.rejects(relay(),/missing transfer history/);
  rpc.getSignatureStatuses=async()=>({value:[null]});
  accounts[5].data[32]^=1;
  await assert.rejects(relay(),/missing transfer history/);
  accounts[5].data[32]^=1;
  assert.equal((await relay()).state,'expired');
  assert.equal(exchange().locked(seller.id),undefined);
  assert.equal(exchange().locked(buyer.id),undefined);
  assert.equal(sent.length,2);
  assert.equal(db.prepare('SELECT charge FROM club_sales').get().charge,3015000);
  await assert.rejects(relay());
});

test('a failed finalized trade unlocks both clubs only after matching the signed transaction and fee',async t=>{
  const {prepare,approve,relay,db,seller,buyer,exchange,rpc,sent}=transferOffice(t);
  await prepare();approve(b);approve(a);await relay();
  const tx=Transaction.from(sent[0]),message=tx.compileMessage();
  const transaction={message,signatures:tx.signatures.map(s=>bs58.encode(s.signature))};
  const preBalances=message.accountKeys.map(()=>1000000),postBalances=preBalances.slice();
  const meta={err:{InstructionError:[2,'InvalidArgument']},fee:15000,preBalances,postBalances};
  rpc.getTransaction=async()=>({transaction,meta});
  await assert.rejects(relay());
  assert.ok(exchange().locked(seller.id));
  postBalances[0]-=meta.fee;
  assert.equal((await relay()).state,'failed');
  assert.equal(exchange().locked(seller.id),undefined);assert.equal(exchange().locked(buyer.id),undefined);
  assert.equal(db.prepare('SELECT charge FROM club_sales').get().charge,15000);
});
