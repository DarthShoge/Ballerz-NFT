import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { GAME_YEAR_MS } from './world-clock.js';
import { transferTerms } from './player-transfer.js';
import { incomingStatus, requireIncoming } from './incoming-transfers.js';
import { clubs } from './football.js';
import { clubWallets } from './club-wallets.js';

export function youthDiscount(fee) {
  transferTerms({price:fee,wages:0});
  return Math.min(100000,Math.floor(fee/4));
}

// One authoritative retirement register and sale journal per pilot market.
// Only a checked reservation can spend a credit. Historical transfer journal
// extensions were not signed youth terms and cannot establish a claim.
export function youthIntake(db, filename, genesis, config) {
  db.exec(`CREATE TABLE IF NOT EXISTS treasury_youth_places(
    mint TEXT PRIMARY KEY,club TEXT NOT NULL,fee INTEGER NOT NULL,wages INTEGER NOT NULL,
    opensAt INTEGER NOT NULL,closesAt INTEGER NOT NULL,register TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS youth_credit_uses(retiredMint TEXT PRIMARY KEY,prospect TEXT UNIQUE NOT NULL,
      signature TEXT UNIQUE NOT NULL REFERENCES grant_sales(signature) ON DELETE CASCADE) STRICT;`);
  function source() {
    if (!config?.sporting || !config.treasuryWallet) throw Error('Configure the private youth intake market.');
    return realpathSync(config.sporting);
  }
  function bind(terms,place) {
    const file=source();
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='intake_supply_register'").get() &&
        !db.prepare('SELECT 1 FROM intake_supply_register WHERE register=? AND treasury=?').get(file,String(terms.seller)))
      throw Error('The intake signing must use the published supply register and treasury.');
    if (String(terms.seller)!==config.treasuryWallet || !clubs.some(c=>c.id===place.club) ||
        !Number.isSafeInteger(place.opensAt) || !Number.isSafeInteger(place.closesAt) ||
        place.opensAt<0 || place.closesAt<=place.opensAt) throw Error('Invalid treasury youth allocation.');
    transferTerms({price:place.fee,wages:place.wages});
    const sport=new DatabaseSync(file);
    try {
      sport.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
      // Fail before pinning if the configured file has not been migrated.
      sport.prepare('SELECT mint FROM regular_youth_credits LIMIT 0').all();
      if (sport.prepare("SELECT 1 FROM sqlite_schema WHERE name='intake_supply_market'").get()) {
        const supply=sport.prepare('SELECT ledger,genesis,treasury FROM intake_supply_market WHERE id=1').get();
        if (supply && (supply.ledger!==realpathSync(filename) || supply.genesis!==genesis || supply.treasury!==String(terms.seller)))
          throw Error('The intake signing must use the published supply market.');
      }
      if (sport.prepare('SELECT 1 FROM sporting_players WHERE genesis<>? OR bb<>? OR sponsor<>? LIMIT 1')
        .get(genesis,String(terms.bbMint),String(terms.sponsor))) throw Error('The sporting register belongs to a different market.');
      sport.exec(`CREATE TABLE IF NOT EXISTS youth_credit_market(id INTEGER PRIMARY KEY CHECK(id=1),
        ledger TEXT NOT NULL,genesis TEXT NOT NULL,bb TEXT NOT NULL,sponsor TEXT NOT NULL,treasury TEXT NOT NULL) STRICT`);
      sport.prepare('INSERT OR IGNORE INTO youth_credit_market VALUES(1,?,?,?,?,?)')
        .run(realpathSync(filename),genesis,String(terms.bbMint),String(terms.sponsor),config.treasuryWallet);
      checkMarket(sport,terms);
      sport.exec('COMMIT');
    } finally {sport.close();}
    db.prepare('INSERT INTO treasury_youth_places VALUES(?,?,?,?,?,?,?)')
      .run(String(terms.playerMint),place.club,place.fee,place.wages,place.opensAt,place.closesAt,file);
  }
  function checkMarket(sport,terms) {
    const market=sport.prepare('SELECT * FROM youth_credit_market WHERE id=1').get();
    if (market?.ledger!==realpathSync(filename) || market.genesis!==genesis || market.bb!==String(terms.bbMint) ||
        market.sponsor!==String(terms.sponsor) || market.treasury!==String(terms.seller))
      throw Error('Youth credit market or settlement journal changed.');
  }
  function checkClub(sport,club,buyer) {
    if (!config || config.managers?.[club]!==String(buyer) ||
        Object.values(config.managers).filter(w=>w===String(buyer)).length!==1 ||
        !clubWallets(sport).matches(String(buyer),club))
      throw Error('The allocated independent club manager must approve this signing.');
    requireIncoming(incomingStatus(sport,club,Date.now()));
  }
  function firstPlace(terms,revision) {
    return revision===0 && db.prepare('SELECT * FROM treasury_youth_places WHERE mint=?').get(String(terms.playerMint));
  }
  function credits(club) {
    if (!clubs.some(c=>c.id===club)) throw Error('Choose a registered club.');
    const sport=new DatabaseSync(source(),{readOnly:true});
    try {
      const pinned=sport.prepare("SELECT 1 FROM sqlite_schema WHERE name='youth_credit_market'").get();
      if (pinned && sport.prepare('SELECT ledger FROM youth_credit_market WHERE id=1').get()?.ledger!==realpathSync(filename))
        throw Error('Read the authoritative youth credit settlement journal.');
      const issued=sport.prepare('SELECT mint,earnedYear FROM regular_youth_credits WHERE club=? AND genesis=? ORDER BY earnedYear,mint').all(club,genesis);
      const use=db.prepare('SELECT receipt FROM youth_credit_uses JOIN grant_sales USING(signature) WHERE retiredMint=?');
      return issued.map(credit=>{
        const row=use.get(credit.mint);
        if (!row) return {...credit,status:'available'};
        if (!row.receipt) return {...credit,status:'reserved'};
        const receipt=JSON.parse(row.receipt);
        return {...credit,status:'redeemed',discountBB:receipt.youthCredit.discountBB,reference:receipt.signature};
      });
    } finally {sport.close();}
  }
  function checkBeforeSend(terms,buyer,place) {
    if (source()!==place.register || config.treasuryWallet!==String(terms.seller))
      throw Error('The configured intake register or treasury wallet changed.');
    const sport=new DatabaseSync(place.register,{readOnly:true});
    try {checkMarket(sport,terms);checkClub(sport,place.club,buyer);} finally {sport.close();}
  }
  function review(terms,buyer,revision,relationship) {
    const place=firstPlace(terms,revision);
    if (!place) {
      if (terms.creditMint!==undefined) throw Error('A credit requires an allocated treasury youth signing.');
      return null;
    }
    if (source()!==place.register || String(terms.seller)!==config.treasuryWallet || relationship!=='independent')
      throw Error('The allocated independent club manager must approve this signing.');
    const now=Date.now();
    if (now<place.opensAt || now>=place.closesAt) throw Error('The scheduled youth intake is closed.');
    const sport=new DatabaseSync(place.register,{readOnly:true});
    try {
      checkMarket(sport,terms);
      checkClub(sport,place.club,buyer);
      let credit=null;
      if (terms.creditMint!==undefined) {
        const earned=sport.prepare(`SELECT c.mint,c.club,c.earnedYear FROM regular_youth_credits c JOIN world_clock w ON w.id=1
          WHERE c.mint=? AND c.club=? AND c.genesis=? AND c.bb=? AND c.sponsor=? AND w.start_at+c.earnedYear*?<=?`)
          .get(terms.creditMint,place.club,genesis,String(terms.bbMint),String(terms.sponsor),GAME_YEAR_MS,place.opensAt);
        const discountBB=youthDiscount(place.fee);
        if (!earned || !discountBB) throw Error('No eligible regular credit for this intake.');
        if (db.prepare('SELECT 1 FROM youth_credit_uses WHERE retiredMint=?').get(earned.mint))
          throw Error('The youth credit is already reserved or redeemed.');
        credit={...earned,publishedFee:place.fee,discountBB};
      }
      return {credit,price:place.fee-(credit?.discountBB ?? 0),wages:place.wages};
    } finally {sport.close();}
  }
  return {bind,review,credits,checkBeforeSend,firstPlace};
}

export function signingDisclosure(credit,sportingDigest) {
  return createHash('sha256').update(JSON.stringify(['ballerz-regular-youth-v1',credit,sportingDigest ?? null])).digest('hex');
}
