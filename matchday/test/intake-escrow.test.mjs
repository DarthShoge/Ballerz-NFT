import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair,PublicKey} from '@solana/web3.js';
import {MintLayout,MultisigLayout,AccountLayout,TOKEN_PROGRAM_ID} from '@solana/spl-token';
import {escrowKeys,verifiedHold} from '../src/intake-escrow.js';
import {rankingFixture} from '../integration/ranking-fixture.mjs';
import {openGrantLedger} from '../src/grant-ledger.js';

const key=()=>Keypair.generate().publicKey;
function fixture(t){
  const bbMint=key(),sponsor=key(),seller=key();
  const f=rankingFixture(t,Date.now()-120000,'validator',{seller,bb:String(bbMint),sponsor:String(sponsor)});
  f.config.rehearsal=false;
  const pool=f.publish();
  const [claim,miss]=f.claims;
  const club='northbank',wallet=f.config.managers[club],buyer=new PublicKey(wallet);
  const p=pool.prospects.find(p=>p.mint===pool.reserved[0]);
  const account={genesis:pool.genesis,treasury:pool.treasury,seed:pool.seed,opensAt:f.opensAt,
    claim,club,wallet,bbMint:String(bbMint),sponsor:String(sponsor),bb:p.afterCredit};
  f.time(f.opensAt);
  const signed=f.signed(claim,[p.mint]);
  const options={genesis:pool.genesis,treasury:f.treasury,controlGroups:new Map(Object.entries(f.config.controlGroups)),
    youthIntake:{...f.config,sporting:f.file,players:{[p.mint]:'eastport-10'}}};
  const terms={bbMint,sponsor,seller,playerMint:new PublicKey(p.mint)};
  const intake={club,fee:p.fee,wages:p.wages,opensAt:f.closesAt,closesAt:Date.now()+600000};
  return {...f,sign:f.signed,pool,claim,miss,wallet,buyer,p,account,signed,options,terms,intake};
}

async function custody(account){
  const {mint,authority,vault,buyer,operator}=await escrowKeys(account);
  const records=new Map();
  function set(address,layout,value){
    const data=Buffer.alloc(layout.span);layout.encode(value,data);
    records.set(String(address),{data,owner:TOKEN_PROGRAM_ID});
  }
  set(mint,MintLayout,{decimals:0,isInitialized:true,freezeAuthorityOption:0});
  set(authority,MultisigLayout,{m:2,n:2,isInitialized:true,signer1:buyer,signer2:operator});
  set(vault,AccountLayout,{mint,owner:authority,amount:BigInt(account.bb),state:1});
  const rpc={getLatestBlockhash:async()=>({blockhash:String(key()),lastValidBlockHeight:1000}),
    getGenesisHash:async()=>account.genesis,getAccountInfo:async(address,commitment)=>{
    assert.equal(commitment,'finalized');
    return records.get(String(address));
  }};
  return {rpc,records,mint,authority,vault};
}

test('funded rankings require the exact finalized joint account, manager, claim and whole currency',async t=>{
  const f=fixture(t),{account,desk,signed,config}=f;
  const {rpc,records,mint,authority,vault}=await custody(account);
  assert.throws(()=>desk.submit(signed,config),/verified joint/);
  assert.throws(()=>desk.publish(f.manifest,f.catalogue,{...config,rehearsal:true}),/immutable/);
  await assert.rejects(desk.submitFunded({...signed,revision:2},config,rpc),/revision/);
  await assert.rejects(verifiedHold({...rpc,getGenesisHash:async()=>'wrong'},account),/network/);
  for(const [address,layout,bad] of [
    [mint,MintLayout,{decimals:1}],[mint,MintLayout,{freezeAuthorityOption:1}],
    [authority,MultisigLayout,{m:1}],[authority,MultisigLayout,{n:3}],[authority,MultisigLayout,{signer2:key()}],
    [vault,AccountLayout,{owner:key()}],[vault,AccountLayout,{mint:key()}],
    [vault,AccountLayout,{amount:BigInt(account.bb-1)}],[vault,AccountLayout,{state:2}],
    [vault,AccountLayout,{delegateOption:1}],[vault,AccountLayout,{closeAuthorityOption:1}]
  ]){
    const row=records.get(String(address)),original=Buffer.from(row.data);
    layout.encode({...layout.decode(row.data),...bad},row.data);
    await assert.rejects(desk.submitFunded(signed,config,rpc));
    row.data=original;
  }
  await assert.rejects(desk.submitFunded(f.sign(f.miss,signed.choices),config,rpc));
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM intake_rankings').get().n,0);
  await Promise.all([desk.submitFunded(signed,config,rpc),desk.submitFunded(signed,config,rpc)]);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM intake_rankings').get().n,1);
  assert.equal(desk.publicView(f.opensAt,f.wallet).mine[0].status,'ranked');
  assert.equal(desk.publicView(f.opensAt,config.managers.eastport).mine,undefined);
  f.time(f.closesAt);
  const result=desk.allocate(f.opensAt,config);
  assert.equal(result.picks[0].earnedIntake,f.previous);
  assert.equal(desk.publicView(f.opensAt,f.wallet).mine[0].status,'awarded');
  assert.doesNotMatch(JSON.stringify(desk.publicView(f.opensAt,f.wallet)),new RegExp([account.claim,f.wallet,String(authority),'signature'].join('|')));
});

test('narrowing a ranking retains the original deposit for settlement',async t=>{
  const f=fixture(t);
  const reserved=f.pool.prospects.filter(p=>f.pool.reserved.includes(p.mint)).sort((a,b)=>a.fee-b.fee);
  const low=reserved[0],high=reserved.at(-1);
  const {rpc}=await custody({...f.account,bb:high.afterCredit});
  await f.desk.submitFunded(f.sign(f.claim,[high.mint,low.mint]),f.config,rpc);
  await f.desk.submitFunded(f.sign(f.claim,[low.mint],2),f.config,rpc);
  assert.equal(f.desk.publicView(f.opensAt,f.wallet).mine[0].bb,high.afterCredit);
  f.time(f.closesAt);
  assert.equal(f.desk.allocate(f.opensAt,f.config).picks[0].mint,low.mint);
});

test('an award cannot be sold outside its draw, stripped of credit or redirected to another fee or manager',async t=>{
  const f=fixture(t),{account,desk,signed,config,options,terms,intake,buyer}=f;
  const {rpc,authority}=await custody(account);
  const ledger=openGrantLedger(f.ledger,options);
  try {
    await assert.rejects(ledger.register({...terms,intake},0),/allocation/);
    await desk.submitFunded(signed,config,rpc);
    const other={...terms,playerMint:key()};
    await ledger.register({...other,intake},0);
    assert.throws(()=>ledger.quote({...other,creditMint:f.claim},buyer),/ranked/);
    f.time(f.closesAt);desk.allocate(f.opensAt,config);
    await assert.rejects(ledger.register(terms,0),/allocation/);
    for(const wrong of [{fee:intake.fee+1},{wages:0},{opensAt:f.closesAt-1},{club:'eastport'}])
      await assert.rejects(ledger.register({...terms,intake:{...intake,...wrong}},0));
    await assert.rejects(ledger.register({...terms,intake:{...intake,closesAt:Date.now()-1}},0),/deadline/);
    await assert.rejects(ledger.register({...terms,intake},1),/starter grant/);
    options.youthIntake.players[f.p.mint]='eastport-9';
    await assert.rejects(ledger.register({...terms,intake},0),/sporting player/);
    options.youthIntake.players[f.p.mint]='eastport-10';
    await ledger.register({...terms,intake},0);
    assert.throws(()=>ledger.quote(terms,buyer),/winning/);
    assert.throws(()=>ledger.quote({...terms,creditMint:f.miss},buyer),/winning/);
    assert.throws(()=>ledger.quote({...other,creditMint:f.claim},buyer),/ranked/);
    const sale={...terms,creditMint:f.claim};
    const quote=ledger.quote(sale,buyer);
    assert.equal(quote.price,f.p.afterCredit);
    assert.equal(quote.grant.intakeHold.reference,String(authority));
    ledger.checkBuyer({...sale,grant:quote.grant},buyer);
    assert.throws(()=>ledger.checkBuyer({...sale,grant:{...quote.grant,intakeHold:null}},buyer),/proof/);
    options.youthIntake.managers.northbank=String(key());
    assert.throws(()=>ledger.checkBuyer({...sale,grant:quote.grant},buyer),/manager/);
  } finally {ledger.close();}
});

test('refund is blocked until the signing deadline and while a purchase may still land',async t=>{
  const f=fixture(t),{rpc}=await custody(f.account);
  await f.desk.submitFunded(f.signed,f.config,rpc);
  f.time(f.closesAt);f.desk.allocate(f.opensAt,f.config);
  const ledger=openGrantLedger(f.ledger,f.options);
  try{await ledger.register({...f.terms,intake:f.intake},0);}finally{ledger.close();}
  const release=()=>f.desk.refund({...f.signed,wallet:f.wallet},f.config,rpc);
  await assert.rejects(release(),/winning/);
  f.time(f.intake.closesAt);
  f.db.prepare("INSERT INTO sales.grant_sales VALUES('pending',?,0,'{}',NULL)").run(f.p.mint);
  await assert.rejects(release(),/winning/);
  f.db.exec("DELETE FROM sales.grant_sales WHERE signature='pending'");
  const refund=await release();
  assert.equal(String(refund.feePayer),f.wallet);
  assert.equal(refund.compileMessage().header.numRequiredSignatures,2);
});

test('authority loss before the deadline preserves a funded claim and cannot redirect the fee',async t=>{
  const f=fixture(t),{rpc}=await custody(f.account);
  await f.desk.submitFunded(f.signed,f.config,rpc);
  const replacement=String(key());
  f.config.managers.northbank=replacement;f.config.controlGroups[replacement]='new';
  assert.throws(()=>f.sign(f.claim,[],2),/withdraw/);
  f.time(f.closesAt);
  const result=f.desk.allocate(f.opensAt,f.config);
  assert.deepEqual(result.picks,[]);
  assert.equal(result.regular.length,10);
  assert.equal(f.desk.entitlements(f.opensAt,f.config).find(o=>o.claim===f.claim).skipsThroughDraw,0);
  assert.equal(f.desk.publicView(f.opensAt,replacement).mine,undefined);
  await assert.rejects(f.desk.refund({...f.signed,wallet:replacement},f.config,rpc));
});
