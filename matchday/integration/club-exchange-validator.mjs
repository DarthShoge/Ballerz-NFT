import {tradingClubs,day,addr,a,b,g} from '../test-support/club-office.mjs';
import {PublicKey,Transaction} from '@solana/web3.js';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {saleWorld} from './club-sale-world.mjs';
import {hash} from '../src/paid-term.js';
import {treasuryJournal} from '../src/treasury-journal.js';
import {operate,localOperator} from '../scripts/club-transfer.mjs';
import {origin} from '../test-support/club-office.mjs';
import {officeApi} from '../src/club-office.js';
import {auditSales} from '../src/club-sale-ledger.js';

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
  const squad=(key,c)=>ctx.find(key,c.id).squad;
  const savePlan=(key,c,xi)=>ctx.act(key,'squadPlan',{version:squad(key,c).version,
    formation:'4-4-2',tactic:'press',xi:xi.join(','),promises:[]},c.id);
  const oldXI=squad(a,seller).players.slice(0,11).map(p=>p.id);
  savePlan(a,seller,oldXI);
  const existing=await (await ctx.fixture(a,'',{opponent:'computer',clubId:seller.id})).json();
  const operator=action=>operate(exchange(),{...localOperator({...cfg,port:Number(new URL(rpc.rpcEndpoint).port)}),cfg,listing,action});
  const {agreement}=await operator('prepare');
  assert.equal((await operator('status')).state,'waiting');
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
  const post=async(key,club,signed)=>{
    const wallet=addr(key);
    const res=await officeApi(new Request(origin+'/api/office/settlement',{method:'POST',
      headers:{origin,'content-type':'application/json'},
      body:JSON.stringify({action:signed?'sign':'review',club,listing,signed})}),
      ctx.office,{origin,wallet,epoch:ctx.office.version(wallet)});
    assert.equal(res.status,200);
    return res.json();
  };
  assert.equal((await post(a,seller.id)).wire,offer.wire);
  assert.ok((await post(a,seller.id,left)).sellerSigned);
  assert.equal(quote(b).wire,bid.wire);
  const submit=(patch={},key=league,connection=rpc)=>exchange().relay(connection,{...cfg,...patch},listing,key);
  await assert.rejects(submit(),/Both owners/);
  ctx.restart();
  assert.equal(await prepare(),agreement);
  assert.ok((await post(b,buyer.id,right)).buyerSigned);assert.ok(approve(b,right).buyerSigned);
  assert.equal((await operator('status')).state,'ready');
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
  const beforeSeller=squad(a,seller),beforeBuyer=squad(b,buyer);
  assert.throws(()=>ctx.office.starters.friendly(seller.id,'unsettled'));
  db.exec(`CREATE TRIGGER fail_second BEFORE INSERT ON starter_teams WHEN NEW.club=(SELECT club FROM starter_teams
    WHERE json_extract(doc,'$.bought') IS NULL LIMIT 1) BEGIN SELECT RAISE(ABORT,'second roster interrupted'); END`);
  await assert.rejects(exchange().reconcile(rpc,cfg,listing),/second roster interrupted/);
  assert.equal(db.prepare('SELECT state FROM club_sales').get().state,'confirmed');
  assert.equal(db.prepare('SELECT count(*) n FROM club_registrations').get().n,0);
  assert.equal(squad(a,seller).version,beforeSeller.version);
  assert.equal(squad(b,buyer).version,beforeBuyer.version);
  assert.equal(exchange().locked(buyer.id),listing);
  db.exec('DROP TRIGGER fail_second');ctx.restart();
  const first=await operator('reconcile');
  const second=await submit();
  assert.deepEqual(first,second);assert.equal(first.state,'registered');
  assert.equal(db.prepare('SELECT count(*) n FROM club_registrations').get().n,1);
  assert.equal(exchange().locked(seller.id),undefined);assert.equal(exchange().locked(buyer.id),undefined);
  assert.equal(squad(a,seller).players.length,17);assert.equal(squad(b,buyer).players.length,19);
  assert.ok(squad(a,seller).planStale);assert.equal(squad(a,seller).rolePlan,null);
  assert.equal(squad(a,seller).players.some(p=>p.mint===player.mint),false);
  assert.ok((await (await ctx.fixture(a,'/'+existing.id)).json()).defaults[0].xi.includes(player.id));
  const arrival=squad(b,buyer).players.find(p=>p.mint===player.mint);
  assert.equal(arrival.id,player.id);assert.equal(arrival.fee,0);
  assert.equal(arrival.joinedAt,first.receipt.effective*1000);
  assert.equal(arrival.trainingId,player.mint);
  const canTrain=key=>ctx.training.view(addr(key)).teams.some(team=>team.players.some(p=>p.mint===player.mint));
  assert.equal(canTrain(a),false);assert.equal(canTrain(b),true);
  assert.ok(!market.market().listings.length);
  assert.ok(market.market(b).eligible.includes(player.id));
  const xi=squad(b,buyer).players.slice(0,11).map(p=>p.id);
  xi[0]=player.id;savePlan(b,buyer,xi);
  const match=await (await ctx.fixture(b,'',{opponent:'computer',clubId:buyer.id})).json();
  assert.deepEqual((await (await ctx.fixture(b,'/'+match.id)).json()).defaults[0].xi,xi);
  assert.ok(!ctx.office.starters.friendly(seller.id,'new-game').squad.some(p=>p.id===player.id));
  assert.equal(first.signature,sent);
  const ledger=treasuryJournal(db).ledger('test');
  const cost=first.receipt.fee+first.receipt.rent;
  assert.equal(ledger.fees+ledger.rent,cost);
  for(const [address,initial] of [[world.buyer.address,504000],[world.seller.address,0],[bank.book,0]]){
    const observed=Number((await rpc.getTokenAccountBalance(bank.account(address))).value.amount);
    assert.equal(observed,initial+ledger.changes.get(String(address)));
  }
  assert.equal(ledger.sales.length,1);
  await auditSales(rpc,bank,ledger);
  await assert.rejects(auditSales(rpc,bank,{...ledger,unresolved:1}));
  const altered=structuredClone(ledger);
  altered.sales[0].receipt.price++;
  await assert.rejects(auditSales(rpc,bank,altered));
  assert.equal(before-await rpc.getBalance(league.publicKey,'finalized'),cost);
  assert.deepEqual(db.prepare('SELECT charge FROM club_sales').all().map(r=>r.charge),[cost]);
  return {sig:sent,plan:JSON.parse(row.job).plan,wages:offer.wages};
}
