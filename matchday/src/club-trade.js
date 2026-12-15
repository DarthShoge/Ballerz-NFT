import {PublicKey,Transaction} from '@solana/web3.js';
import {getAssociatedTokenAddressSync as ata,createAssociatedTokenAccountIdempotentInstruction as setup,TOKEN_PROGRAM_ID} from '@solana/spl-token';
import {clubVault,decodeStarterMarker} from './club-vault.js';
import {reserveQuote,money,wageReceipt} from './club-payroll.js';

function check(ok){if(!ok)throw Error('Pause transfer settlement and reconcile the signed trade.');}
function amount(n){check(money(n));return n;}
function accounts(plan){
  const book=new PublicKey(plan.book),bb=new PublicKey(plan.bb);
  return {book,bb,seller:clubVault(plan,plan.seller.id),buyer:clubVault(plan,plan.buyer.id),recovery:ata(bb,book,true)};
}

// The league pays for the receipt and any missing destination accounts. Signers
// review one message. The SPL accounts and the settlement are atomic.
export function clubTradeTransaction(plan,recentBlockhash){
  const {book,bb,seller,buyer,recovery}=accounts(plan);
  const feePayer=new PublicKey(plan.league);
  const tx=new Transaction({feePayer,recentBlockhash}).add(
    buyer.setup(plan.mint),setup(feePayer,recovery,book,bb),
    seller.instruction('founderTrade',plan.seller,plan.buyer.owner,plan));
  check(tx.compileMessage().header.numRequiredSignatures===3);
  return tx;
}

// Caller fetches the finalized transaction from the configured validator.
// No browser receipt or reported price is accepted as evidence of a transfer.
export function verifyClubTrade(plan,signature,result){
  const {transaction:tx,meta,slot}=result;
  check(meta?.err===null && tx.signatures.length===3 && tx.signatures[0]===signature);
  const {message}=tx,keys=message.accountKeys;
  const expected=clubTradeTransaction(plan,message.recentBlockhash);
  check(expected.serializeMessage().equals(Buffer.from(message.serialize())) &&
    Transaction.populate(message,tx.signatures).verifySignatures());
  const {seller,buyer,book,bb,recovery}=accounts(plan);
  const {price,grant,mint}=plan,recovered=Math.min(price,grant);
  const hold=buyer.wage(plan.buyer.rev);
  const rentAccounts=[hold,buyer.vault(mint),recovery];
  check(meta.preBalances.length===keys.length && meta.postBalances.length===keys.length);
  const fee=amount(meta.fee),rent=amount(amount(meta.preBalances[0])-amount(meta.postBalances[0])-fee);
  let locked=0;
  for(let i=1;i<keys.length;i++){
    const delta=amount(amount(meta.postBalances[i])-amount(meta.preBalances[i]));
    check(!delta || rentAccounts.some(a=>a.equals(keys[i])));
    locked=amount(locked+delta);
  }
  check(locked===rent);
  function movement(account,owner,token,delta,created=false){
    const index=keys.findIndex(k=>k.equals(account));
    check(index>0);
    const value=(rows,optional)=>{
      const found=rows.filter(r=>r.accountIndex===index);
      if(optional && !found.length && meta.preBalances[index]===0)return 0;
      const [row]=found;
      check(found.length===1 && row.owner===String(owner) && row.mint===String(token) &&
        row.programId===String(TOKEN_PROGRAM_ID) && row.uiTokenAmount.decimals===0 &&
        /^(0|[1-9][0-9]*)$/.test(row.uiTokenAmount.amount));
      return amount(Number(row.uiTokenAmount.amount));
    };
    const before=value(meta.preTokenBalances,created),after=value(meta.postTokenBalances,false);
    check(after-before===delta);
    if(String(token)===String(mint))check(before<=1 && after<=1);
  }
  movement(seller.vault(mint),seller.address,mint,-1);
  movement(buyer.vault(mint),buyer.address,mint,1,true);
  movement(buyer.treasury,buyer.address,bb,-price);
  movement(seller.treasury,seller.address,bb,price-recovered);
  movement(recovery,book,bb,recovered,true);
  return {signature,slot:amount(slot),agreement:String(plan.agreement),seller:plan.seller.id,buyer:plan.buyer.id,
    mint:String(mint),price,grant,recovered,proceeds:price-recovered,writtenOff:grant-recovered,
    hold:String(hold),reserved:reserveQuote(plan).wages,fee,rent};
}

// Both accounts come from the derived addresses at or beyond the finalized slot.
// The receipt clock, rather than the acknowledgement time, sets the sporting cutoff.
export function verifyTradeState(plan,record,hold){
  const {buyer,seller}=accounts(plan);
  check(record?.owner.equals(buyer.programId));
  const mark=decodeStarterMarker(record.data),wage=wageReceipt(buyer,plan.buyer.rev,hold);
  check(mark.book===String(plan.book) && mark.club===plan.buyer.id && mark.mint===String(plan.mint) &&
    mark.grant===0 && mark.sales===amount(plan.sales)+1 && mark.agreement===String(plan.agreement) &&
    wage.seller===String(seller.address) && wage.mint===mark.mint && wage.deposit===reserveQuote(plan).wages &&
    wage.start>=plan.quoted && wage.start<plan.expiry && wage.end===plan.end && wage.annualBB===plan.annualBB);
  return wage.start;
}
