import {annualWage,ensureWageRates} from './wage-observations.js';
import {clubVault} from './club-vault.js';
import {PublicKey} from '@solana/web3.js';
import {incomingStatus,requireIncoming} from './incoming-transfers.js';
import {ownershipCost,splitReserveRefund} from './reserve-refunds.js';
import {GAME_YEAR_MS} from './world-clock.js';
import {requireClub as check} from './club-names.js';

const seconds=GAME_YEAR_MS/1000;
export const money=n=>Number.isSafeInteger(n) && n>=0;

// Balance is the club's unrestricted ATA only. Pools, escrow accounts and uncollected
// awards are outside that account. Only live obligations still inside it reduce free BB.
export function liquidity(balance,{reserved,committed,arrears}){
  check([balance,reserved,committed,arrears].every(money) && money(reserved+committed));
  const free=Math.max(0,balance-reserved-committed);
  return {balance,reserved,committed,arrears,available:arrears?0:free};
}

export function reserveQuote({annualBB,quoted,end,price}){
  check([annualBB,quoted,end,price].every(money) && price>0 && annualBB>=3000 && annualBB<=40000 &&
    end>quoted && end-quoted<=seconds,'Use the current locked wage year.');
  const wages=Math.ceil(annualBB*(end-quoted)/seconds);
  check(money(price+wages));
  return {annualBB,quoted,end,price,wages,total:price+wages};
}

export function payroll(db,clock){
  db.exec(`CREATE TABLE IF NOT EXISTS office_payroll_links(club TEXT PRIMARY KEY,payroll TEXT UNIQUE NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS club_commitments(
    club TEXT NOT NULL, ref TEXT PRIMARY KEY, amount INTEGER NOT NULL CHECK(amount>0),released INTEGER DEFAULT 0) STRICT;`);
  function bind(id){
    const row=db.prepare('SELECT w.club payroll FROM office_clubs c JOIN sporting_wallets w ON w.wallet=c.owner WHERE c.id=?').get(id);
    const closing=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='wage_closings'").get();
    check(row && row.payroll!==id && (!closing || !db.prepare('SELECT 1 FROM wage_closings WHERE club=?').get(id)));
    db.prepare('INSERT INTO office_payroll_links VALUES(?,?)').run(id,row.payroll);
  }
  function commitments(id){
    let committed=0;
    for(const row of db.prepare('SELECT amount FROM club_commitments WHERE club=? AND released=0').all(id))
      committed+=row.amount;
    const status=incomingStatus(db,id,clock());
    const arrears=Number(status.overdueBB??0);
    check(money(committed) && money(arrears));
    return {committed,arrears,status:status.status};
  }
  // Operator-only, one reference for the whole lifecycle of each in-vault commitment.
  function hold(id,ref,amount){
    check(money(amount) && amount>0 && typeof ref==='string' && /^[a-z0-9-]{1,96}$/.test(ref));
    const row=db.prepare('SELECT * FROM club_commitments WHERE ref=?').get(ref);
    if(row){check(row.club===id && row.amount===amount && !row.released);return;}
    db.prepare('INSERT INTO club_commitments(club,ref,amount) VALUES(?,?,?)').run(id,ref,amount);
  }
  function release(id,ref){
    check(db.prepare('UPDATE club_commitments SET released=1 WHERE club=? AND ref=? AND released=0').run(id,ref).changes===1);
  }
  // Only a funded opening order can seed its own wage year. Future rates need
  // their normal weekly evidence. Never overwrite a published rate or infer
  // a contract from the price, a later skill gain or a browser-supplied wage.
  function openingRate(deal,cfg,quoted){
    const {basis,terms}=deal,{year,mint}=basis;
    const epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
    const startAt=epoch+(year-1)*GAME_YEAR_MS;
    check(money(epoch) && money(year) && year>0 && money(startAt) && quoted*1000>=startAt &&
      quoted*1000<startAt+GAME_YEAR_MS,'Verify the wage year and publish the current annual wage.');
    check(basis.player===terms.player && mint===terms.mint && basis.escrow && basis.order);
    const {annualBB}=annualWage([basis.ability]);
    check(annualBB===Number(terms.wage),'Review the opening wage assessment.');
    ensureWageRates(db);
    const proof={source:'funded starter assessment',...basis,startAt,annualBB,genesis:cfg.genesis,
      bbMint:cfg.bb,sponsor:cfg.league,book:cfg.book};
    const prior=db.prepare(`SELECT r.*,p.evidence FROM player_wage_rates r LEFT JOIN player_wage_proofs p USING(mint,year)
      WHERE r.mint=? AND r.year=?`).get(mint,year);
    if(prior){
      const evidence=prior.evidence && JSON.parse(prior.evidence);
      check(prior.startAt===startAt && prior.annualBB===annualBB && evidence &&
        Object.entries(proof).every(([k,v])=>evidence[k]===v),'Reconcile existing wage evidence.');
      return;
    }
    check(!db.prepare('SELECT 1 FROM player_wage_rates WHERE mint=?').get(mint));
    db.prepare('INSERT INTO player_wage_rates VALUES(?,?,?,?)').run(mint,year,startAt,annualBB);
    db.prepare('INSERT INTO player_wage_proofs VALUES(?,?,?)').run(mint,year,JSON.stringify({...proof,publishedAt:clock()}));
  }
  function purchase(seller,buyer,balance,quoted=Math.floor(clock()/1000)){
    const now=quoted*1000,current=commitments(buyer.id);
    check(money(now) && Math.abs(clock()-now)<60000 && current.status==='eligible');
    requireIncoming(incomingStatus(db,buyer.id,now));
    check(!buyer.due && !seller.due && buyer.owner!==seller.owner && current.committed===buyer.committed);
    const rate=db.prepare('SELECT * FROM player_wage_rates WHERE mint=? AND startAt<=? ORDER BY startAt DESC LIMIT 1').get(seller.title,now);
    check(rate && rate.startAt+GAME_YEAR_MS>now,'Publish the current annual wage.');
    const quote=reserveQuote({annualBB:rate.annualBB,quoted,end:Math.floor(rate.startAt/1000)+seconds,price:seller.price});
    check(quote.total<=liquidity(balance,buyer).available,'Cover price and wages through year-end.');
    return quote;
  }
  async function settlement(rpc,cfg,state,revision,resale){
    check(cfg.network==='test' && await rpc.getGenesisHash()===cfg.genesis && !state.due &&
      state.league===cfg.league && state.bb===cfg.bb);
    const api=clubVault(cfg,state.id);
    const hold=wageReceipt(api,revision,await rpc.getAccountInfo(api.wage(revision),'finalized'));
    let until=hold.end;
    if(resale){
      const buyer=clubVault(cfg,resale.id);
      const next=wageReceipt(buyer,resale.revision,await rpc.getAccountInfo(buyer.wage(resale.revision),'finalized'));
      check(next.mint===hold.mint && next.seller===String(api.address) && next.start>=hold.start);
      until=Math.min(until,next.start);
    }
    check(Math.floor(clock()/1000)>=until,'Wait for the year end or provide the finalized resale.');
    const linked=db.prepare('SELECT payroll FROM office_payroll_links WHERE club=?').get(state.id);
    const terms=allocation(db,linked?.payroll??state.id,hold,until);
    return {hold,terms,ix:api.instruction('settle',state,state.owner,{...terms,mint:hold.mint})};
  }
  return {bind,commitments,hold,release,openingRate,purchase,settlement};
}

// Read the on-chain reserve at the buyer revision. Never accept a browser-supplied sale date.
export function wageReceipt(api,revision,account){
  check(account?.owner.equals(api.programId));
  const d=Buffer.from(account.data);
  check(d.length===136 && new PublicKey(d.subarray(0,32)).equals(api.address));
  const [deposit,start,end,annualBB,settled]=[64,72,80,88,96].map(i=>Number(d.readBigUInt64LE(i)));
  check([deposit,start,end,annualBB,settled].every(money) && deposit>0 && start<end && end-start<=seconds);
  return {seller:String(new PublicKey(d.subarray(104))),revision,deposit,start,end,annualBB,settled,mint:String(new PublicKey(d.subarray(32,64)))};
}

export function allocation(db,id,hold,until,bursary=0){
  check(!hold.settled && money(until) && until>=hold.start && until<=hold.end);
  const {gross}=ownershipCost(db,id,hold.mint,hold.start*1000,until*1000,hold.annualBB);
  const unused=BigInt(hold.deposit)-gross;
  const split=splitReserveRefund(BigInt(hold.deposit),BigInt(bursary),unused);
  return {revision:hold.revision,earned:Number(gross),club:Number(split.club),bursary:Number(split.bursary)};
}
