import { PublicKey } from '@solana/web3.js';
import { ed25519 } from '@noble/curves/ed25519';
import { GAME_WEEK_MS } from './world-clock.js';
import { registeredTitle, verifiedLoanTitle } from './loan-review.js';
import { recallMessage } from '../public/loan-message.js';
import { incomingStatus } from './incoming-transfers.js';
import { LoanError } from './loan-agreements.js';

const requestLifetime = 120000;

export function loanRecalls(db,rpc,loadConfig,clock,wallets,write,get,bindSale) {
  db.exec(`CREATE TABLE IF NOT EXISTS loan_recall_requests (
    agreement TEXT PRIMARY KEY, requestedAt INTEGER NOT NULL, parent TEXT NOT NULL,
    wallet TEXT NOT NULL, ownershipReference TEXT NOT NULL, ownershipSlot INTEGER NOT NULL,
    expiresAt INTEGER NOT NULL, signature TEXT NOT NULL) STRICT`);
  const pending=db.prepare('SELECT requestedAt FROM loan_recall_requests WHERE agreement=?');
  function view(row,terms,now) {
    const earliest=terms.startAt+4*GAME_WEEK_MS;
    const request=pending.get(row.id);
    if (now>=terms.endAt) return {status:request?'closed at loan end':'ended'};
    if (request) return {status:'pending settlement',requestedAt:request.requestedAt};
    if (row.confirmedAt===null || now<earliest) return {status:'waiting for minimum term',earliest};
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
      if (terms.arrearsRecall!==true || row.confirmedAt===null || now<terms.startAt+4*GAME_WEEK_MS || now>=terms.endAt)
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
      if (parent.reference!==evidence.reference) throw new LoanError('The parent changed during recall verification.');
      if (incomingStatus(db,terms.borrower,now,true).status!=='banned')
        throw new LoanError('A recall requires recorded overdue borrower wages.');
      bindSale({...terms,ownershipReference:parent.reference,ownerWallet:wallet});
      db.prepare('INSERT INTO loan_recall_requests VALUES(?,?,?,?,?,?,?,?)')
        .run(id,now,parent.club,wallet,parent.reference,evidence.checkedSlot,expiresAt,signature);
    });
  }
  return {view,request};
}
