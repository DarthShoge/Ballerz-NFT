import {tradingClubs,day,addr,a,b,g} from '../test-support/club-office.mjs';
import {PublicKey,Transaction} from '@solana/web3.js';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {saleWorld} from './club-sale-world.mjs';
import {hash} from '../src/paid-term.js';

function chain({db,a,b,seller,buyer}){
  const seat=({id})=>{
    const {original,rank}=db.prepare('SELECT original,rank FROM founder_entries WHERE club=?').get(id);
    return {rank,group:String(new PublicKey(hash(JSON.stringify(['founder-claim',original]))))};
  };
  const sellerSeat=seat(seller),buyerSeat=seat(buyer);
  const world=saleWorld(Math.floor(Date.now()/1000)-3,false,{a,b,seller:{id:seller.id,...sellerSeat},buyer:{id:buyer.id,...buyerSeat}});
  const network={book:String(world.bank.book),program:String(world.cfg.program),mint:String(world.bb)};
  return {world,network,sellerSeat,buyerSeat};
}

export function marketWorld(t){
  const trade=tradingClubs(t,{start:Date.now()-2*day,price:310000,chain});
  const {list,command,terms,market,buyer,player,trial,ctx}=trade;
  const listing=list();
  command(b,'marketInterest',{...terms,listing});
  const {interest,buyerHandle}=market().listings[0].interests[0];
  command(a,'marketSelect',{...terms,listing,interest,buyer:buyer.id,buyerHandle});
  assert.equal(player.mint,String(trial.world.playerMint));assert.equal(player.fee,250000);
  const db=new DatabaseSync(ctx.file);
  t.after(()=>db.close());
  return {...trade,listing,db,world:trial.world};
}
const sign=(key,wire)=>{
  const tx=Transaction.from(Buffer.from(wire,'base64'));
  tx.partialSign(key);
  return tx.serialize({requireAllSignatures:false}).toString('base64');
};

export async function sponsoredSale(t,rpc,market){
  const {world,ctx,db,player,listing,seller,buyer}=market;
  const {league,manifest,bank}=world;
  const cfg={network:'test',genesis:await rpc.getGenesisHash(),program:String(world.cfg.program),
    league:addr(league),bb:String(bank.bb),trustees:manifest.trustees.map(String),maxTotalLamports:6000000};
  const exchange=()=>ctx.office.exchange;
  const prepare=patch=>exchange().prepare(rpc,{...cfg,...patch},listing);
  ctx.advance(Date.now()-ctx.view(a).now);
  await assert.rejects(prepare({network:'launch'}));
  await assert.rejects(prepare({genesis:String(league.publicKey)}));
  await assert.rejects(prepare(),/annual wage/);
  const start=Math.floor(Date.now()/1000)-39*86400;
  db.prepare('INSERT INTO world_clock VALUES(1,?)').run(start*1000);
  const agreement=await prepare();
  const proof=JSON.parse(db.prepare('SELECT evidence FROM player_wage_proofs WHERE mint=?').get(player.mint).evidence);
  assert.equal(proof.annualBB,player.wage);assert.equal(proof.club,seller.id);assert.ok(proof.escrow);
  const quote=key=>exchange().review(addr(key),listing);
  assert.throws(()=>quote(g));
  const offer=quote(a),bid=quote(b);
  assert.equal(offer.wire,bid.wire);assert.equal(offer.agreement,agreement);
  assert.equal(bid.total,310000+offer.wages);assert.equal(offer.proceeds,60000);
  assert.equal(offer.recovered,250000);
  const approve=(key,wire)=>exchange().review(addr(key),listing,wire);
  const left=sign(a,offer.wire),right=sign(b,bid.wire);
  assert.throws(()=>approve(b,left));assert.throws(()=>approve(a,sign(b,left)));
  const wrong=Transaction.from(Buffer.from(offer.wire,'base64'));
  wrong.instructions[2].data.writeBigUInt64LE(1n,17);
  assert.throws(()=>approve(a,sign(a,wrong.serialize({requireAllSignatures:false}).toString('base64'))));
  assert.ok(approve(a,left).sellerSigned);
  assert.equal(quote(b).wire,bid.wire);
  const submit=(patch={},key=league,connection=rpc)=>exchange().relay(connection,{...cfg,...patch},listing,key);
  await assert.rejects(submit(),/Both owners/);
  ctx.restart();
  assert.equal(await prepare(),agreement);
  assert.ok(approve(b,right).buyerSigned);assert.ok(approve(b,right).buyerSigned);
  await assert.rejects(submit({maxTotalLamports:1}),/budget/);
  await assert.rejects(submit({},g));
  db.prepare('INSERT INTO club_commitments VALUES(?,?,1,0)').run(buyer.id,'temporary');
  await assert.rejects(submit());
  db.prepare('DELETE FROM club_commitments WHERE club=?').run(buyer.id);
  assert.equal(exchange().locked(seller.id),undefined);
  const before=await rpc.getBalance(league.publicKey,'finalized');
  let sent;
  const interrupt=Object.create(rpc);
  interrupt.sendRawTransaction=async(...args)=>{
    sent=await rpc.sendRawTransaction(...args);throw Error('Lost response');
  };
  await assert.rejects(submit({},league,interrupt),/Lost response/);
  assert.ok(sent);assert.equal(exchange().locked(seller.id),listing);assert.equal(exchange().locked(buyer.id),listing);
  assert.throws(()=>market.command(a,'marketCancel',{listing}));
  assert.throws(()=>ctx.act(b,'handover',{wallet:addr(g)},buyer.id));
  const row=db.prepare('SELECT * FROM club_sales').get();
  assert.equal(row.signature,sent);assert.equal(row.state,'pending');
  ctx.restart();
  assert.equal((await rpc.confirmTransaction(sent,'finalized')).value.err,null);
  await assert.rejects(submit({genesis:String(league.publicKey)}));
  const first=await exchange().reconcile(rpc,cfg,listing);
  const second=await submit();
  assert.deepEqual(first,second);assert.equal(first.state,'confirmed');
  assert.equal(first.signature,sent);
  const cost=first.receipt.fee+first.receipt.rent;
  assert.equal(before-await rpc.getBalance(league.publicKey,'finalized'),cost);
  assert.deepEqual(db.prepare('SELECT charge FROM club_sales').all().map(r=>r.charge),[cost]);
  return {sig:sent,plan:JSON.parse(row.job).plan,wages:offer.wages};
}
