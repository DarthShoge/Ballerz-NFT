import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { Keypair,Transaction } from '@solana/web3.js';
import { openGrantLedger } from '../src/grant-ledger.js';
import { openStore } from '../src/local-store.js';
import { indexTransfers } from '../src/registration-index.js';
import { GAME_YEAR_MS } from '../src/world-clock.js';
import { reviewGrantPurchase } from '../src/purchase-sponsorship.js';
import { fixedMint,signTrial,settleTrial } from '../scripts/transfer-trial.mjs';
import { intakePublication } from './intake-publication.mjs';

export async function youthSigningJourney(rpc,payer,world) {
  const seller=Keypair.generate(),buyer=Keypair.generate(),creditMint=String(Keypair.generate().publicKey);
  const sponsor=payer.publicKey;
  const [bbMint,playerMint]=await Promise.all([
    fixedMint(rpc,payer,'youth-signing-bb',[[buyer.publicKey,217500n]]),
    fixedMint(rpc,payer,'youth-signing-prospect',[[seller.publicKey,1n]])]);
  const assets={bbMint,playerMint},sporting=join(world,'youth-sporting.sqlite');
  const store=openStore(sporting), now=Date.now(), genesis=await rpc.getGenesisHash();
  store.worldStart(now-8*GAME_YEAR_MS);
  store.close();
  const sport=new DatabaseSync(sporting);
  sport.prepare('INSERT INTO sporting_players VALUES(?,?,?,?,?)').run('northbank-9',creditMint,genesis,String(bbMint),String(sponsor));
  sport.prepare('INSERT INTO career_year_ends VALUES(?,5,39,100,1,?)').run(creditMint,JSON.stringify({club:'northbank',qualifies:true}));
  sport.close();
  const config={genesis,treasury:Keypair.generate().publicKey,
    controlGroups:new Map([[String(seller.publicKey),'intake'],[String(buyer.publicKey),'north']]),
    youthIntake:{sporting,treasuryWallet:String(seller.publicKey),managers:{northbank:String(buyer.publicKey)}}};
  const file=process.env.BALLERZ_LISTING_DB;
  let ledger=openGrantLedger(file,config);
  try {
    const terms={...assets,sponsor,seller:seller.publicKey};
    await intakePublication(rpc,world,config,file,sporting,creditMint,playerMint);
    await ledger.register({...terms,intake:{club:'northbank',fee:250000,wages:30000,opensAt:now-1000,closesAt:now+600000}},0);
    const review=await reviewGrantPurchase(rpc,ledger,{...terms,creditMint},buyer.publicKey);
    assert.deepEqual([review.price,review.wages,review.youthCredit.discountBB],[187500,30000,62500]);
    const trial=await signTrial(rpc,payer,seller,buyer,assets,{ledger,reviewedTerms:review});
    assert.equal(Transaction.from(Buffer.from(trial.purchase,'base64')).signature,null);
    const interrupted={...ledger,finalize(){throw Error('lost receipt');}};
    await assert.rejects(settleTrial(rpc,trial,interrupted),/lost receipt/);
    ledger.close();
    ledger=openGrantLedger(file,config);
    const receipt=await settleTrial(rpc,trial,ledger);
    assert.deepEqual([receipt.buyerBB.after,receipt.sellerBB.after,receipt.wageReserve.after,receipt.buyerTitle.after],
      ['0','187500','30000','1']);
    assert.equal(receipt.youthCredit.discountBB,62500);
    assert.deepEqual(await settleTrial(rpc,trial,ledger),receipt);
    const matchday=openStore(sporting);
    try {
      const registration={genesis,sponsor:String(sponsor),bbMint:String(bbMint),players:{[playerMint]:'eastport-7'},
        wallets:{[buyer.publicKey]:'northbank'},youthTreasuryWallet:String(seller.publicKey),grantLedger:file};
      await indexTransfers(rpc,matchday.registration,registration,[trial,trial]);
      const [entry]=matchday.registration.status();
      assert.deepEqual([entry.seller,entry.buyer,entry.status,entry.reference],['treasury','northbank','finalized',receipt.signature]);
    } finally {matchday.close();}
    const audit=new DatabaseSync(file,{readOnly:true});
    try {
      const total=audit.prepare(`SELECT COUNT(*) AS uses,SUM(json_extract(receipt,'$.youthCredit.discountBB')) AS bb
        FROM grant_sales WHERE json_extract(receipt,'$.youthCredit.mint')=?`).get(creditMint);
      assert.deepEqual({...total},{uses:1,bb:62500});
    } finally {audit.close();}
  } finally {ledger.close();}
}
