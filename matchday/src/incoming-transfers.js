import { DatabaseSync } from 'node:sqlite';
import { realpathSync } from 'node:fs';
import { GAME_YEAR_MS } from './world-clock.js';
import { clubWallets } from './club-wallets.js';
import { clubs } from './football.js';

const hasTable=(db,name)=>db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name);

// The finalized payroll closing is the source of truth, including after a correction or restart.
export function incomingStatus(db,club,now,configured=false) {
  if(hasTable(db,'office_payroll_links')){
    const linked=db.prepare('SELECT payroll FROM office_payroll_links WHERE club=?').get(club);
    if(linked)club=linked.payroll;
  }
  const years=hasTable(db,'wage_closings')?db.prepare('SELECT year,arrears FROM wage_closings WHERE club=? ORDER BY year').all(club):[];
  if(years.some(r=>!Number.isSafeInteger(r.year) || r.year<1 || !/^(0|[1-9][0-9]*)$/.test(String(r.arrears))))
    return {status:'awaiting reconciliation'};
  const overdue=years.reduce((sum,row)=>sum+BigInt(row.arrears),0n);
  if (overdue>0n) return {status:'banned',overdueBB:String(overdue)};
  const active=configured || years.length || (hasTable(db,'wage_market') && db.prepare('SELECT 1 FROM wage_market').get());
  if (active) {
    const epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
    if (!Number.isSafeInteger(epoch) || years.length<Math.floor((now-epoch)/GAME_YEAR_MS) ||
        years.some((row,i)=>row.year!==i+1)) return {status:'awaiting reconciliation'};
  }
  return {status:'eligible',overdueBB:'0'};
}

export class IncomingTransferError extends Error {}

export function requireIncoming(status) {
  if (status.status==='banned') throw new IncomingTransferError('Incoming transfers are blocked until the receiving club settles its overdue wages.');
  if (status.status!=='eligible') throw new IncomingTransferError('Reconcile the receiving club’s completed wage years before an incoming transfer.');
}

export function attachSaleLedger(db,filename) {
  const file=realpathSync(filename);
  const attached=db.prepare("SELECT file FROM pragma_database_list WHERE name='resale'").get();
  if (!attached) db.prepare('ATTACH DATABASE ? AS resale').run(file);
  else if (realpathSync(attached.file)!==file) throw Error('The connected sale ledger changed.');
}

// Every title in a funded market shares one payroll register, including titles
// that have never carried a loan. Bind aliases before an operator can sign.
export function bindTransferPayroll(db,config) {
  if (!config.wageSettlement || !config.saleLedger) return;
  attachSaleLedger(db,config.saleLedger);
  const file=realpathSync(db.prepare("SELECT file FROM pragma_database_list WHERE name='main'").get().file);
  const wallets=clubWallets(db);
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare('SELECT genesis FROM resale.grant_market WHERE id=1').get()?.genesis!==config.genesis)
      throw Error('The sale ledger belongs to a different payroll network.');
    db.exec('CREATE TABLE IF NOT EXISTS resale.transfer_payroll(bb TEXT,sponsor TEXT,filename TEXT NOT NULL,PRIMARY KEY(bb,sponsor)) STRICT');
    const prior=db.prepare('SELECT filename FROM resale.transfer_payroll WHERE bb=? AND sponsor=?').get(config.bbMint,config.sponsor);
    if (prior && prior.filename!==file)
      throw Error('This transfer market already has a different payroll register.');
    if (!prior) {
      if (db.prepare(`SELECT 1 FROM resale.grant_sales s JOIN resale.purchase_grants g USING(mint)
        WHERE receipt IS NULL AND g.bb=? AND g.sponsor=? LIMIT 1`).get(config.bbMint,config.sponsor))
        throw Error('Reconcile outstanding signed purchases before attaching payroll.');
      db.prepare('INSERT INTO resale.transfer_payroll VALUES(?,?,?)').run(config.bbMint,config.sponsor,file);
    }
    for (const [wallet,club] of Object.entries(config.wallets??{})) {
      if (!clubs.some(c=>c.id===club)) throw Error('Unknown payroll club.');
      wallets.bind(wallet,club);
    }
    db.exec('COMMIT');
  } catch(error) {db.exec('ROLLBACK');throw error;}
}

export function purchasePayroll(ledger,listing) {
  if (!hasTable(ledger,'transfer_payroll')) return;
  return ledger.prepare('SELECT filename FROM transfer_payroll WHERE bb=? AND sponsor=?').get(String(listing.bbMint),String(listing.sponsor));
}

export function checkPurchasePayroll(ledger,listing,buyer) {
  const source=purchasePayroll(ledger,listing);
  if (!source) return;
  const db=new DatabaseSync(source.filename,{readOnly:true});
  try {
    db.exec('BEGIN');
    const club=db.prepare('SELECT club FROM sporting_wallets WHERE wallet=?').get(String(buyer))?.club;
    if (!club) throw Error('Bind the buyer wallet to its payroll club before an incoming transfer.');
    requireIncoming(incomingStatus(db,club,Date.now(),true));
  } finally {db.close();}
}
