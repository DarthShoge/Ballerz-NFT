import { wageObservations } from './wage-observations.js';
import { GAME_YEAR_MS } from './world-clock.js';

const denominator = BigInt(GAME_YEAR_MS) * 10000n;

// Only one agreement charges a player's wage at any instant. If a replacement
// loan ends sooner, its parent still covers the rest of the original wage term.
export const wagePeriods=`SELECT periods.*,min(coveredUntil,coalesce(nextStart,coveredUntil)) AS wageEnd
  FROM (SELECT a.*,lead(startAt) OVER (PARTITION BY mint ORDER BY startAt) AS nextStart,
    max(coalesce(json_extract(terms,'$.endAt'),endAt)) OVER (PARTITION BY mint ORDER BY startAt
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS coveredUntil
    FROM loan_agreements a WHERE confirmedAt IS NOT NULL) periods`;

// Attribute the signed term only. The original owner's verified sale anchors the
// ownership history. A late-indexed resale takes effect at its finalized block time.
export function accrueLoanWages(terms, through, rates, sales) {
  const amounts = new Map();
  let owner = terms.parent;
  let saleIndex = 0;
  let cursor = terms.startAt;
  function credit(club, annualBB, elapsed, bps) {
    const units = BigInt(annualBB) * BigInt(elapsed) * BigInt(bps);
    amounts.set(club, (amounts.get(club) ?? 0n) + units);
  }
  for (const rate of rates) {
    if (cursor >= through) break;
    if (rate.startAt > cursor) return null;
    const until = Math.min(through, rate.startAt + GAME_YEAR_MS);
    while (cursor < until) {
      const sale = sales[saleIndex];
      if (sale && sale.effectiveAt <= cursor) {
        owner = sale.buyer;
        saleIndex++;
        continue;
      }
      const returned=terms.recalledAt!==undefined && cursor>=terms.recalledAt;
      const next = Math.min(until, sale?.effectiveAt ?? until,returned?until:(terms.recalledAt??until));
      credit(terms.borrower, rate.annualBB, next - cursor, returned?0:terms.borrowerWageBps);
      credit(owner, rate.annualBB, next - cursor, returned?10000:terms.parentWageBps);
      cursor = next;
    }
  }
  if (cursor < through) return null;
  return [...amounts].map(([club, units]) => ({
    club, wholeBB: String(units / denominator), remainder: String(units % denominator)
  }));
}

export function loanWages(db,clock=Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS player_wage_rates (
    mint TEXT NOT NULL, year INTEGER NOT NULL, startAt INTEGER NOT NULL,
    annualBB INTEGER NOT NULL CHECK(annualBB >= 0), PRIMARY KEY(mint,year)) STRICT;`);
  const ratesDuring = db.prepare(`SELECT year,startAt,annualBB FROM player_wage_rates
    WHERE mint=? AND startAt>? AND startAt<? ORDER BY year`);
  const salesSince = db.prepare(`SELECT s.effectiveAt,s.buyer FROM sporting_sales s JOIN sporting_sales anchor
    ON anchor.reference=? AND anchor.player=s.player WHERE s.status='finalized'
    AND (s.slot,s.position)>(anchor.slot,anchor.position) ORDER BY s.slot,s.position`);
  function publish(config,input) {
    return wageObservations(db,()=>config,clock).lock(input);
  }
  function report(terms, confirmed, now) {
    const rates = ratesDuring.all(terms.mint,terms.startAt-GAME_YEAR_MS,terms.endAt);
    const through = Math.min(Math.max(now,terms.startAt),terms.endAt);
    const clubs = confirmed ? accrueLoanWages(terms,through,rates,salesSince.all(terms.ownershipReference)) : [];
    return {rates, through:confirmed ? through : null, clubs, denominator:String(denominator)};
  }
  return {publish,report};
}
