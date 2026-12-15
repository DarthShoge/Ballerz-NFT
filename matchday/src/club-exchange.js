import {createHash} from 'node:crypto';
import {Transaction,PublicKey} from '@solana/web3.js';
import {isDeepStrictEqual as same} from 'node:util';
import {ClubError,requireClub as check} from './club-names.js';
import {money,reserveQuote} from './club-payroll.js';
import {clubTradeTransaction} from './club-trade.js';
import {maximumCost,transferJournal} from './club-transfer-journal.js';
import {transferPlan,transferSnapshot,transferAgreement} from './club-transfer-snapshot.js';

// The web process can read a party's own quote and store one partial signature.
// Only a separate local operator can prepare a quote or sponsor a reviewed pair.
export function clubExchange(db,atomic,market,admission,finance){
  const journal=transferJournal(db,atomic);
  db.exec(`CREATE TABLE IF NOT EXISTS transfer_quotes(
    listing TEXT PRIMARY KEY,job TEXT NOT NULL,seller TEXT,buyer TEXT) STRICT;`);
  const row=listing=>db.prepare('SELECT * FROM transfer_quotes WHERE listing=?').get(listing);
  const pending=listing=>journal.read(listing);
  const build=job=>clubTradeTransaction(job.plan,job.blockhash);
  const current=(listing,now)=>{
    admission.advance();
    const deal=market.deal(listing,now);
    check(!pending(listing) && !journal.locked(deal.seller.id) && !journal.locked(deal.buyer.id),
      'Reconcile the outstanding transfer before starting another.');
    return deal;
  };
  function live(listing,now){
    const quote=row(listing);
    check(quote,'Request a current transfer quote.');
    const job=JSON.parse(quote.job);
    check(job.plan.expiry*1000>now && same(current(listing,now),job.deal),'Transfer changed. Request a fresh quote.');
    return {quote,job};
  }
  async function prepare(rpc,manifest,listing){
    const deal=atomic(now=>current(listing,now));
    const fresh=await transferSnapshot(rpc,manifest,deal);
    const {blockhash,lastValidBlockHeight}=await rpc.getLatestBlockhash({commitment:'finalized',minContextSlot:fresh.slot});
    check(money(lastValidBlockHeight));
    const plan=atomic(now=>{
      check(same(deal,current(listing,now)));
      return transferPlan(fresh,deal,admission,finance,fresh.timestamp,now);
    });
    const maximum=await maximumCost(rpc,clubTradeTransaction(plan,blockhash));
    const job={deal,plan,blockhash,lastValidBlockHeight,maximum,slot:fresh.slot};
    return atomic(now=>{
      check(same(deal,current(listing,now)) && same(plan,transferPlan(fresh,deal,admission,finance,plan.quoted,now)));
      const previous=row(listing);
      if(previous){
        const old=JSON.parse(previous.job);
        if(old.plan.expiry*1000>now && same(old.deal,deal)){
          check(old.plan.genesis===plan.genesis && old.plan.book===plan.book);
          return old.plan.agreement;
        }
      }
      db.prepare('INSERT OR REPLACE INTO transfer_quotes VALUES(?,?,NULL,NULL)').run(listing,JSON.stringify(job));
      return plan.agreement;
    });
  }
  function activity(club,market){
    const pin=db.prepare('SELECT doc FROM club_network WHERE id=1').get();
    const approvals=[];
    for(const offer of market.listings){
      if(!offer.selected)continue;
      const saved=row(offer.listing);
      if(!saved)continue;
      const job=JSON.parse(saved.job);
      if(job.plan.expiry*1000<=market.now || !offer.interests.some(i=>i.chosen && i.interest===job.deal.interest))continue;
      if(![job.deal.seller.id,job.deal.buyer.id].includes(club))continue;
      const wire=build(job).serialize({requireAllSignatures:false}).toString('base64');
      const digest=createHash('sha256').update(wire+'|'+job.maximum).digest('base64');
      approvals.push({listing:offer.listing,until:job.plan.expiry*1000,agreement:job.plan.agreement,digest,
        sellerSigned:!!saved.seller,buyerSigned:!!saved.buyer});
    }
    const history=db.prepare(`SELECT listing,state,signature,json_extract(job,'$.deal') deal,receipt FROM club_sales
      WHERE json_extract(job,'$.deal.seller.id')=? OR json_extract(job,'$.deal.buyer.id')=?
      ORDER BY rowid DESC LIMIT 20`).all(club,club).map(r=>{
        const {terms,seller,buyer}=JSON.parse(r.deal),sold=seller.id===club;
        const receipt=JSON.parse(r.receipt);
        return {listing:r.listing,signature:r.signature,state:r.state,name:terms.name,player:terms.player,
          side:sold?'seller':'buyer',other:sold?buyer.handle:seller.handle,price:Number(terms.price),
          ...(receipt && {reference:receipt.agreement,effective:receipt.effective*1000,
            ...(sold?{proceeds:receipt.proceeds,recovered:receipt.recovered}:{reserved:receipt.reserved})})};
      });
    return {approvals,history,...(approvals.length && pin && {network:JSON.parse(pin.doc)})};
  }
  function progress(listing){
    const prior=pending(listing);
    if(prior)return {state:prior.state,signature:prior.signature};
    return atomic(now=>{
      const {job,quote}=live(listing,now);
      return {state:quote.seller && quote.buyer?'ready':'waiting',agreement:job.plan.agreement,blockhash:job.blockhash,until:job.plan.expiry*1000,
        sellerSigned:!!quote.seller,buyerSigned:!!quote.buyer};
    });
  }
  function review(wallet,listing,signed,club){
    return atomic(now=>{
      const {job,quote}=live(listing,now),{plan,deal}=job;
      const {network,genesis,program,league,bb,book}=plan;
      check(plan.agreement===transferAgreement({network,genesis,program,league,bb,book},deal) &&
        plan.seller.owner===deal.seller.owner && plan.buyer.owner===deal.buyer.owner &&
        plan.seller.id===deal.seller.id && plan.buyer.id===deal.buyer.id && plan.mint===deal.terms.mint &&
        plan.price===Number(deal.terms.price) && plan.grant===Number(deal.terms.grant) &&
        plan.annualBB===Number(deal.terms.wage));
      const side=plan.seller.owner===wallet?'seller':plan.buyer.owner===wallet?'buyer':null;
      check(side && (club===undefined || deal[side].id===club));
      const tx=build(job);
      if(signed!==undefined){
        check(typeof signed==='string' && signed.length<=1700);
        let supplied;
        try{supplied=Transaction.from(Buffer.from(signed,'base64'));}catch{check(false);}
        check(supplied.serializeMessage().equals(tx.serializeMessage()) && supplied.verifySignatures(false) &&
          supplied.serialize({requireAllSignatures:false}).toString('base64')===signed);
        const signatures=supplied.signatures.filter(s=>s.signature);
        check(signatures.length===1 && String(signatures[0].publicKey)===wallet);
        const sig=signatures[0].signature.toString('base64');
        check(!quote[side] || quote[side]===sig);
        if(side==='seller')db.prepare('UPDATE transfer_quotes SET seller=? WHERE listing=?').run(sig,listing);
        else db.prepare('UPDATE transfer_quotes SET buyer=? WHERE listing=?').run(sig,listing);
        quote[side]=sig;
      }
      const {wages,total}=reserveQuote(plan),recovered=Math.min(plan.grant,plan.price);
      return {listing,side,wallet,agreement:plan.agreement,terms:deal.terms,buyer:deal.buyer.handle,
        buyerId:deal.buyer.id,until:plan.expiry*1000,yearEnd:plan.end*1000,price:plan.price,wages,total,recovered,
        proceeds:plan.price-recovered,writtenOff:plan.grant-recovered,league:plan.league,program:plan.program,
        genesis:plan.genesis,bb:plan.bb,maximum:job.maximum,sellerSigned:!!quote.seller,buyerSigned:!!quote.buyer,
        sellerKey:plan.seller.owner,buyerKey:plan.buyer.owner,book:plan.book,blockhash:job.blockhash,
        sellerRevision:plan.seller.rev,buyerRevision:plan.buyer.rev,sellerVersion:plan.sellerVersion,
        buyerVersion:plan.buyerVersion,quoted:plan.quoted,
        wire:tx.serialize({requireAllSignatures:false}).toString('base64')};
    });
  }
  async function reconcile(rpc,manifest,listing,send=false){
    async function authorized({plan,deal,slot}){
      try{
        const fresh=await transferSnapshot(rpc,manifest,deal,slot);
        return atomic(now=>{
          admission.advance();
          check(journal.locked(deal.seller.id)===listing && journal.locked(deal.buyer.id)===listing &&
            same(deal,market.deal(listing,now,true)));
          return same(plan,transferPlan(fresh,deal,admission,finance,plan.quoted,now));
        });
      }catch(error){
        if(error instanceof ClubError)return false;
        throw error;
      }
    }
    const result=await journal.reconcile(rpc,manifest,listing,send?authorized:undefined);
    if(result?.state!=='confirmed')return result;
    // A crash here leaves the confirmed receipt and both locks intact. Replay
    // only this registration transaction, never the economic settlement.
    return atomic(now=>{
      const row=pending(listing);
      check(row?.signature===result.signature);
      if(row.state==='registered')return journal.status(row);
      const {receipt}=journal.status(row);
      check(row.state==='confirmed' && receipt.signature===row.signature);
      const job=JSON.parse(row.job);
      check(job.deal.listing===listing && job.deal.sales===job.plan.sales);
      market.register(job,receipt,now);
      check(db.prepare("UPDATE club_sales SET state='registered' WHERE signature=? AND state='confirmed'").run(row.signature).changes===1);
      journal.unlock(listing);
      return journal.status(pending(listing));
    });
  }
  async function relay(rpc,manifest,listing,key,expected){
    if(pending(listing)){
      check(!expected);
      check(String(key?.publicKey)===manifest.league);
      return reconcile(rpc,manifest,listing,true);
    }
    const {quote,job}=atomic(now=>live(listing,now));
    if(expected)check(job.plan.agreement===expected.agreement && job.blockhash===expected.blockhash);
    check(quote.seller && quote.buyer,'Both owners must sign the same transaction.');
    const {plan,deal}=job;
    const tx=build(job);
    for(const side of ['seller','buyer'])
      tx.addSignature(new PublicKey(plan[side].owner),Buffer.from(quote[side],'base64'));
    check(tx.verifySignatures(false));
    const fresh=await transferSnapshot(rpc,manifest,deal,job.slot);
    check(await maximumCost(rpc,tx)===job.maximum &&
      await rpc.getBalance(new PublicKey(plan.league),'finalized')>=job.maximum &&
      (await rpc.isBlockhashValid(job.blockhash,'finalized')).value===true);
    atomic(now=>{
      const latest=live(listing,now);
      check(same(quote,latest.quote) && same(plan,transferPlan(fresh,deal,admission,finance,plan.quoted,now)),
        'Fresh approval is required after a change of terms.');
      journal.stage(job,tx,key,manifest.maxTotalLamports);
    });
    return reconcile(rpc,manifest,listing,true);
  }
  return {prepare,review,relay,reconcile,activity,progress,locked:journal.locked};
}
