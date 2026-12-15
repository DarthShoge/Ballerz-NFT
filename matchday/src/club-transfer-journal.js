import {Transaction} from '@solana/web3.js';
import bs58 from 'bs58';
import {isDeepStrictEqual} from 'node:util';
import {requireClub as check} from './club-names.js';
import {clubTradeTransaction,verifyClubTrade,verifyTradeState} from './club-trade.js';
import {clubVault,starterMarker,decodeStarterMarker} from './club-vault.js';
import {money} from './club-payroll.js';
import {validator,transferAgreement} from './club-transfer-snapshot.js';

export async function maximumCost(rpc,tx){
  const [fee,token,hold]=await Promise.all([
    rpc.getFeeForMessage(tx.compileMessage(),'finalized'),
    rpc.getMinimumBalanceForRentExemption(165,'finalized'),
    rpc.getMinimumBalanceForRentExemption(136,'finalized')
  ]);
  const maximum=fee.value+2*token+hold;
  check([fee.value,token,hold,maximum].every(n=>money(n) && n>0) && maximum<=6000000,
    'Check sponsored fee and account rent before signing.');
  return maximum;
}

// A committed row owns both club locks. The only retry is the original wire.
// Do not turn a missing RPC response into an expired or failed receipt.
export function transferJournal(db,atomic){
  db.exec(`CREATE TABLE IF NOT EXISTS transfer_locks(club TEXT PRIMARY KEY,listing TEXT NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS transfer_listing ON transfer_locks(listing);
    CREATE TABLE IF NOT EXISTS club_sales(
      signature TEXT PRIMARY KEY,listing TEXT NOT NULL,state TEXT NOT NULL,charge INTEGER NOT NULL,
      job TEXT NOT NULL,receipt TEXT) STRICT;
    CREATE TRIGGER IF NOT EXISTS club_sale_keep BEFORE DELETE ON club_sales
      BEGIN SELECT RAISE(ABORT,'immutable sale'); END;
    CREATE TRIGGER IF NOT EXISTS club_sale_protect BEFORE UPDATE ON club_sales
      WHEN NEW.job<>OLD.job OR NEW.signature<>OLD.signature OR NEW.listing<>OLD.listing OR
        NOT ((OLD.state='pending' AND NEW.state IN ('confirmed','expired','failed')) OR
             (OLD.state='confirmed' AND NEW.state='registered' AND OLD.receipt IS NEW.receipt AND OLD.charge=NEW.charge))
      BEGIN SELECT RAISE(ABORT,'invalid settlement transition'); END;
    CREATE UNIQUE INDEX IF NOT EXISTS one_club_sale ON club_sales(listing)
      WHERE state IN ('pending','confirmed','registered');`);
  const run=(q,...args)=>db.prepare(q).run(...args);
  const one=(q,...args)=>db.prepare(q).get(...args);
  const locked=id=>one('SELECT listing FROM transfer_locks WHERE club=?',id)?.listing;
  const read=listing=>one("SELECT * FROM club_sales WHERE listing=? AND state IN ('pending','confirmed','registered')",listing);
  const unlock=listing=>check(run('DELETE FROM transfer_locks WHERE listing=?',listing).changes===2);
  function stage(job,tx,key,cap){
    const {listing,seller,buyer}=job.deal;
    const spent=one('SELECT coalesce(sum(charge),0) n FROM club_sales').n;
    check(money(cap) && money(spent+job.maximum) && spent+job.maximum<=cap,'The test sponsor budget is paused.');
    check(String(key.publicKey)===job.plan.league && !read(listing));
    for(const c of [seller,buyer]){
      check(!locked(c.id) && !one('SELECT 1 FROM club_cashouts WHERE club=?',c.id),'Reconcile pending club activity.');
      run('INSERT INTO transfer_locks VALUES(?,?)',c.id,listing);
    }
    tx.partialSign(key);
    const signature=bs58.encode(tx.signature);
    const record=JSON.stringify({...job,wire:tx.serialize().toString('base64')});
    run("INSERT INTO club_sales VALUES(?,?,'pending',?,?,NULL)",signature,listing,job.maximum,record);
    run('DELETE FROM transfer_quotes WHERE listing=?',listing);
  }
  function finish(row,state,charge,receipt){
    return atomic(()=>{
      const updated=run("UPDATE club_sales SET state=?,charge=?,receipt=? WHERE signature=? AND state='pending' AND job=?",
        state,charge,JSON.stringify(receipt),row.signature,row.job);
      if(updated.changes){
        if(state!=='confirmed')unlock(row.listing);
        else{
          const {deal}=JSON.parse(row.job);
          for(const {id} of [deal.seller,deal.buyer])run('DELETE FROM club_quotes WHERE club=?',id);
        }
      }
      return status(one('SELECT * FROM club_sales WHERE signature=?',row.signature));
    });
  }
  function status(row){
    return {state:row.state,signature:row.signature,receipt:JSON.parse(row.receipt)};
  }
  async function reconcile(rpc,manifest,listing,canSend){
    const row=read(listing);
    if(!row || row.state!=='pending')return row?status(row):null;
    const {plan,deal,blockhash,lastValidBlockHeight,wire,maximum}=JSON.parse(row.job);
    const {cfg}=await validator(rpc,manifest);
    check(Object.entries(cfg).every(([k,v])=>v===plan[k]) && deal.listing===listing &&
      plan.agreement===transferAgreement(cfg,deal));
    const bytes=Buffer.from(wire,'base64'),expected=clubTradeTransaction(plan,blockhash);
    const tx=Transaction.from(bytes),signature=row.signature;
    check(bytes.equals(tx.serialize()) && expected.serializeMessage().equals(tx.serializeMessage()) &&
      signature===bs58.encode(tx.signature) && maximum===row.charge);
    const get=()=>rpc.getTransaction(signature,{commitment:'finalized',maxSupportedTransactionVersion:0});
    let result=await get();
    const api=clubVault(plan,plan.buyer.id),marker=starterMarker(plan.program,plan.mint);
    if(!result && await rpc.getBlockHeight('finalized')>lastValidBlockHeight){
      result=await get();
      if(!result){
        const record=await rpc.getAccountInfo(marker,'finalized');
        check(record?.owner.equals(api.programId));
        const mark=decodeStarterMarker(record.data);
        const history=await rpc.getSignatureStatuses([signature],{searchTransactionHistory:true});
        check(history.value[0]===null && mark.club===plan.seller.id && mark.sales===plan.sales &&
          mark.mint===plan.mint && mark.book===plan.book && mark.grant===plan.grant,
          'Reconcile missing transfer history before unlocking either club.');
        // The message cannot settle now. Keep its maximum against the sponsor
        // budget because unavailable history cannot prove there was no fee.
        return finish(row,'expired',maximum,null);
      }
    }
    if(!result){
      const current=read(listing);
      if(canSend && current?.state==='pending' && current.signature===signature &&
          atomic(now=>now)<plan.expiry*1000 && await canSend(JSON.parse(row.job)) &&
          read(listing)?.state==='pending'){
        check(await rpc.sendRawTransaction(bytes,{preflightCommitment:'finalized',maxRetries:0})===signature);
      }
      return status(row);
    }
    check(result.transaction.message.recentBlockhash===blockhash &&
      isDeepStrictEqual(result.transaction.signatures,tx.signatures.map(s=>bs58.encode(s.signature))) &&
      expected.serializeMessage().equals(Buffer.from(result.transaction.message.serialize())));
    if(result.meta?.err){
      const {fee,preBalances:pre,postBalances:post}=result.meta;
      check(money(fee) && fee>0 && fee<=maximum && pre.length===result.transaction.message.accountKeys.length &&
        pre.length===post.length && pre.every((n,i)=>money(n) && money(post[i]) && n-post[i]===(i===0?fee:0)));
      return finish(row,'failed',result.meta.fee,null);
    }
    const receipt=verifyClubTrade(plan,signature,result);
    const pair=await rpc.getMultipleAccountsInfoAndContext([marker,api.wage(plan.buyer.rev)],
      {commitment:'finalized',minContextSlot:receipt.slot});
    check(pair.context.slot>=receipt.slot && receipt.fee+receipt.rent<=maximum);
    receipt.effective=verifyTradeState(plan,...pair.value);
    return finish(row,'confirmed',receipt.fee+receipt.rent,receipt);
  }
  return {read,locked,stage,reconcile,unlock,status};
}
