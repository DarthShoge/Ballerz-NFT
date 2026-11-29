import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Keypair,PublicKey,Transaction } from '@solana/web3.js';
import { MULTISIG_SIZE, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import bs58 from 'bs58';
import { openGrantLedger } from '../src/grant-ledger.js';
import { openListingDesk } from '../src/manager-listings.js';
import { reviewPurchaseCosts,reviewGrantPurchase,withPurchaseAllowance,recoverSponsoredPurchase } from '../src/purchase-sponsorship.js';
import { parseTrial,signTrial } from '../scripts/transfer-trial.mjs';

for (const shared of [true,false]) test('sponsor caps, cancellation funds and recovery with '+(shared?'one database':'separate ledgers'),async t=>{
  const dir=mkdtempSync(join(tmpdir(),'purchase-budget-'));
  const file=join(dir,'sponsor.sqlite');
  const oldBudget=process.env.BALLERZ_LISTING_DB,oldCap=process.env.BALLERZ_LISTING_BUDGET_LAMPORTS;
  process.env.BALLERZ_LISTING_DB=file;
  delete process.env.BALLERZ_LISTING_BUDGET_LAMPORTS;
  t.after(()=>{
    for (const [key,value] of [['BALLERZ_LISTING_DB',oldBudget],['BALLERZ_LISTING_BUDGET_LAMPORTS',oldCap]]) {
      if (value===undefined) delete process.env[key];else process.env[key]=value;
    }
  });
  const [sponsor,seller,buyer]=Array.from({length:3},()=>Keypair.generate());
  const key=()=>Keypair.generate().publicKey;
  const bbMint=key(),treasury=key(),playerMint=key(),otherMint=key(),genesis='validator';
  const bursary={playerMint:String(playerMint),buyer:String(buyer.publicKey),owner:String(key()),bb:4,revision:0};
  const rpc={getGenesisHash:async()=>genesis,getBalance:async()=>1000000,
    getLatestBlockhash:async()=>({blockhash:String(key()),lastValidBlockHeight:20}),
    getMinimumBalanceForRentExemption:async size=>size===MULTISIG_SIZE?3000:1000,
    getFeeForMessage:async msg=>({value:5000*msg.header.numRequiredSignatures})};
  const spend=3000+15000+7000+15000; // multisig, publication fee, seven ATAs, purchase fee
  const cancel=11000;
  const desk=await openListingDesk(rpc,sponsor,file,genesis,12,spend+cancel-1);
  const db=new DatabaseSync(file);
  const config={genesis,treasury,controlGroups:new Map([[String(seller.publicKey),'A'],[String(buyer.publicKey),'B']]),wageBursaries:[bursary]};
  const ledger=openGrantLedger(shared?file:join(dir,'grants.sqlite'),config);
  t.after(()=>{ledger.close();db.close();desk.close();rmSync(dir,{recursive:true,force:true});});
  const market={sponsor:sponsor.publicKey,seller:seller.publicKey,bbMint,price:200,wages:10};
  for (const mint of [playerMint,otherMint]) await ledger.register({...market,playerMint:mint},50);
  const sign=async(mint,operator=ledger)=>signTrial(rpc,sponsor,seller,buyer,{bbMint,playerMint:mint},{ledger:operator,
    reviewedTerms:await reviewGrantPurchase(rpc,ledger,{...market,playerMint:mint},buyer.publicKey)});
  const winger=await PublicKey.createWithSeed(sponsor.publicKey,'ballerz-transfer-winger-v1',TOKEN_PROGRAM_ID);
  db.prepare("INSERT INTO manager_listings VALUES(1,?,0,?,?,'list',1,20,'earlier','wire','finalized')").run(String(winger),String(seller.publicKey),String(key()));
  const charges=()=>db.prepare('SELECT sig,lamports FROM listing_sponsor_charges ORDER BY sig').all();
  const approved=ledger.quote({...market,playerMint},buyer.publicKey);
  await assert.rejects(signTrial(rpc,sponsor,seller,buyer,{bbMint,playerMint},{ledger,reviewedTerms:approved}),/Review the purchase sponsorship/);
  const sponsorship=await reviewPurchaseCosts(rpc,{...market,playerMint,grant:approved.grant},buyer.publicKey);
  assert.deepEqual(sponsorship,{feePayer:String(sponsor.publicKey),commissionBB:0,publicationFeeLamports:15000,
    listingRentLamports:3000,purchaseFeeLamports:15000,tokenAccounts:7,tokenAccountRentLamports:7000,maximumLamports:spend});
  await assert.rejects(signTrial(rpc,sponsor,seller,buyer,{bbMint,playerMint},{ledger,
    reviewedTerms:{...approved,sponsorship:{...sponsorship,tokenAccountRentLamports:0}}}),/costs changed/);
  await assert.rejects(sign(playerMint),/budget is exhausted/);
  assert.equal(ledger.pending(playerMint),undefined);
  assert.deepEqual(charges(),[]);
  db.prepare('UPDATE listing_budgets SET cap=?').run(spend+cancel);
  const interrupted={...ledger,reserve:(trial,signature,authorize)=>ledger.reserve(trial,signature,()=>{
    authorize();throw Error('lost grant commit');
  })};
  await assert.rejects(sign(playerMint,interrupted),/lost grant commit/);
  assert.equal(ledger.pending(playerMint),undefined);
  let sale;
  if (shared) {
    assert.deepEqual(charges(),[]);
    const attempts=await Promise.allSettled([sign(playerMint),sign(playerMint)]);
    const successes=attempts.filter(result=>result.status==='fulfilled');
    assert.equal(successes.length,1);
    sale=successes[0].value;
  } else {
    sale=parseTrial(recoverSponsoredPurchase(playerMint,'grant'));
    const signature=bs58.encode(Transaction.from(Buffer.from(sale.purchase,'base64')).signature);
    await withPurchaseAllowance(rpc,sale,'grant',authorize=>ledger.reserve(sale,signature,authorize),ledger);
    assert.equal(ledger.pending(playerMint).signature,signature);
  }
  assert.deepEqual(charges().map(row=>row.lamports).sort((a,b)=>a-b),[18000,22000]);
  assert.deepEqual(JSON.parse(recoverSponsoredPurchase(playerMint,'grant')),JSON.parse(JSON.stringify(sale)));
  await assert.rejects(sign(otherMint),/budget is exhausted/);
  assert.equal(ledger.pending(otherMint),undefined);
  const before=charges();
  const signature=bs58.encode(Transaction.from(Buffer.from(sale.purchase,'base64')).signature);
  process.env.BALLERZ_LISTING_BUDGET_LAMPORTS='0';
  rpc.getFeeForMessage=async()=>{throw Error('Old blockhash unavailable');};
  await withPurchaseAllowance(rpc,sale,'grant',authorize=>ledger.reserve(sale,signature,authorize),ledger);
  assert.deepEqual(charges(),before);
});
