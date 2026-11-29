import { PublicKey } from '@solana/web3.js';
import { ed25519 } from '@noble/curves/ed25519';
import { GAME_WEEK_MS } from './world-clock.js';
import { registeredTitle, verifiedLoanTitle } from './loan-review.js';
import { recallMessage } from '../public/loan-message.js';
import { incomingStatus } from './incoming-transfers.js';
import { LoanError } from './loan-agreements.js';
import { recallCutoffs } from './recall-cutoff.js';

const requestLifetime = 120000;

export function loanRecalls(db,rpc,loadConfig,clock,wallets,write,get,bindSale,registration) {
  db.exec(`CREATE TABLE IF NOT EXISTS loan_recall_requests (
    agreement TEXT PRIMARY KEY, requestedAt INTEGER NOT NULL, parent TEXT NOT NULL,
    wallet TEXT NOT NULL, ownershipReference TEXT NOT NULL, ownershipSlot INTEGER NOT NULL,
    expiresAt INTEGER NOT NULL, signature TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS loan_recall_decisions (
      agreement TEXT NOT NULL,signature TEXT NOT NULL,request TEXT NOT NULL,
      status TEXT NOT NULL,decidedAt INTEGER NOT NULL,arrears TEXT NOT NULL,slot INTEGER NOT NULL,
      PRIMARY KEY(agreement,signature)) STRICT`);
  const cutoffs=recallCutoffs(db,rpc,loadConfig,clock,write);
  const pending=db.prepare('SELECT * FROM loan_recall_requests WHERE agreement=?');
  const latest=db.prepare('SELECT status,decidedAt,slot FROM loan_recall_decisions WHERE agreement=? ORDER BY rowid DESC LIMIT 1');
  function view(row,terms,now) {
    const earliest=terms.startAt+4*GAME_WEEK_MS;
    const request=pending.get(row.id);
    const decision=latest.get(row.id);
    if (decision?.status==='recall confirmed') return {...decision};
    if (now>=terms.endAt) return {status:request?'closed at loan end':'ended'};
    if (request) {
      const checkpoint=cutoffs.get(row.id,request.signature);
      return {status:'pending settlement',requestedAt:request.requestedAt,...(checkpoint && {checkpoint})};
    }
    if (row.confirmedAt===null || now<earliest) return {status:'waiting for minimum term',earliest};
    if (decision?.status==='cancelled after repayment' && incomingStatus(db,terms.borrower,now,true).status!=='banned')
      return {...decision};
    const title=registeredTitle(db,terms.player);
    if (!title?.wallet) return {status:'awaiting title verification'};
    if (title.parent===terms.borrower) return {status:'borrower holds the title'};
    const config=loadConfig();
    if (config.loanManagers?.[title.parent]!==title.wallet || config.wallets?.[title.wallet]!==title.parent)
      return {status:'awaiting current parent manager'};
    return {status:'request available',parent:{club:title.parent,wallet:title.wallet,reference:title.reference},
      expiresAt:now+requestLifetime};
  }
  async function request(id,{wallet,expiresAt,signature}) {
    const row=get(id),terms=JSON.parse(row.terms);
    function authorize(now) {
      if (terms.arrearsRecall!==true || row.confirmedAt===null || now<terms.startAt+4*GAME_WEEK_MS || now>=get(id).endAt)
        throw new LoanError('This loan is outside its agreed arrears recall window.');
      if (!Number.isSafeInteger(expiresAt) || expiresAt<=now || expiresAt>now+requestLifetime)
        throw new LoanError('Refresh the recall request before signing.');
      const title=registeredTitle(db,terms.player), config=loadConfig();
      if (!title || config.genesis!==terms.genesis || config.sponsor!==terms.sponsor || config.bbMint!==terms.bbMint ||
          title.genesis!==terms.genesis || title.sponsor!==terms.sponsor || title.bb!==terms.bbMint ||
          title.mint!==terms.mint || config.players?.[title.mint]!==terms.player || title.parent===terms.borrower ||
          wallet!==title.wallet || config.wallets?.[wallet]!==title.parent || config.loanManagers?.[title.parent]!==wallet ||
          !wallets.matches(wallet,title.parent)) throw new LoanError('Use the current parent manager wallet.',403);
      const parent={club:title.parent,wallet,reference:title.reference};
      if (typeof signature!=='string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
          Buffer.from(signature,'base64').toString('base64')!==signature ||
          !ed25519.verify(Buffer.from(signature,'base64'),Buffer.from(recallMessage(terms,parent,expiresAt)),
            new PublicKey(wallet).toBytes(),{zip215:false})) throw new LoanError('Sign the current recall request.',403);
      return parent;
    }
    authorize(clock());
    if (pending.get(id)) return;
    const evidence=await verifiedLoanTitle(db,rpc,loadConfig(),terms.player,row.ownershipSlot);
    write(()=>{
      const now=clock(), parent=authorize(now);
      if (pending.get(id)) return;
      if (db.prepare('SELECT 1 FROM loan_recall_decisions WHERE agreement=? AND signature=?').get(id,signature))
        throw new LoanError('This signed recall request has already been settled.');
      if (parent.reference!==evidence.reference) throw new LoanError('The parent changed during recall verification.');
      if (incomingStatus(db,terms.borrower,now,true).status!=='banned')
        throw new LoanError('A recall requires recorded overdue borrower wages.');
      bindSale({...terms,ownershipReference:parent.reference,ownerWallet:wallet});
      db.prepare('INSERT INTO loan_recall_requests VALUES(?,?,?,?,?,?,?,?)')
        .run(id,now,parent.club,wallet,parent.reference,evidence.checkedSlot,expiresAt,signature);
    });
  }
  async function settle(id,payroll) {
    const row=get(id),terms=JSON.parse(row.terms),request=pending.get(id);
    if (!request || clock()>=row.endAt) return view(row,terms,clock());
    const checkpoint=cutoffs.get(id,request.signature);
    if (!checkpoint) throw new LoanError('Record the settlement cutoff before reconciling this recall.');
    const balance=await payroll.reconcileCutoff(terms.borrower,checkpoint);
    const title=await verifiedLoanTitle(db,rpc,loadConfig(),terms.player,Math.max(request.ownershipSlot,checkpoint.slot));
    return write(()=>{
      const now=clock(),current=get(id);
      if (now>=current.endAt || pending.get(id)?.signature!==request.signature) return view(current,terms,now);
      if (now<checkpoint.capturedAt || registeredTitle(db,terms.player)?.reference!==title.reference)
        throw new LoanError('The clock or parent title changed during settlement. Retry the recall.');
      const config=loadConfig();
      if (config.players?.[terms.mint]!==terms.player || terms.genesis!==config.genesis ||
          terms.bbMint!==config.bbMint || terms.sponsor!==config.sponsor) throw new LoanError('The loan market changed.');
      bindSale({...terms,ownershipReference:title.reference,ownerWallet:title.wallet});
      const arrears=balance().years.reduce((sum,year)=>sum+BigInt(year.arrears),0n);
      const authorized=title.reference===request.ownershipReference && title.wallet===request.wallet &&
        title.parent===request.parent && config.wallets?.[title.wallet]===title.parent &&
        config.loanManagers?.[title.parent]===title.wallet && wallets.matches(title.wallet,title.parent);
      const status=arrears===0n?'cancelled after repayment':authorized?'recall confirmed':'parent authority changed';
      db.prepare('INSERT INTO loan_recall_decisions VALUES(?,?,?,?,?,?,?)')
        .run(id,Buffer.from(request.signature,'base64').toString('base64'),JSON.stringify(request),status,now,String(arrears),checkpoint.slot);
      db.prepare('DELETE FROM loan_recall_requests WHERE agreement=? AND signature=?').run(id,request.signature);
      if (status==='recall confirmed') {
        db.prepare('UPDATE loan_agreements SET endAt=? WHERE id=?').run(now,id);
        registration.recall(id,now);
      }
      return {status,decidedAt:now,slot:checkpoint.slot};
    });
  }
  return {view,request,settle,captureCutoff:cutoffs.capture};
}
