import {isDeepStrictEqual} from 'node:util';
import {clubVault,starterMarker} from './club-vault.js';
import {verifyClubTrade,verifyTradeState} from './club-trade.js';
import {reserveQuote,money} from './club-payroll.js';

function check(ok){if(!ok)throw Error('Reconcile club transfers before signing more payments.');}
function add(a,b){check(money(a) && money(b) && money(a+b));return a+b;}

// Project each economic receipt once. Sporting registration is a later state of
// that same row. Neither the wage hold nor the written-off grant is a BB debit.
export function includeSales(db,state){
  const rows=db.prepare(`SELECT signature,state,charge,receipt,json_extract(job,'$.plan') plan,
    json_extract(job,'$.lastValidBlockHeight') lastBlock
    FROM club_sales ORDER BY rowid`).iterate();
  state.sales=[];
  state.unresolved=0;
  state.attempts=[];
  for(const row of rows){
    if(row.state==='pending'){state.unresolved++;continue;}
    const plan=JSON.parse(row.plan);
    if(row.state==='expired' || row.state==='failed'){
      if(row.state==='failed')state.fees=add(state.fees,row.charge);
      state.attempts.push({...row,plan});continue;
    }
    const receipt=JSON.parse(row.receipt);
    const {seller,buyer,agreement,mint,grant,price}=plan;
    const recovered=Math.min(grant,price);
    check(['confirmed','registered'].includes(row.state) && plan.network==='test' &&
      receipt.signature===row.signature && receipt.agreement===agreement && receipt.mint===mint &&
      receipt.seller===seller.id && receipt.buyer===buyer.id && seller.id!==buyer.id &&
      receipt.grant===grant && receipt.price===price && receipt.recovered===recovered &&
      receipt.proceeds===price-recovered && receipt.writtenOff===grant-recovered &&
      receipt.reserved===reserveQuote(plan).wages && add(receipt.fee,receipt.rent)===row.charge);
    state.fees=add(state.fees,receipt.fee);
    state.rent=add(state.rent,receipt.rent);
    const from=String(clubVault(plan,buyer.id).address),to=String(clubVault(plan,seller.id).address);
    for(const [key,n] of [[from,-price],[to,price-recovered],[plan.book,recovered]]){
      const change=(state.changes.get(key)??0)+n;
      check(Number.isSafeInteger(change));state.changes.set(key,change);
    }
    state.sales.push({plan,receipt});
  }
}

export function clubPayments(state,id){
  return (state.sales??[]).filter(({receipt:r})=>r.seller===id || r.buyer===id).reverse().map(({receipt:r})=>{
    const sold=r.seller===id;
    return {sold,amount:sold?r.proceeds:r.price,price:r.price,reference:r.agreement,signature:r.signature,
      mint:r.mint,effective:r.effective,...(sold?{recovered:r.recovered,writtenOff:r.writtenOff}:{reserved:r.reserved})};
  });
}

export async function auditSales(rpc,bank,state){
  check(!state.unresolved);
  if(!state.sales?.length && !state.attempts?.length)return;
  const genesis=await rpc.getGenesisHash();
  const pin=plan=>check(bank.network==='test' && plan.program===String(bank.programId) && plan.book===String(bank.book) &&
    plan.bb===String(bank.bb) && plan.league===String(bank.worker) && plan.genesis===genesis);
  for(const attempt of state.attempts??[]){
    pin(attempt.plan);
    const result=await rpc.getTransaction(attempt.signature,{commitment:'finalized',maxSupportedTransactionVersion:0});
    if(attempt.state==='failed')
      check(result?.transaction.signatures[0]===attempt.signature && result.meta?.err && result.meta.fee===attempt.charge);
    else{
      check(!result && await rpc.getBlockHeight('finalized')>attempt.lastBlock);
      const history=await rpc.getSignatureStatuses([attempt.signature],{searchTransactionHistory:true});
      check(history.value[0]===null);
      // No proven fee. The full treasury audit still compares the actual sponsor
      // balance. The conservative reservation remains in the sponsor budget.
    }
  }
  const latest=new Map();
  for(const {plan,receipt} of state.sales){
    pin(plan);
    const {effective,...evidence}=receipt;
    const result=await rpc.getTransaction(receipt.signature,{commitment:'finalized',maxSupportedTransactionVersion:0});
    check(result && isDeepStrictEqual(verifyClubTrade(plan,receipt.signature,result),evidence));
    const previous=latest.get(plan.mint);
    check(previous?previous.plan.buyer.id===plan.seller.id && previous.plan.sales+1===plan.sales &&
      previous.receipt.effective<=effective:plan.sales===0);
    latest.set(plan.mint,{plan,receipt});
  }
  for(const {plan,receipt} of latest.values()){
    const buyer=clubVault(plan,plan.buyer.id);
    const pair=await rpc.getMultipleAccountsInfoAndContext([starterMarker(plan.program,plan.mint),buyer.wage(plan.buyer.rev)],
      {commitment:'finalized',minContextSlot:receipt.slot});
    check(pair.context.slot>=receipt.slot && verifyTradeState(plan,...pair.value)===receipt.effective);
  }
}
