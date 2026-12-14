import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {Keypair,PublicKey,SystemProgram,Transaction} from '@solana/web3.js';
import {LiteSVM,FailedTransactionMetadata} from 'litesvm';
import {ASSOCIATED_TOKEN_PROGRAM_ID,TOKEN_PROGRAM_ID,MINT_SIZE,AccountLayout,MintLayout,
  MULTISIG_SIZE,createInitializeMint2Instruction,createMintToInstruction,
  createAssociatedTokenAccountIdempotentInstruction,getAssociatedTokenAddressSync as ata} from '@solana/spl-token';
import {issueTitle,checkpoint} from '../src/prospect-chain.js';
import {createProspect,replay,rules} from '../src/prospect.js';
import {sample,key} from './scout-fixtures.mjs';
import {publishListing,purchaseListing} from '../src/player-transfer.js';

test('signed issuance, transfer of one title and checkpoint preserve the original proof',()=>{
  const svm=new LiteSVM().withSigverify(true).withBlockhashCheck(true);
  for(const [id,name] of [[TOKEN_PROGRAM_ID,'spl_token'],[ASSOCIATED_TOKEN_PROGRAM_ID,'spl_associated_token_account'],
    [new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'),'spl_memo']])
    svm.addProgramFromFile(id,join(process.env.SOLANA_TEST_PROGRAM_DIR,name+'.so'));
  const [issuer,a,b,buyer,version,fee]=Array.from({length:6},()=>Keypair.generate());
  const owner=issuer.publicKey;
  for(const signer of [owner,fee.publicKey])svm.airdrop(signer,2_000_000_000n);
  function signed(tx,...keys){
    tx.feePayer=keys[0].publicKey;tx.recentBlockhash=svm.latestBlockhash();tx.sign(...keys);return tx;
  }
  const run=tx=>{
    const result=svm.sendTransaction(tx);
    assert.ok(!(result instanceof FailedTransactionMetadata),result.toString());
  };
  const balance=(title,wallet)=>AccountLayout.decode(svm.getAccount(ata(title,wallet)).data).amount;
  const genesis=key();
  for(const title of [a,b]){
    const data=createProspect(sample(100),title.publicKey,owner,genesis,1,720);
    const tx=signed(issueTitle(data,Number(svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE)))),issuer,title);
    run(tx);
    assert.ok(svm.sendTransaction(tx) instanceof FailedTransactionMetadata);
    const mint=MintLayout.decode(svm.getAccount(title.publicKey).data);
    assert.equal(mint.mintAuthorityOption,0);assert.equal(mint.freezeAuthorityOption,0);
    assert.equal(mint.supply,1n);assert.equal(balance(title.publicKey,owner),1n);
    const event={version:rules,type:'reading',at:123,source:'test',before:180,after:200};
    const {hash}=replay(data.profile,data.commitment,[event]);
    const point=signed(checkpoint(data.profile.id,1,hash),issuer);
    const altered=signed(checkpoint(data.profile.id,1,hash),issuer);
    altered.instructions[0].data[1]^=1;
    assert.throws(()=>svm.sendTransaction(altered),/Signature verification failed/);
    run(point);
  }
  const currency=Keypair.generate(),bbMint=currency.publicKey;
  const rent=size=>Number(svm.minimumBalanceForRentExemption(BigInt(size)));
  run(signed(new Transaction().add(SystemProgram.createAccount({fromPubkey:owner,newAccountPubkey:bbMint,
    space:MINT_SIZE,lamports:rent(MINT_SIZE),programId:TOKEN_PROGRAM_ID}),
    createInitializeMint2Instruction(bbMint,0,owner,null),
    createAssociatedTokenAccountIdempotentInstruction(owner,ata(bbMint,buyer.publicKey),buyer.publicKey,bbMint),
    createMintToInstruction(bbMint,ata(bbMint,buyer.publicKey),owner,130000n)),issuer,currency));
  const listing={playerMint:a.publicKey,seller:owner,sponsor:fee.publicKey,bbMint,version:version.publicKey,
    price:100000,wages:30000,blockhash:svm.latestBlockhash(),lastValidBlockHeight:150};
  run(signed(publishListing(listing,rent(MULTISIG_SIZE)),fee,issuer,version));
  run(signed(purchaseListing(listing,buyer.publicKey),fee,issuer,buyer));
  assert.equal(balance(a.publicKey,owner),0n);
  assert.equal(balance(a.publicKey,buyer.publicKey),1n);
  assert.equal(balance(b.publicKey,owner),1n);
});
