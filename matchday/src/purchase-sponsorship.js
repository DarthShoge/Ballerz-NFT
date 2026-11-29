import { DatabaseSync } from 'node:sqlite';
import { chmodSync,closeSync,existsSync,mkdirSync,openSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { PublicKey, Transaction } from '@solana/web3.js';
import bs58 from 'bs58';
import { listingSponsorship } from './listing-sponsorship.js';

const filename=()=>process.env.BALLERZ_LISTING_DB || fileURLToPath(new URL('../data/listings.sqlite',import.meta.url));
const hasJournal=db=>db.prepare("SELECT 1 FROM sqlite_schema WHERE name='purchase_sponsorship' AND type='table'").get();

// Only the private operator can read signed bytes. No HTTP route exposes this journal.
export function recoverSponsoredPurchase(mint,operation) {
  if (!existsSync(filename())) return null;
  const db=new DatabaseSync(filename(),{readOnly:true});
  try {
    if (!hasJournal(db)) return null;
    const rows=db.prepare(`SELECT journal FROM purchase_sponsorship WHERE mint=? AND operation=?
      AND (pending=1 OR operation='first-transfer-v1')`).all(String(mint),operation);
    if (rows.length>1) throw Error('Ambiguous sponsor journal. Reconcile the purchase reference.');
    return rows[0]?.journal;
  } finally {db.close();}
}

export async function withPurchaseAllowance(rpc,trial,operation,accept,ledger) {
  const {listing}=trial;
  const purchase=Transaction.from(Buffer.from(trial.purchase,'base64'));
  const publication=Transaction.from(Buffer.from(trial.publication,'base64'));
  const ref=bs58.encode(purchase.signature),pub=bs58.encode(publication.signature),payer=String(listing.sponsor);
  const file=filename();
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  closeSync(openSync(file,'a',0o600));
  // Payroll approvals include an unpublished sponsor signature. SQLite
  // creates future sidecars with the database permissions on POSIX.
  if (process.platform!=='win32') {
    chmodSync(file,0o600);
    for (const suffix of ['-wal','-shm','-journal']) {
      try {chmodSync(file+suffix,0o600);} catch (error) {if (error.code!=='ENOENT') throw error;}
    }
  }
  const shared=ledger?.sponsorConnection?.(file);
  const db=shared ?? new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=5000');
    const genesis=await rpc.getGenesisHash();
    const cap=process.env.BALLERZ_LISTING_BUDGET_LAMPORTS;
    const {sponsor,bbMint,playerMint}=listing;
    const budget=await listingSponsorship(db,rpc,{sponsor,bbMint,playerMint,genesis},cap===undefined?undefined:Number(cap),{configure:false});
    const journal=JSON.stringify(trial);
    function existing() {
      const row=db.prepare('SELECT * FROM purchase_sponsorship WHERE purchase=?').get(ref);
      if (row && (row.publication!==pub || row.sponsor!==payer || !isDeepStrictEqual(JSON.parse(row.journal),JSON.parse(journal))))
        throw Error('The purchase differs from its reserved sponsor approval.');
      return row;
    }
    // Recovery never reprices expired messages or needs a fresh SOL allocation.
    if (existing()) return accept(()=>{});
    const costs=await budget.rates();
    const destinations=new Set(purchase.instructions.filter(ix=>ix.programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID))
      .map(ix=>ix.keys[1].pubkey.toBase58()));
    const publicationCost=await budget.price(publication,'list',costs);
    const purchaseCost=await budget.fee(purchase)+costs.cancelRent*destinations.size;
    const listingMint=String(await PublicKey.createWithSeed(listing.sponsor,'ballerz-transfer-winger-v1',TOKEN_PROGRAM_ID));
    if (!Number.isSafeInteger(purchaseCost) || !Number.isSafeInteger(purchaseCost+publicationCost)) throw Error('Invalid purchase allowance.');
    return accept(()=>{
      if (!shared) db.exec('BEGIN IMMEDIATE');
      try {
        if (!existing()) {
          const known=db.prepare('SELECT sponsor FROM listing_sponsor_charges WHERE sig=?').get(pub);
          if (known && known.sponsor!==payer) throw Error('Conflicting publication fee payer.');
          const hasListings=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='manager_listings'").get();
          let retained=0;
          if (hasListings) {
            const latest=db.prepare(`SELECT action FROM manager_listings WHERE mint=? AND
              (state='finalized' OR (action='list' AND state='pending')) ORDER BY id DESC LIMIT 1`).get(listingMint);
            if (latest?.action==='list') retained=costs.cancel;
            const pending=db.prepare("SELECT 1 FROM manager_listings WHERE mint=? AND state='pending'").get(listingMint);
            if (pending) throw Error('Reconcile the pending seller approval before sponsoring a purchase.');
          }
          const required=purchaseCost+(known?0:publicationCost);
          if (budget.capacity(costs).funds-retained<required) throw Error('The purchase sponsor budget is exhausted. Sponsored purchases are paused.');
          if (!known) budget.charge(pub,publicationCost);
          budget.charge(ref,purchaseCost);
          db.prepare('INSERT INTO purchase_sponsorship VALUES(?,?,?,?,?,?,1)').run(ref,pub,payer,String(listing.playerMint),operation,journal);
        }
        if (!shared) db.exec('COMMIT');
      } catch (error) {if (!shared) db.exec('ROLLBACK');throw error;}
    });
  } finally {if (!shared) db.close();}
}

export function finishPurchaseAllowance(signature) {
  if (!existsSync(filename())) return;
  const db=new DatabaseSync(filename());
  try {
    db.exec('PRAGMA busy_timeout=5000');
    if (hasJournal(db)) db.prepare('UPDATE purchase_sponsorship SET pending=0 WHERE purchase=?').run(signature);
  } finally {db.close();}
}
