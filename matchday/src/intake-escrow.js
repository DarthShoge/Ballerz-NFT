import {createHash} from 'node:crypto';
import {PublicKey,SystemProgram,Transaction} from '@solana/web3.js';
import {MULTISIG_SIZE,TOKEN_PROGRAM_ID,AuthorityType,createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMultisigInstruction,createTransferCheckedInstruction,createSetAuthorityInstruction,
  getAssociatedTokenAddressSync as ata,getMultisig,getAccount,getMint} from '@solana/spl-token';

export const fundingRule='joint-fee-v1';
const key=s=>new PublicKey(s);

// Address identity is per draw, earned claim and funding wallet. A second
// deposit cannot re-create the same initialized multisig, even after refund.
export async function escrowKeys(terms){
  const {genesis,treasury,opensAt,seed,claim,club,wallet,bbMint,sponsor}=terms;
  const buyer=key(wallet),operator=key(sponsor),mint=key(bbMint);
  if(![wallet,sponsor,bbMint,treasury,claim].every(s=>typeof s==='string' && String(key(s))===s) ||
    ![buyer,operator].every(p=>PublicKey.isOnCurve(p)) ||
    new Set([wallet,sponsor,bbMint,treasury,claim]).size!==5)throw Error('Separate funding identities required.');
  const salt=createHash('sha256').update(JSON.stringify([fundingRule,genesis,treasury,opensAt,seed,
    claim,club,wallet,bbMint,sponsor])).digest('hex').slice(0,32);
  const authority=await PublicKey.createWithSeed(buyer,salt,TOKEN_PROGRAM_ID);
  return {buyer,operator,mint,authority,salt,vault:ata(mint,authority,true)};
}

async function checkNetwork(rpc,terms){
  if(await rpc.getGenesisHash()!==terms.genesis)throw Error('Unexpected intake network.');
  const currency=await getMint(rpc,key(terms.bbMint),'finalized');
  if(!currency.isInitialized || currency.decimals!==0 || currency.freezeAuthority || !Number.isSafeInteger(terms.bb) || terms.bb<=0)
    throw Error('Use whole BB with no freeze authority and a positive hold.');
}

// The local test buyer pays setup rent and transaction fees. These unsigned
// instructions never request a private key or an open-ended delegate.
export async function fundingTransaction(rpc,terms){
  await checkNetwork(rpc,terms);
  const {buyer,operator,mint,authority,salt,vault}=await escrowKeys(terms);
  const lamports=await rpc.getMinimumBalanceForRentExemption(MULTISIG_SIZE);
  const tx=new Transaction({feePayer:buyer,...await rpc.getLatestBlockhash('confirmed')});
  return tx.add(
    SystemProgram.createAccountWithSeed({fromPubkey:buyer,basePubkey:buyer,newAccountPubkey:authority,
      seed:salt,space:MULTISIG_SIZE,programId:TOKEN_PROGRAM_ID,lamports}),
    createInitializeMultisigInstruction(authority,[buyer,operator],2),
    createAssociatedTokenAccountIdempotentInstruction(buyer,vault,authority,mint),
    createTransferCheckedInstruction(ata(mint,buyer),mint,vault,buyer,BigInt(terms.bb),0));
}

export async function verifiedHold(rpc,terms){
  await checkNetwork(rpc,terms);
  const {buyer,operator,mint,authority,vault}=await escrowKeys(terms);
  const multi=await getMultisig(rpc,authority,'finalized');
  const account=await getAccount(rpc,vault,'finalized');
  if(!multi.isInitialized || multi.m!==2 || multi.n!==2 || !multi.signer1.equals(buyer) ||
      !multi.signer2.equals(operator) || !account.isInitialized || account.isFrozen ||
      account.closeAuthority || account.delegate || !account.owner.equals(authority) || !account.mint.equals(mint) ||
      account.amount<BigInt(terms.bb))throw Error('Invalid or underfunded joint fee account.');
  return {reference:String(authority),bb:terms.bb};
}

// Hand any dust and account rent back to the buyer as well. Removing the
// multisig authority makes a second checkout or refund fail atomically.
export function releaseInstructions(hold,mint,buyer,sponsor){
  const authority=key(hold.reference),vault=ata(mint,authority,true);
  const both=[buyer,sponsor];
  if(!Number.isSafeInteger(hold.bb) || hold.bb<=0 || buyer.equals(sponsor))throw Error('Invalid joint fee.');
  return [
    createTransferCheckedInstruction(vault,mint,ata(mint,buyer),authority,BigInt(hold.bb),0,both),
    createSetAuthorityInstruction(vault,authority,AuthorityType.AccountOwner,buyer,both)
  ];
}

export async function refundTransaction(rpc,terms){
  const {vault}=await escrowKeys(terms);
  const held=await getAccount(rpc,vault,'finalized');
  const hold=await verifiedHold(rpc,{...terms,bb:Number(held.amount)});
  const {buyer,operator,mint}=await escrowKeys(terms);
  const tx=new Transaction({feePayer:buyer,...await rpc.getLatestBlockhash('confirmed')});
  return tx.add(createAssociatedTokenAccountIdempotentInstruction(buyer,ata(mint,buyer),buyer,mint),
    ...releaseInstructions(hold,mint,buyer,operator));
}
