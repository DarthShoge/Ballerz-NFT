import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { Keypair } from '@solana/web3.js';
import { openStore } from '../src/local-store.js';
import { openGrantLedger } from '../src/grant-ledger.js';
import { youthDiscount } from '../src/youth-credits.js';
import { GAME_YEAR_MS } from '../src/world-clock.js';

test('regular youth credit rounds down to whole BB and caps the treasury discount',()=>{
  assert.deepEqual([1,3,4,250000,399999,400000,900000].map(youthDiscount),[0,0,1,62500,99999,100000,100000]);
  for (const fee of [0,-1,3.5,Infinity]) assert.throws(()=>youthDiscount(fee));
});

test('only the allocated manager can reserve an earned credit, and competing signings and resale cannot reuse it',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'youth-')),sporting=join(dir,'sporting.db'),file=join(dir,'market.db');
  const [seller,buyer,other,sponsor,bbMint,treasury]=Array.from({length:6},()=>Keypair.generate().publicKey);
  const key=()=>String(Keypair.generate().publicKey), creditMint=key(), now=Date.now();
  const store=openStore(sporting);
  store.worldStart(now-9*GAME_YEAR_MS);
  const sport=new DatabaseSync(sporting);
  const insert=sport.prepare('INSERT INTO sporting_players VALUES(?,?,?,?,?)');
  insert.run('retiree',creditMint,'pilot',String(bbMint),String(sponsor));
  sport.prepare('INSERT INTO career_year_ends VALUES(?,5,40,100,1,?)').run(creditMint,JSON.stringify({club:'northbank',qualifies:true}));
  const config={genesis:'pilot',treasury,controlGroups:new Map([[String(seller),'treasury'],[String(buyer),'north'],[String(other),'east']]),
    youthIntake:{sporting,treasuryWallet:String(seller),managers:{northbank:String(buyer)}}};
  const ledger=openGrantLedger(file,config),peer=openGrantLedger(file,config);
  t.after(()=>{peer.close();ledger.close();sport.close();store.close();rmSync(dir,{recursive:true,force:true});});
  const intake={club:'northbank',fee:250000,wages:30000,opensAt:now-100000,closesAt:now+300000};
  async function place(window=intake) {
    const terms={seller,sponsor,bbMint,playerMint:Keypair.generate().publicKey,creditMint,price:1,wages:1};
    await ledger.register({...terms,intake:window},0);
    return terms;
  }
  sport.prepare('INSERT INTO intake_supply_market VALUES(1,?,?,?)').run(file,'pilot',String(other));
  await assert.rejects(place(),/published supply market/);
  sport.exec('DELETE FROM intake_supply_market');
  const early=await place({...intake,opensAt:now-5*GAME_YEAR_MS});
  assert.throws(()=>ledger.quote(early,buyer),/eligible regular/);
  const first=await place(), second=await place();
  // Moving to a different sale journal cannot create a second spending book.
  const replacement=openGrantLedger(join(dir,'another.db'),config);
  try {await assert.rejects(replacement.register({...first,intake},0),/journal changed/);}
  finally {replacement.close();}
  assert.throws(()=>ledger.quote(first,other),/allocated/);
  assert.throws(()=>ledger.quote({...first,creditMint:key()},buyer),/eligible/);
  const full=ledger.quote({...first,creditMint:undefined},buyer);
  assert.deepEqual([full.price,full.wages,full.youthCredit],[250000,30000,undefined]);
  function packet(terms) {
    const q=ledger.quote(terms,buyer);
    assert.deepEqual([q.price,q.wages,q.total,q.youthCredit.discountBB],[187500,30000,217500,62500]);
    return {listing:{...terms,price:q.price,wages:q.wages,disclosures:q.disclosures,grant:q.grant},
      youthCredit:q.youthCredit,buyer,payrollApproval:true};
  }
  const a=packet(first),b=packet(second);
  const history=new DatabaseSync(file);
  try {
    history.prepare('INSERT INTO grant_sales(signature,mint,revision,journal,receipt) VALUES(?,?,0,?,?)')
      .run('older-sale',key(),JSON.stringify({youthCredit:a.youthCredit}),'{}');
  } finally {history.close();}
  assert.equal(ledger.youthCredits('northbank')[0].status,'available');
  config.youthIntake.managers.northbank=String(other);
  assert.throws(()=>ledger.checkBuyer(a.listing,buyer),/allocated/);
  assert.deepEqual(ledger.quote(first,other).youthCredit,a.youthCredit);
  config.youthIntake.managers.northbank=String(buyer);
  config.youthIntake.treasuryWallet=String(other);
  assert.throws(()=>ledger.checkBuyer(a.listing,buyer),/treasury wallet changed/);
  config.youthIntake.treasuryWallet=String(seller);
  config.youthIntake.sporting=file;
  assert.throws(()=>ledger.checkBuyer(a.listing,buyer),/register or treasury wallet changed/);
  config.youthIntake.sporting=sporting;
  ledger.checkBuyer(a.listing,buyer);
  config.controlGroups.set(String(buyer),'treasury');
  assert.throws(()=>ledger.checkBuyer(a.listing,buyer),/Independent/);
  config.controlGroups.set(String(buyer),'north');
  sport.exec("CREATE TABLE wage_closings(club TEXT, year INTEGER, arrears INTEGER); INSERT INTO wage_closings VALUES('northbank',1,1)");
  assert.throws(()=>ledger.checkBuyer(a.listing,buyer),/overdue wages/);
  sport.exec('DROP TABLE wage_closings');
  assert.throws(()=>ledger.reserve({...a,listing:{...a.listing,wages:1}},'altered',()=>{}),/terms changed/);
  assert.throws(()=>ledger.reserve(a,'rollback',()=>{throw Error('sponsor unavailable');}),/sponsor/);
  ledger.reserve(a,'failed',()=>{});
  assert.equal(peer.youthCredits('northbank')[0].status,'reserved');
  assert.throws(()=>peer.reserve(b,'racing',()=>{}),/already reserved/);
  ledger.release('failed');
  peer.reserve(b,'closed',()=>{});
  const receipt=peer.finalize({signature:'closed',grant:{carried:0}},buyer);
  assert.equal(receipt.youthCredit.discountBB,62500);
  assert.deepEqual(ledger.youthCredits('northbank'),[{mint:creditMint,earnedYear:5,status:'redeemed',discountBB:62500,reference:'closed'}]);
  assert.deepEqual(ledger.finalize({signature:'closed'},buyer),receipt);
  ledger.release('closed');
  assert.throws(()=>ledger.quote(first,buyer),/already reserved/);
  const resale={...second,seller:buyer,price:220000,wages:30000};
  assert.throws(()=>ledger.quote(resale,other),/allocated treasury/);
  const q=ledger.quote({...resale,creditMint:undefined},other);
  assert.deepEqual([q.sellerProceeds,q.grant.claim,q.youthCredit],[220000,0,undefined]);
});
