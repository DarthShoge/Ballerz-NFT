import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { AccountLayout, AuthorityType, ASSOCIATED_TOKEN_PROGRAM_ID, MINT_SIZE, MULTISIG_SIZE,
  TOKEN_PROGRAM_ID, createApproveCheckedInstruction, createAssociatedTokenAccountIdempotentInstruction, createInitializeMint2Instruction,
  createMintToInstruction, createSetAuthorityInstruction, createTransferCheckedInstruction,
  getAssociatedTokenAddressSync as ata } from '@solana/spl-token';
import { FailedTransactionMetadata, LiteSVM } from 'litesvm';
import { cancelListingVersion, publishListing, purchaseListing } from '../src/player-transfer.js';
import { managerPurchase } from '../src/grant-ledger.js';
import {digest} from '../src/role-register.js';
import {fundingTransaction,escrowKeys} from '../src/intake-escrow.js';
import { youthDiscount,signingDisclosure } from '../src/youth-credits.js';

test('underfunded wages roll back the fee and title; an expired signed purchase cannot close', async () => {
  const svm = new LiteSVM().withSigverify(true).withBlockhashCheck(true);
  for (const [key,file] of [[TOKEN_PROGRAM_ID,'spl_token'],[ASSOCIATED_TOKEN_PROGRAM_ID,'spl_associated_token_account'],
    [new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'),'spl_memo']]) {
    svm.addProgramFromFile(key,join(process.env.SOLANA_TEST_PROGRAM_DIR,file+'.so'));
  }
  const [operator,home,away,version] = Array.from({length:4},() => Keypair.generate());
  const sponsor=operator.publicKey, seller=home.publicKey, buyer=away.publicKey;
  svm.airdrop(sponsor,2_000_000_000n);
  const rent = size => Number(svm.minimumBalanceForRentExemption(BigInt(size)));
  function send(tx,...signers) {
    tx.feePayer = sponsor;
    tx.recentBlockhash ??= svm.latestBlockhash();
    tx.sign(operator,...signers);
    const result = svm.sendTransaction(tx);
    assert.ok(!(result instanceof FailedTransactionMetadata),result.toString());
  }
  function mint(club,amount,spare) {
    const key = Keypair.generate();
    const mint = key.publicKey;
    const setup = new Transaction().add(SystemProgram.createAccount({fromPubkey:sponsor,newAccountPubkey:mint,
      space:MINT_SIZE,lamports:rent(MINT_SIZE),programId:TOKEN_PROGRAM_ID}),createInitializeMint2Instruction(mint,0,sponsor,null));
    for (const [owner,value] of [[club,amount],[sponsor,spare]]) {
      setup.add(createAssociatedTokenAccountIdempotentInstruction(sponsor,ata(mint,owner),owner,mint),
        createMintToInstruction(mint,ata(mint,owner),sponsor,value));
    }
    send(setup.add(createSetAuthorityInstruction(mint,sponsor,AuthorityType.MintTokens,null)),key);
    return mint;
  }
  const bbMint=mint(buyer,100000n,30000n), playerMint=mint(seller,1n,0n);
  const treasury=Keypair.generate().publicKey;
  const listing={sponsor,seller,playerMint,bbMint,version:version.publicKey,blockhash:svm.latestBlockhash(),
    lastValidBlockHeight:150,price:100000,wages:30000,disclosures:digest(['review','approved-role']),
    grant:{claim:70000,relationship:'independent',buyer:buyer.toBase58(),treasury:treasury.toBase58(),revision:0}};
  send(publishListing(listing,rent(MULTISIG_SIZE)),home,version);
  const replacement = Keypair.generate();
  const revised = {...listing,version:replacement.publicKey,price:100001};
  send(publishListing(revised,rent(MULTISIG_SIZE)),home,replacement);
  const staleCancel = cancelListingVersion(listing);
  staleCancel.sign(operator,home);
  assert.ok(svm.sendTransaction(staleCancel) instanceof FailedTransactionMetadata);
  assert.deepEqual(AccountLayout.decode(svm.getAccount(ata(playerMint,seller)).data).delegate,
    replacement.publicKey);
  send(cancelListingVersion(revised),home);
  assert.equal(AccountLayout.decode(svm.getAccount(ata(playerMint,seller)).data).delegateOption,0);
  const reopened = Keypair.generate();
  listing.version=reopened.publicKey;
  send(publishListing(listing,rent(MULTISIG_SIZE)),home,reopened);
  const signed = purchaseListing(listing,buyer);
  signed.sign(operator,home,away);
  function amount(mint,owner) {
    const account = svm.getAccount(ata(mint,owner));
    return account ? AccountLayout.decode(account.data).amount : 0n;
  }
  const failure = svm.sendTransaction(signed);
  assert.ok(failure instanceof FailedTransactionMetadata);
  assert.match(failure.meta().logs().join('\n'),/insufficient funds/i);
  assert.equal(amount(bbMint,buyer),100000n);
  assert.equal(amount(bbMint,seller),0n);
  assert.equal(amount(bbMint,treasury),0n);
  assert.equal(amount(playerMint,seller),1n);
  send(new Transaction().add(createTransferCheckedInstruction(ata(bbMint,sponsor),bbMint,ata(bbMint,buyer),sponsor,30000n,0)));
  svm.expireBlockhash();
  const expired = svm.sendTransaction(signed);
  assert.ok(expired instanceof FailedTransactionMetadata);
  assert.match(expired.toString(),/blockhash/i);
  assert.equal(amount(bbMint,buyer),130000n);
  assert.equal(amount(playerMint,buyer),0n);
  const next=Keypair.generate();
  listing.version=next.publicKey;
  listing.blockhash=svm.latestBlockhash();
  send(publishListing(listing,rent(MULTISIG_SIZE)),home,next);
  const sale=purchaseListing(listing,buyer);
  sale.sign(operator,home,away);
  const substituted=purchaseListing({...listing,disclosures:digest(['review','changed-role'])},buyer);
  substituted.partialSign(operator,home);
  substituted.addSignature(buyer,sale.signatures.find(s=>s.publicKey.equals(buyer)).signature);
  assert.equal(substituted.verifySignatures(),false);
  assert.throws(()=>svm.sendTransaction(substituted),/signature/i);
  assert.equal(amount(bbMint,buyer),130000n);
  assert.equal(amount(playerMint,seller),1n);
  const approval=Transaction.from(Buffer.from(managerPurchase(sale.serialize().toString('base64')),'base64'));
  assert.equal(approval.verifySignatures(false),true);
  assert.equal(approval.verifySignatures(),false);
  assert.throws(()=>svm.sendTransaction(approval),/signature/i);
  assert.equal(amount(playerMint,seller),1n);
  send(sale,home,away);
  assert.equal(amount(bbMint,treasury),70000n);
  assert.equal(amount(bbMint,seller),30000n);
  assert.equal(amount(bbMint,sponsor),30000n);
  assert.equal(amount(bbMint,buyer),0n);
  assert.equal(amount(playerMint,buyer),1n);
  assert.ok(svm.sendTransaction(sale) instanceof FailedTransactionMetadata);
  assert.equal(amount(bbMint,treasury),70000n);

  const bursary=Keypair.generate();
  const restricted=ata(bbMint,bursary.publicKey);
  const allowance=bb=>createApproveCheckedInstruction(restricted,bbMint,sponsor,bursary.publicKey,bb,0);
  send(new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(sponsor,restricted,bursary.publicKey,bbMint),
    createTransferCheckedInstruction(ata(bbMint,sponsor),bbMint,restricted,sponsor,10000n,0),allowance(9999n)),bursary);
  const mixed={...listing,seller:buyer,price:20000,wages:15000,grant:{...listing.grant,revision:1,buyer:String(seller),
    claim:0,wageBursary:{owner:String(bursary.publicKey),bb:10000}}};
  function prepareMixed() {
    svm.expireBlockhash();
    const v=Keypair.generate();
    mixed.version=v.publicKey;mixed.blockhash=svm.latestBlockhash();
    send(publishListing(mixed,rent(MULTISIG_SIZE)),away,v);
    const tx=purchaseListing(mixed,seller);
    tx.sign(operator,away,home);
    return tx;
  }
  const balances=()=>[amount(bbMint,seller),amount(bbMint,buyer),amount(bbMint,sponsor),
    amount(bbMint,bursary.publicKey),amount(playerMint,buyer),amount(playerMint,seller)];
  const before=balances();
  assert.ok(svm.sendTransaction(prepareMixed()) instanceof FailedTransactionMetadata);
  assert.deepEqual(balances(),before);
  send(new Transaction().add(allowance(10000n)),bursary);
  const settled=svm.sendTransaction(prepareMixed());
  assert.ok(!(settled instanceof FailedTransactionMetadata),settled.toString());
  assert.deepEqual(balances(),[5000n,20000n,35000n,0n,0n,1n]);
  const credit={mint:String(Keypair.generate().publicKey),club:'northbank',earnedYear:5,publishedFee:250000,discountBB:youthDiscount(250000)};
  const youthCurrency=mint(buyer,217500n,0n), prospect=mint(seller,1n,0n), youthVersion=Keypair.generate();
  const intake={...listing,bbMint:youthCurrency,playerMint:prospect,version:youthVersion.publicKey,
    blockhash:svm.latestBlockhash(),price:credit.publishedFee-credit.discountBB,wages:30000,
    disclosures:signingDisclosure(credit),grant:{...listing.grant,claim:0}};
  send(publishListing(intake,rent(MULTISIG_SIZE)),home,youthVersion);
  const signing=purchaseListing(intake,buyer);
  send(signing,home,away);
  assert.ok(svm.sendTransaction(signing) instanceof FailedTransactionMetadata);
  assert.deepEqual([amount(youthCurrency,seller),amount(youthCurrency,sponsor),amount(youthCurrency,buyer),amount(prospect,buyer)],
    [187500n,30000n,0n,1n]);

  // Lock 200k for a 187.5k award. Insufficient wages must also roll back
  // both the vault transfer and the return of its account authority.
  const currency=mint(buyer,200000n,17500n),title=mint(seller,1n,0n),v=Keypair.generate();
  svm.airdrop(buyer,100000000n);
  const funding={genesis:'local',treasury:String(seller),opensAt:1,seed:'joint',claim:credit.mint,
    club:'northbank',wallet:String(buyer),bbMint:String(currency),sponsor:String(sponsor),bb:200000};
  const rpc={getGenesisHash:async()=>'local',getAccountInfo:async id=>svm.getAccount(id),
    getMinimumBalanceForRentExemption:async size=>rent(size),
    getLatestBlockhash:async()=>({blockhash:svm.latestBlockhash(),lastValidBlockHeight:150})};
  const lock=await fundingTransaction(rpc,funding);
  lock.sign(away);
  const locked=svm.sendTransaction(lock);
  assert.ok(!(locked instanceof FailedTransactionMetadata),locked.toString());
  const {authority,vault}=await escrowKeys(funding);
  const escrow=()=>AccountLayout.decode(svm.getAccount(vault).data);
  const hold={reference:String(authority),bb:200000,opensAt:1,player:'eastport-10'};
  const ranked={...intake,bbMint:currency,playerMint:title,version:v.publicKey,
    disclosures:signingDisclosure({...credit,hold}),grant:{...intake.grant,revision:0,intakeHold:hold}};
  send(publishListing(ranked,rent(MULTISIG_SIZE)),home,v);
  const purchase=purchaseListing(ranked,buyer);
  purchase.sign(operator,home,away);
  assert.ok(svm.sendTransaction(purchase) instanceof FailedTransactionMetadata);
  assert.equal(escrow().amount,200000n);assert.ok(escrow().owner.equals(authority));
  assert.equal(amount(title,seller),1n);assert.equal(amount(currency,buyer),0n);
  send(new Transaction().add(createTransferCheckedInstruction(ata(currency,sponsor),currency,ata(currency,buyer),sponsor,17500n,0)));
  svm.expireBlockhash();
  ranked.blockhash=svm.latestBlockhash();
  send(purchaseListing(ranked,buyer),home,away);
  assert.equal(escrow().amount,0n);assert.ok(escrow().owner.equals(buyer));
  assert.equal(amount(currency,seller),187500n);assert.equal(amount(currency,sponsor),30000n);
  assert.equal(amount(title,buyer),1n);
});
