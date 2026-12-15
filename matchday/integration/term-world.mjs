import assert from 'node:assert/strict';
import {join} from 'node:path';
import {Keypair,Transaction,SystemProgram} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID,ASSOCIATED_TOKEN_PROGRAM_ID,AccountLayout,MINT_SIZE,AuthorityType,
 createInitializeMint2Instruction,createAssociatedTokenAccountIdempotentInstruction,createMintToInstruction,
 createSetAuthorityInstruction,getAssociatedTokenAddressSync as ata} from '@solana/spl-token';
import {LiteSVM,FailedTransactionMetadata} from 'litesvm';
import {paidTerm,decodeTerm,hash,identity,DAY,claimTerms} from '../src/paid-term.js';

export function termWorld(epoch=1700000000,initial=100000,teams={}){
 const svm=new LiteSVM().withSigverify(true).withBlockhashCheck(true);
 const [league,payroll,caller]=Array.from({length:3},()=>Keypair.generate());
 const {a=Keypair.generate(),b=Keypair.generate()}=teams;
 const program=Keypair.generate().publicKey,payer=league.publicKey;
 const assets=process.env.SOLANA_TEST_PROGRAM_DIR;
 const programs=[[program,process.env.PAID_PROGRAM],[TOKEN_PROGRAM_ID,join(assets,'spl_token.so')],
  [ASSOCIATED_TOKEN_PROGRAM_ID,join(assets,'spl_associated_token_account.so')]];
 for(const [id,path] of programs) svm.addProgramFromFile(id,path);
 const touched=new Map();
 function track(pk){touched.set(String(pk),pk);}
 function time(seconds){const clock=svm.getClock();clock.unixTimestamp=BigInt(seconds);svm.setClock(clock);}
 time(epoch);
 for(const k of [payer,caller.publicKey]) {svm.airdrop(k,10_000_000_000n);track(k);}
 function send(ix,extra=[],reject=false,fee=league){
  const tx=new Transaction().add(...[ix].flat());
  for(const item of tx.instructions) for (const m of item.keys) if(m.isWritable) track(m.pubkey);
  svm.expireBlockhash();tx.feePayer=fee.publicKey;tx.recentBlockhash=svm.latestBlockhash();
  tx.sign(fee,...extra);
  const result=svm.sendTransaction(tx);
  assert.equal(result instanceof FailedTransactionMetadata,reject,result.toString());
  return result;
 }
 function mint(holders){
  const kp=Keypair.generate(),m=kp.publicKey;
  const ops=[SystemProgram.createAccount({fromPubkey:payer,newAccountPubkey:m,space:MINT_SIZE,
   lamports:Number(svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE))),programId:TOKEN_PROGRAM_ID}),
   createInitializeMint2Instruction(m,0,payer,null)];
  for(const [k,n] of holders) ops.push(createAssociatedTokenAccountIdempotentInstruction(payer,ata(m,k.publicKey),k.publicKey,m),
    createMintToInstruction(m,ata(m,k.publicKey),payer,n));
  send([...ops,createSetAuthorityInstruction(m,payer,AuthorityType.MintTokens,null)],[kp]);
  return m;
 }
 const bb=mint([[a,initial],[b,100000]]);
 const amount=pk=>Number(AccountLayout.decode(svm.getAccount(pk).data).amount);
 const cash=k=>amount(ata(bb,k.publicKey));
 function club(k){const id=k===a?'eastport':'northbank';return {manager:k.publicKey,
  club:identity('club',id),group:identity('group',id),role:hash(id)};}
 function title(enrol=true){
  const nft=mint([[a,1]]);
  const market={mint:nft,program,league:payer,bb,payroll:payroll.publicKey,recovery:caller.publicKey};
  const api=paidTerm(market),seed=hash(String(nft)),commit=hash(seed);
  send(api.setup(payer));
  const end=epoch+5*DAY;
  if(enrol)send(api.instruction('enrol',{}, {...club(a),grant:5000,end}),[a]);
  const read=()=>decodeTerm(svm.getAccount(api.term).data);
  const ix=(action,p)=>api.instruction(action,read(),p);
  const quote=(price=5200)=>send(ix('quote',{price,proof:hash('eight weeks'),commit}));
  const claim=(k,opts={})=>ix('claim',{...club(k),amount:claimTerms(read().end,read().start,read().price).amount,...opts});
  return {api,seed,commit,read,ix,quote,claim,end,market};
 }
 return {svm,programs,program,league,payroll,caller,a,b,bb,send,time,touched,amount,cash,club,title,mintToken:mint};
}
