import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { Keypair, Transaction, SystemProgram, sendAndConfirmTransaction } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { fixedMint,signTrial,settleTrial } from '../scripts/transfer-trial.mjs';
import { openGrantLedger } from '../src/grant-ledger.js';
import { reviewGrantPurchase } from '../src/purchase-sponsorship.js';
import { indexTransfers } from '../src/registration-index.js';
import { openStore } from '../src/local-store.js';
import { clubLoanWages } from '../src/club-loan-wages.js';
import { loanAgreements } from '../src/loan-agreements.js';
import { GAME_YEAR_MS } from '../src/world-clock.js';
import { ed25519 } from '@noble/curves/ed25519';
import { wageStatementMessage } from '../public/wage-statement-message.js';
import { recallSettlement } from './recall-settlement.mjs';

export async function wagePayrollJourney(rpc,payer,world) {
  const source = Keypair.generate(), treasury = Keypair.generate().publicKey;
  const manager=Keypair.generate(),seller=Keypair.generate(),alias=Keypair.generate();
  const wallet=String(manager.publicKey);
  const mint = await fixedMint(rpc,payer,'wage-settlement-bb',[[source.publicKey,105n],[treasury,0n],[manager.publicKey,2n]]);
  const title=await fixedMint(rpc,payer,'wage-ban-test-title',[[seller.publicKey,1n]]);
  await sendAndConfirmTransaction(rpc,new Transaction().add(SystemProgram.transfer({
    fromPubkey:payer.publicKey,toPubkey:source.publicKey,lamports:2000000})),[payer],{commitment:'finalized'});
  const file = join(world,'year-end-wages.sqlite');
  const store = openStore(file);
  const epoch = Math.min(Date.now(),(await rpc.getBlockTime(await rpc.getSlot('finalized')))*1000)-GAME_YEAR_MS-10000;
  const saleLedger=join(world,'wage-ban-grants.sqlite');
  const config = {genesis:await rpc.getGenesisHash(),sponsor:String(payer.publicKey),bbMint:String(mint),
    saleLedger,wallets:{[wallet]:'eastport',[alias.publicKey]:'eastport',[seller.publicKey]:'northbank'},loanManagers:{eastport:wallet},
    players:{winger:'northbank-7',[title]:'northbank-5'},wageSettlement:{treasury:String(treasury),
      payroll:{eastport:String(source.publicKey),northbank:String(Keypair.generate().publicKey)}}};
  let db = new DatabaseSync(file);
  const grants=openGrantLedger(saleLedger,{genesis:config.genesis,treasury:Keypair.generate().publicKey,
    controlGroups:new Map([[wallet,'A'],[String(alias.publicKey),'A'],[String(seller.publicKey),'B']])});
  const listing={bbMint:mint,playerMint:title,sponsor:payer.publicKey,seller:seller.publicKey,price:1,wages:0};
  const quote=(buyer=manager)=>grants.quote(listing,buyer.publicKey);
  const buy=reviewedTerms=>signTrial(rpc,payer,seller,manager,{bbMint:mint,playerMint:title},{ledger:grants,reviewedTerms});
  let recalls;
  try {
    store.worldStart(epoch);
    store.registration.observe({mint:'winger',player:'northbank-7',genesis:config.genesis,bb:String(mint),
      sponsor:config.sponsor,reference:'original',seller:'northbank',buyer:'eastport',terms:{}});
    store.registration.finalize('original',{slot:1,position:0,effectiveAt:epoch-1},()=>epoch);
    loanAgreements(db,rpc,()=>config);
    db.prepare('INSERT INTO player_wage_rates VALUES(?,?,?,?)').run('winger',1,epoch,100); // legacy payroll fixture
    const open = () => clubLoanWages(db,()=>config,Date.now,rpc).settlement;
    const statement = () => {
      const statements=clubLoanWages(db,()=>config,Date.now,rpc), origin='http://localhost:4173';
      const proof=statements.challenge(wallet,origin,1);
      const signature=Buffer.from(ed25519.sign(Buffer.from(wageStatementMessage(origin,wallet,proof)),
        manager.secretKey.slice(0,32))).toString('base64');
      return statements.read({wallet,year:1,nonce:proof.nonce,signature},origin);
    };
    let payroll = open();
    await grants.register(listing,0);
    assert.throws(()=>quote(),/completed wage years/);
    await payroll.reconcile('eastport');
    const reviewed=await reviewGrantPurchase(rpc,grants,listing,manager.publicKey);
    const approved=await buy(reviewed);
    assert.equal(Transaction.from(Buffer.from(approved.purchase,'base64')).signature,null);
    const privateReference=grants.pending(title).signature;
    const privateRpc=new Proxy(rpc,{get(target,key) {
      const method=target[key];
      if (typeof method!=='function') return method;
      return (...args)=>{
        assert.ok(!JSON.stringify(args).includes(privateReference),'Unsubmitted purchase signature left the operator');
        return method.apply(target,args);
      };
    }});
    await indexTransfers(privateRpc,store.registration,config,[approved]);
    assert.ok(store.registration.status().every(row=>row.player!=='northbank-5'));
    const terms = {mint:'winger',player:'northbank-7',ownershipReference:'original',parent:'eastport',borrower:'northbank',
      borrowerWageBps:0,parentWageBps:10000,startAt:epoch,endAt:epoch+GAME_YEAR_MS};
    db.prepare(`INSERT INTO loan_agreements(id,mint,startAt,endAt,terms,checkedSlot,parentSignature,borrowerSignature,confirmedAt,ownershipSlot)
      VALUES('example','winger',?,?,?,1,'p','b',?,1)`).run(epoch,terms.endAt,JSON.stringify(terms),epoch-1);
    const pay = async amount => {
      const prepared = await payroll.prepare('eastport',String(amount));
      const tx = Transaction.from(Buffer.from(prepared.unsignedTransaction,'base64'));
      return sendAndConfirmTransaction(rpc,tx,[source],{commitment:'finalized'});
    };
    assert.equal((await payroll.reconcile('eastport')).years[0].arrears,'100');
    assert.throws(()=>quote(),/overdue wages/);
    assert.throws(()=>quote(alias),/overdue wages/);
    await payroll.reconcile('northbank');
    grants.checkBuyer(listing,seller.publicKey);
    assert.throws(()=>quote(Keypair.generate()),/Bind the buyer wallet/);
    await assert.rejects(settleTrial(privateRpc,approved,grants),/overdue wages/);
    recalls=await recallSettlement(rpc,world,config,epoch,title,seller,manager);
    const first = await pay(40);
    await recalls.partialCutoff();
    await assert.rejects(payroll.reconcile('northbank',first),/authority/);
    assert.equal((await payroll.reconcile('eastport',first)).years[0].arrears,'60');
    assert.deepEqual(statement().incomingTransfers,{status:'banned',overdueBB:'60'});
    await assert.rejects(buy(reviewed),/overdue wages/);
    await assert.rejects(settleTrial(rpc,approved,grants),/overdue wages/);
    assert.equal((await rpc.getTokenAccountBalance(getAssociatedTokenAddressSync(title,seller.publicKey),'finalized')).value.amount,'1');
    db.close(); db = new DatabaseSync(file); payroll = open();
    assert.equal((await payroll.reconcile('eastport',first)).years[0].paid,'40');
    const second = await pay(65);
    await recalls.settle(second);
    const results = await Promise.all([payroll.reconcile('eastport',second),payroll.reconcile('eastport',second)]);
    for (const row of results) {
      assert.deepEqual(row.years,[{year:1,due:'100',paid:'100',arrears:'0'}]);
      assert.equal(row.unappliedBB,'5');
    }
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wage_receipts').get().n,2);
    assert.equal((await rpc.getTokenAccountBalance(getAssociatedTokenAddressSync(mint,treasury),'finalized')).value.amount,'105');
    const {settlement,incomingTransfers}=statement();
    assert.equal(incomingTransfers.status,'eligible');
    assert.equal(settlement.paid,'100');
    assert.equal(settlement.arrears,'0');
    assert.equal(settlement.slot,Math.max(...results.map(row=>row.slot)));
    // Refresh only after normal recovery proves that an old offer expired.
    let receipt,completed=approved;
    try {receipt=await settleTrial(rpc,approved,grants);}
    catch(error) {
      if (!/expired/i.test(error.message) || grants.pending(title)) throw error;
      completed=await buy(await reviewGrantPurchase(rpc,grants,listing,manager.publicKey));
      receipt=await settleTrial(rpc,completed,grants);
    }
    assert.equal(receipt.buyerTitle.after,'1');
    assert.equal(receipt.buyerBB.after,'1');
    await indexTransfers(rpc,store.registration,config,[completed]);
    assert.equal(store.registration.status().find(row=>row.reference===receipt.signature)?.buyer,'eastport');
  } finally {recalls?.close();grants.close();db.close();store.close();}
}
