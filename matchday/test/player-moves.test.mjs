import test from 'node:test';
import assert from 'node:assert/strict';
import {a,b,addr} from '../test-support/club-office.mjs';
import {transferOffice} from '../test-support/transfer-office.mjs';

for(const seconds of [-1,0,1])test('registration uses settlement time relative to sheet lock '+seconds,async t=>{
  const {prepare,approve,relay,finalize,ctx,buyer,seller,player,market,db,sent}=transferOffice(t,{fixture:true});
  const read=(key,c)=>ctx.find(key,c.id).squad;
  const submit=(key,c)=>{
    const {sheet,version}=read(key,c);
    const xi=sheet.xi.map(p=>p.id);
    ctx.act(key,'squadSheet',{version,fixture:sheet.fixture,xi:xi.join(',')},c.id);
    return xi;
  };
  assert.equal(submit(a,seller)[0],player.id);
  const before=submit(b,buyer);
  const deadline=read(a,seller).sheet.deadline;
  await prepare();approve(a);approve(b);
  const pending=await relay();
  assert.equal(pending.state,'pending');
  ctx.advance(41000);
  const play=()=>ctx.office.starters.league.play('transfer-test',{id:'transfer-season',exits:[]});
  assert.throws(play,/pending transfer/);
  finalize(deadline/1000+seconds);
  const cleared=await relay();
  assert.equal(cleared.state,'registered');assert.deepEqual(await relay(),cleared);
  assert.equal(sent.length,1);
  assert.equal(read(a,seller).players.some(p=>p.id===player.id),false);
  assert.equal(read(b,buyer).players.filter(p=>p.id===player.id).length,1);
  const result=play();
  assert.equal(result.plans[0].xi.includes(player.id),seconds>=0);
  assert.deepEqual(result.plans[1].xi,before);
  assert.equal(read(a,seller).history.at(-1).receipt.xi[0],player.id);
  // A late settlement changes the visible squad but never moves a played
  // performance across clubs. The old receipt alone is not an appearance.
  const played=(key,c)=>ctx.office.report(addr(key),c.id,'league','transfer-test').players;
  assert.equal(played(a,seller).some(p=>p.id===player.id && p.started),seconds>=0);
  assert.ok(!played(b,buyer).some(p=>p.id===player.id));
  assert.equal(ctx.find(a,seller.id).form[0].players.some(p=>p.id===player.id),seconds>=0);
  assert.ok(!ctx.find(b,buyer.id).form.some(r=>r.players.some(p=>p.id===player.id)));
  assert.equal(market().eligible.includes(player.id),false);
  assert.ok(market(b).eligible.includes(player.id));
  assert.throws(()=>db.exec('DELETE FROM club_registrations'),/immutable/);
  assert.ok(ctx.training.view(addr(b)).teams.some(team=>team.players.some(p=>p.mint===player.mint)));
});

import {Keypair} from '@solana/web3.js';
import {fundedReceipts} from '../integration/starter-receipts.mjs';
import {marketTerms} from '../public/market-terms.js';

test('a purchase survives the free-to-funded switch and an onward listing carries no new grant',async t=>{
  const {prepare,approve,relay,finalize,ctx,buyer,player,market,db,trial,command}=transferOffice(t);
  const read=()=>ctx.find(b,buyer.id).squad;
  await prepare();approve(a);approve(b);await relay();
  finalize(Math.floor(ctx.view(b).now/1000));
  const result=await relay();assert.equal(result.state,'registered');
  const admin=cmd=>ctx.office.starters.admin(cmd);
  admin({action:'play',id:read().sheet.fixture});
  admin({action:'catalogue',titles:Object.fromEntries(read().offer.map(p=>[p.id,addr(Keypair.generate())]))});
  const {offer,draw,version,quote}=read();
  ctx.act(b,'squadApprove',{version,round:draw.id,order:draw.orderHash,fee:String(quote.fee),wages:String(quote.wage)},buyer.id);
  const post=fundedReceipts(db,buyer.id,trial.network,null);
  for(const item of offer){post(item,false);post(item,true);}
  admin({action:'confirm',club:buyer.id});
  const roster=read().players;
  assert.equal(roster.length,19);
  assert.ok(roster.every(p=>p.mint));
  const incoming=roster.find(p=>p.mint===player.mint);
  assert.equal(incoming.arrival,result.signature);
  assert.equal(market(b).eligible.length,19);
  const terms=marketTerms(incoming,buyer,140000,market(b).now+60000);
  assert.equal(terms.grant,'0');
  assert.throws(()=>command(b,'marketList',{...terms,grant:String(player.fee)}));
  command(b,'marketList',terms);
  assert.equal(market(b).listings[0].terms.grant,'0');
});

import {ledgerFor,ledgerRows} from '../public/club-finances.js';
import {treasuryJournal} from '../src/treasury-journal.js';
import {treasury} from '../src/treasury.js';

test('a confirmed shortfall is posted once to club finances without inventing a buyer or seller debt',async t=>{
  const {db,ctx,prepare,approve,relay,finalize,cfg,buyer,seller}=transferOffice(t);
  await prepare();approve(a);approve(b);await relay();
  const journal=treasuryJournal(db);
  assert.equal(journal.ledger('test').unresolved,1);
  assert.ok(!journal.wallet(seller.id).transfers);
  finalize(Math.floor(ctx.view(a).now/1000));
  const {signature,receipt}=await relay();ctx.restart();
  const report=(key,c)=>{
    const club=ctx.find(key,c.id);
    const entries=ledgerFor(club,ctx.view(key).now).groups.find(([k])=>k==='transfers');
    assert.equal(ledgerRows(entries,'missing').length,0);
    return ledgerRows(entries,signature);
  };
  const sale=report(a,seller),purchase=report(b,buyer);
  assert.equal(sale.length,1);assert.equal(purchase.length,1);
  assert.equal(sale[0].amount,'0 test BB');
  assert.match(sale[0].source,/Grant repaid 150,000 test BB · Written off 100,000 test BB/);
  assert.equal(purchase[0].amount,'150,000 test BB');assert.match(purchase[0].source,/Wages held/);
  const state=journal.ledger('test'),bank=treasury({...cfg,operator:cfg.league,mint:cfg.bb});
  assert.equal(state.changes.get(String(bank.book)),150000);
  assert.equal(state.changes.get(String(bank.clubVault(seller.id))),0);
  assert.equal(state.changes.get(String(bank.clubVault(buyer.id))),-150000);
  assert.equal(state.fees,receipt.fee);assert.equal(state.rent,receipt.rent);
  assert.throws(()=>db.exec("UPDATE club_sales SET charge=0"),/settlement/);
  assert.throws(()=>db.exec("DELETE FROM club_sales"),/immutable/);
  assert.equal(journal.ledger('launch').changes.size,0);
});

import {ed25519} from '@noble/curves/ed25519';
import {weekMessage} from '../public/week-message.js';
import {origin} from '../test-support/club-office.mjs';
import {randomUUID} from 'node:crypto';

for(const completed of [false,true])test('training is held until a pending sale resolves · completed '+completed,async t=>{
  const {prepare,approve,relay,finalize,ctx,player,rpc,db}=transferOffice(t);
  function book(){
    const {week,now,epoch,wallet,teams:[team]}=ctx.training.view(addr(a));
    const {mint,name,proof,skills}=team.players.find(p=>p.mint===player.mint);
    const order={week,epoch,wallet,origin,id:randomUUID(),action:'book',team:team.id,expires:now+90000,
      repeat:true,primary:{mint,name,proof,skill:skills[0]},backup:null};
    const signature=Buffer.from(ed25519.sign(Buffer.from(weekMessage(order)),a.secretKey.slice(0,32))).toString('base64');
    ctx.training.submit(wallet,origin,{order,signature});
  }
  const status=()=>db.prepare('SELECT status FROM focused_sessions WHERE mint=?').get(player.mint).status;
  book();await prepare();approve(a);approve(b);await relay();
  const effective=Math.floor(ctx.view(a).now/1000);
  assert.throws(book,/eligible/);
  ctx.advance(62000);ctx.training.tick();
  assert.equal(status(),'reserved');
  if(completed)finalize(effective);
  else rpc.getBlockHeight=async()=>86;
  await relay();ctx.training.tick();
  assert.equal(status(),completed?'released':'completed');
  assert.equal(db.prepare('SELECT active FROM training_plans').get().active,completed?0:1);
});

import {g,m} from '../test-support/club-office.mjs';
test('a pending sale remains recoverable but cannot be broadcast during wallet recovery',async t=>{
  const {prepare,approve,relay,finalize,ctx,seller,buyer,sent,player,db}=transferOffice(t);
  ctx.act(a,'appoint',{role:'guardian',wallet:addr(g)},seller.id);
  ctx.act(g,'join',{role:'guardian'},seller.id);
  await prepare();approve(a);approve(b);
  const submitted=await relay();
  assert.equal(sent.length,1);
  ctx.act(g,'recover',{wallet:addr(m)},seller.id);
  assert.deepEqual(await relay(),submitted);assert.equal(sent.length,1);
  finalize(Math.floor(ctx.view(b).now/1000));
  assert.equal((await relay()).state,'registered');
  assert.equal(sent.length,1);
  assert.ok(ctx.find(b,buyer.id).squad.players.some(p=>p.id===player.id));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM club_sales').get().n,1);
});
