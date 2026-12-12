import { randomUUID } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import { ed25519 } from '@noble/curves/ed25519';
import { inboxMessage } from '../public/inbox-message.js';
import { LoanError } from './loan-agreements.js';
import { clubs } from './football.js';
import {registeredTitle} from './loan-review.js';
import {playingTargetsV1 as roleTargets} from '../public/development-promise.js';

export function walletProof(message,clock=Date.now) {
  const pending=new Map();
  function challenge(wallet,origin,retain=true,scope) {
    let valid=false;
    if (typeof wallet==='string' && wallet.length<=44) {
      try { valid=new PublicKey(wallet).toBase58()===wallet && PublicKey.isOnCurve(wallet); } catch { /* invalid address */ }
    }
    if (!valid)
      throw new LoanError('Choose a valid manager wallet.',400);
    const now=clock();
    const ticket={nonce:randomUUID(),expiresAt:now+120000,...(scope===undefined?{}:{scope})};
    if (!retain) return ticket;
    for (const [id,item] of pending) {
      if (item.expiresAt<=now) pending.delete(id);
      else if (item.wallet===wallet && item.origin===origin && item.scope===scope)
        return {...ticket,nonce:item.nonce,expiresAt:item.expiresAt};
    }
    if (pending.size>=512) throw new LoanError('The loan inbox is busy. Try again shortly.',429);
    pending.set(ticket.nonce,{...ticket,wallet,origin});
    return ticket;
  }
  function verify({wallet,nonce,signature},origin) {
    const ticket=pending.get(nonce);
    if (!ticket || ticket.origin!==origin || ticket.wallet!==wallet || ticket.expiresAt<=clock() ||
      typeof signature!=='string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
      !ed25519.verify(Buffer.from(signature,'base64'),Buffer.from(message(origin,wallet,ticket)),
        new PublicKey(wallet).toBytes(),{zip215:false})) throw new LoanError('Verify this wallet again.',403);
    pending.delete(nonce);
    return ticket.scope;
  }
  return {challenge,verify};
}

export function loanInbox(db,clock=Date.now,loadConfig=()=>({})) {
  const proof=walletProof(inboxMessage,clock);
  db.exec(`CREATE INDEX IF NOT EXISTS parent_inbox ON loan_agreements(json_extract(terms,'$.ownerWallet'));
    CREATE INDEX IF NOT EXISTS borrower_inbox ON loan_agreements(json_extract(terms,'$.borrowerWallet'));`);
  const agreements=db.prepare(`WITH inbox AS (
    SELECT a.*,s.buyer AS currentParent,json_extract(s.terms,'$.buyer') AS currentWallet
    FROM loan_agreements a LEFT JOIN sporting_sales s ON a.confirmedAt IS NOT NULL AND a.endAt>?
      AND json_extract(a.terms,'$.arrearsRecall')=1 AND s.reference=(
        SELECT reference FROM sporting_sales WHERE player=json_extract(a.terms,'$.player') AND status='finalized'
        ORDER BY slot DESC,position DESC LIMIT 1)
    WHERE a.superseded=0)
    SELECT id,terms,startAt,endAt,confirmedAt,currentParent,currentWallet,parentSignature IS NOT NULL AS parentApproved,
      borrowerSignature IS NOT NULL AS borrowerApproved FROM inbox WHERE currentWallet=? OR
      json_extract(terms,'$.ownerWallet')=? OR json_extract(terms,'$.borrowerWallet')=? ORDER BY startAt DESC`);
  function list(input,origin) {
    proof.verify(input,origin);
    const {wallet}=input;
    const now=clock();
    const config=loadConfig();
    return agreements.all(now,wallet,wallet,wallet).flatMap(row=>{
      const terms=JSON.parse(row.terms);
      if (wallet!==terms.ownerWallet && wallet!==terms.borrowerWallet &&
          (config.wallets?.[wallet]!==row.currentParent || config.loanManagers?.[row.currentParent]!==wallet)) return [];
      const parent=terms.ownerWallet===wallet || (row.currentWallet===wallet && terms.borrowerWallet!==wallet);
      const player=clubs.flatMap(club=>club.squad).find(player=>player.id===terms.player);
      const clubName=id=>clubs.find(club=>club.id===id)?.name ?? id;
      let status='Awaiting your approval';
      if (row.confirmedAt!==null) status=now<row.startAt?'Scheduled':now<row.endAt?'Active':'Ended';
      else if (now>=row.startAt) status='Expired';
      else if (parent?row.parentApproved:row.borrowerApproved) status='Awaiting the other manager';
      let promised;
      const side=wallet===terms.ownerWallet?terms.parent:wallet===terms.borrowerWallet?terms.borrower:null;
      const commitment=terms.playingTimePromise ?? terms.developmentPromise;
      if (commitment && side && now<row.startAt && config.loanManagers?.[side]===wallet &&
          config.wallets?.[wallet]===side && config.genesis===terms.genesis && config.bbMint===terms.bbMint &&
          config.sponsor===terms.sponsor && config.players?.[terms.mint]===terms.player &&
          registeredTitle(db,terms.player)?.reference===terms.ownershipReference) {
        const saved=db.prepare(`SELECT terms,recordedAt FROM signed_development_promises WHERE id=? AND mint=? AND
          (reference=? OR EXISTS(SELECT 1 FROM role_spells WHERE root=? AND reference=?))`)
          .get(commitment,terms.mint,terms.ownershipReference,commitment,terms.ownershipReference);
        if (saved) {
          const {role,skill,startWeek,endWeek}=JSON.parse(saved.terms);
          promised=role?{id:commitment,role,target:roleTargets[role],acceptedAt:saved.recordedAt}:
            {id:commitment,skill,startWeek,endWeek};
        }
      }
      const plan=promised && terms.rolePlan && db.prepare('SELECT plan FROM role_loan_plans WHERE id=?').get(row.id);
      return {id:row.id,player:player?.name ?? terms.player,from:clubName(row.currentParent??terms.parent),to:clubName(terms.borrower),
        ...(plan && {rolePlan:JSON.parse(plan.plan),planReference:terms.rolePlan}),
        ...(promised && (promised.role?{playingTimePromise:promised}:{developmentPromise:promised})),
        role:row.currentWallet && row.currentWallet!==wallet && terms.ownerWallet===wallet?'Original parent club':
          parent?'Parent club':'Borrowing club',startAt:row.startAt,status};
    });
  }
  return {challenge:proof.challenge,list};
}
