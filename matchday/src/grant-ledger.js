import { DatabaseSync } from 'node:sqlite';
import { existsSync, realpathSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { reviewedSportingTerms } from './buyer-review.js';
import { PublicKey,Transaction } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { grantSettlement, transferTerms, reserveFunding } from './player-transfer.js';
import { checkPurchasePayroll,purchasePayroll } from './incoming-transfers.js';
import { youthIntake,signingDisclosure } from './youth-credits.js';

// A payroll-backed sale can become ineligible between review and broadcast.
// Keep the fee sponsor's spendable signature in the private operator journal.
export function managerPurchase(encoded) {
  const tx=Transaction.from(Buffer.from(encoded,'base64'));
  tx.signatures[0].signature=null;
  return tx.serialize({requireAllSignatures:false}).toString('base64');
}

export function reservedPurchase(db,trial) {
  const row=db.prepare('SELECT journal FROM grant_sales WHERE mint=? AND revision=?')
    .get(String(trial.listing.playerMint),trial.listing.grant.revision);
  if (!row) throw Error('Missing reserved purchase approval.');
  const {purchase}=JSON.parse(row.journal);
  if (managerPurchase(purchase)!==trial.purchase) throw Error('The purchase differs from its manager approvals.');
  return purchase;
}

// Private operator inputs. Neither control groups nor the initial funded
// amount are accepted from a manager's listing or purchase request.
export function openGrantLedger(filename, {genesis, treasury, controlGroups, reviewHolds=[], wageBursaries=[], youthIntake: intakeConfig}) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS grant_market (id INTEGER PRIMARY KEY CHECK(id=1), genesis TEXT NOT NULL, treasury TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS grant_sporting_source (mint TEXT PRIMARY KEY, filename TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS purchase_grants (
      mint TEXT PRIMARY KEY, bb TEXT NOT NULL, sponsor TEXT NOT NULL, owner TEXT NOT NULL,
      funded INTEGER NOT NULL, claim INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS grant_sales (
      signature TEXT PRIMARY KEY, mint TEXT NOT NULL, revision INTEGER NOT NULL,
      journal TEXT NOT NULL, receipt TEXT, UNIQUE(mint,revision));`);
  db.prepare('INSERT OR IGNORE INTO grant_market VALUES(1,?,?)').run(genesis,treasury.toBase58());
  const market = db.prepare('SELECT * FROM grant_market').get();
  if (market.genesis!==genesis || market.treasury!==treasury.toBase58()) {
    db.close();
    throw new Error('Grant ledger belongs to a different network or treasury.');
  }
  const address = key => key.toBase58();
  const intake=youthIntake(db,filename,genesis,intakeConfig);
  const source=db.prepare('SELECT filename FROM grant_sporting_source WHERE mint=?');
  const get = mint => db.prepare('SELECT * FROM purchase_grants WHERE mint=?').get(address(mint));
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function clubRelationship(owner,buyer) {
    const held = reviewHolds.find(h=>h.clubs.includes(owner) && h.clubs.includes(address(buyer)));
    if (held) throw new Error('Sale held for operator review: '+held.reason+'. Appeal to the pilot operator.');
    const from = controlGroups.get(owner), to = controlGroups.get(address(buyer));
    if (typeof from!=='string' || !from.trim() || typeof to!=='string' || !to.trim())
      throw new Error('Club control requires operator review.');
    return from === to ? 'connected' : 'independent';
  }
  function quote(terms,buyer) {
    const {bbMint,playerMint,sponsor,seller}=terms;
    let {price,wages}=terms;
    const row = get(playerMint);
    if (!row || row.bb !== address(bbMint) || row.sponsor !== address(sponsor) || row.owner !== address(seller))
      throw new Error('No matching grant record for this title, currency and seller.');
    checkPurchasePayroll(db,{bbMint,sponsor},buyer);
    if (buyer.equals(seller) || buyer.equals(sponsor) || [buyer,seller,sponsor].some(key=>key.equals(treasury)))
      throw new Error('Separate club, payroll and grant treasury accounts are required.');
    const relationship=clubRelationship(row.owner,buyer);
    const signing=intake.review(terms,buyer,row.revision,relationship);
    if (signing) ({price,wages}=signing);
    const grant = {revision:row.revision,claim:row.claim,relationship,
      treasury:address(treasury),buyer:address(buyer)};
    if(signing?.credit?.hold)grant.intakeHold=signing.credit.hold;
    const reserved=db.prepare("SELECT 1 FROM grant_sales WHERE json_extract(journal,'$.listing.grant.wageBursary.owner') IN (?,?) LIMIT 1");
    if (reserved.get(grant.buyer,row.owner) || wageBursaries.some(a=>a.owner===grant.buyer || a.owner===row.owner))
      throw Error('Restricted wage bursary accounts cannot trade players.');
    const awards=wageBursaries.filter(a=>a.playerMint===row.mint && a.buyer===grant.buyer && a.revision===row.revision);
    if (awards.length) {
      const [{owner,bb}]=awards;
      const used=db.prepare(`SELECT 1 FROM grant_sales WHERE json_extract(journal,'$.buyer')=?
        OR json_extract(journal,'$.listing.seller')=? OR (json_extract(journal,'$.listing.grant.wageBursary.owner')=?
        AND json_extract(journal,'$.buyer')<>?) LIMIT 1`).get(owner,owner,owner,grant.buyer);
      if (awards.length!==1 || used || controlGroups.has(owner) || wageBursaries.some(a=>a.owner===owner && a.buyer!==grant.buyer))
        throw Error('Conflicting restricted wage bursary assignment.');
      grant.wageBursary={owner,bb};
      reserveFunding({grant,sponsor,seller,bbMint,playerMint,wages},buyer);
    }
    const file=source.get(row.mint)?.filename;
    const sporting=file && reviewedSportingTerms(file,{playerMint,bbMint,sponsor,seller,relationship},buyer,genesis);
    return {...sporting,playerMint:row.mint,bbMint:row.bb,sponsor:row.sponsor,seller:row.owner,originalPurchaseGrant:row.funded,
      ...transferTerms({price,wages}),...(grant.wageBursary && {buyerDebitBB:price+wages-grant.wageBursary.bb}),
      ...(signing?.credit && {youthCredit:signing.credit,disclosures:signingDisclosure(signing.credit,sporting?.disclosures)}),
      grant,...grantSettlement(price,row.claim,relationship)};
  }
  return {
    async assertNetwork(rpc) {
      if (await rpc.getGenesisHash()!==genesis) throw new Error('Unexpected grant settlement network.');
    },
    // Called once by the trusted funding operator. A duplicate allocation
    // fails even after resale, so replay cannot replenish a spent claim.
    async register(terms,claim) {
      const {playerMint,bbMint,sponsor,seller}=terms;
      if (!Number.isSafeInteger(claim) || claim<0) throw new Error('Invalid initial purchase grant.');
      if (playerMint.equals(await PublicKey.createWithSeed(sponsor,'ballerz-transfer-winger-v1',TOKEN_PROGRAM_ID)))
        throw new Error('The original unencumbered trial winger is reserved for legacy settlements.');
      atomic(()=>{
        db.prepare('INSERT INTO purchase_grants(mint,bb,sponsor,owner,funded,claim) VALUES(?,?,?,?,?,?)')
          .run(address(playerMint),address(bbMint),address(sponsor),address(seller),claim,claim);
        if (terms.intake) {
          intake.bind(terms,terms.intake);
          if(claim && db.prepare('SELECT 1 FROM ranked_youth_slots WHERE mint=?').get(address(playerMint)))
            throw Error('A ranked signing cannot include a starter grant.');
        }
        else intake.guardStandalone(terms);
      });
    },
    quote,
    youthCredits:intake.credits,
    requiresPayroll:listing=>Boolean(purchasePayroll(db,listing) || intake.firstPlace(listing,listing.grant?.revision)),
    reservedPurchase:trial=>reservedPurchase(db,trial),
    checkBuyer(listing,buyer) {
      checkPurchasePayroll(db,listing,buyer);
      const place=intake.firstPlace(listing,listing.grant?.revision);
      if (place) {
        if (clubRelationship(String(listing.seller),buyer)!=='independent') throw Error('Independent intake manager required.');
        intake.checkBeforeSend(listing,buyer,place);
      }
    },
    sponsorConnection(file) {
      return filename!==':memory:' && existsSync(file) && realpathSync(filename)===realpathSync(file) ? db : null;
    },
    reserved:signature=>!!db.prepare('SELECT 1 FROM grant_sales WHERE signature=?').get(signature),
    pending(mint) {
      return db.prepare('SELECT signature,journal FROM grant_sales WHERE mint=? AND receipt IS NULL').get(address(mint));
    },
    reserve(trial,signature,authorize) {
      return atomic(()=>{
        const existing = db.prepare('SELECT journal,receipt FROM grant_sales WHERE signature=?').get(signature);
        const journal = JSON.stringify(trial);
        if (existing) {
          if (!isDeepStrictEqual(JSON.parse(existing.journal),JSON.parse(journal))) throw new Error('Conflicting transfer journal.');
          return existing.receipt ? JSON.parse(existing.receipt) : null;
        }
        const {grant,disclosures,sportingReview,youthCredit,price,wages} = quote(trial.listing,trial.buyer);
        if (trial.listing.price!==price || trial.listing.wages!==wages || !isDeepStrictEqual(trial.youthCredit,youthCredit))
          throw Error('The youth signing terms changed. Review again.');
        if (Boolean(trial.payrollApproval)!==this.requiresPayroll(trial.listing))
          throw Error('Transfer payroll changed. Review the purchase again.');
        if (disclosures!==trial.listing.disclosures || !isDeepStrictEqual(sportingReview,trial.sportingReview))
          throw new Error('The buyer sporting review changed. Review the sale again.');
        if (!isDeepStrictEqual(trial.listing.grant,grant))
          throw new Error('Grant or club control changed. Review the sale again.');
        if (this.pending(trial.listing.playerMint)) throw new Error('Reconcile the pending grant sale first.');
        db.prepare('INSERT INTO grant_sales(signature,mint,revision,journal) VALUES(?,?,?,?)')
          .run(signature,address(trial.listing.playerMint),grant.revision,journal);
        if (youthCredit) db.prepare('INSERT INTO youth_credit_uses(retiredMint,prospect,signature) VALUES(?,?,?)')
          .run(youthCredit.mint,address(trial.listing.playerMint),signature);
        if (!authorize) throw Error('A new sale requires its sponsor allowance.');
        authorize();
        return null;
      });
    },
    finalize(receipt, buyer) {
      return atomic(()=>{
        const row = db.prepare('SELECT * FROM grant_sales WHERE signature=?').get(receipt.signature);
        if (!row) throw new Error('Missing grant sale reservation.');
        if (row.receipt) return JSON.parse(row.receipt);
        const changed = db.prepare('UPDATE purchase_grants SET claim=?,owner=?,revision=revision+1 WHERE mint=? AND revision=?')
          .run(receipt.grant.carried,address(buyer),row.mint,row.revision);
        if (!changed.changes) throw new Error('Grant revision changed before finality.');
        if (db.prepare('SELECT 1 FROM youth_credit_uses WHERE signature=?').get(row.signature))
          receipt={...receipt,youthCredit:JSON.parse(row.journal).youthCredit};
        db.prepare('UPDATE grant_sales SET receipt=? WHERE signature=?').run(JSON.stringify(receipt),receipt.signature);
        return receipt;
      });
    },
    release(signature) {
      db.prepare('DELETE FROM grant_sales WHERE signature=? AND receipt IS NULL').run(signature);
    },
    close() { db.close(); }
  };
}
