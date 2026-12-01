import { GAME_WEEK_MS, GAME_YEAR_MS } from './world-clock.js';

export const eliteRule='elite-service-750-v1';

// The caller supplies one verified reading per week, limited to the final club spell.
export function eliteYears(readings) {
  const counts=new Map();
  for (const {week,ability} of readings) {
    if (ability<750) continue;
    const year=1+Math.floor((week-1)/52);
    counts.set(year,(counts.get(year) ?? 0)+1);
  }
  return [...counts].filter(([,weeks])=>weeks>=26).sort(([a],[b])=>a-b)
    .map(([year,weeks])=>({year,weeks}));
}

export function eliteSuccession(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS intake_elite_offers(
    claim TEXT NOT NULL, opensAt INTEGER NOT NULL, club TEXT NOT NULL, openingWallet TEXT,
    seasons TEXT NOT NULL, skipped INTEGER NOT NULL DEFAULT 0 CHECK(skipped IN (0,1)),
    PRIMARY KEY(opensAt,claim)) STRICT;
    CREATE INDEX IF NOT EXISTS intake_elite_skips ON intake_elite_offers(claim) WHERE skipped=1;`);
  const expired=claim=>db.prepare('SELECT count(*) AS n FROM intake_elite_offers WHERE claim=? AND skipped=1').get(claim).n>=3;
  function snapshot(pool,throughYear,publishedAt,eligibleWallet) {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='wage_weekly_ability'").get()) return;
    const receipts=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='wage_sample_sources'").get();
    const samples=receipts ? `SELECT w.week,w.ability,COALESCE(s.sampledAt,w.recordedAt) AS at FROM wage_weekly_ability w
      LEFT JOIN wage_sample_sources s USING(mint,week) WHERE w.mint=? AND w.recordedAt<=?
      AND (s.mint IS NULL OR (s.sourceAt<=s.sampledAt AND s.sampledAt<=w.recordedAt))` :
      'SELECT week,ability,recordedAt AS at FROM wage_weekly_ability WHERE mint=? AND recordedAt<=?';
    const reading=db.prepare(samples);
    const epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get().start_at;
    const sales=db.prepare(`SELECT s.buyer,s.effectiveAt,s.observedAt FROM sporting_sales s JOIN sporting_players p USING(player)
      WHERE p.mint=? AND s.status='finalized' AND s.effectiveAt<? ORDER BY s.slot DESC,s.position DESC`);
    const away=db.prepare(`SELECT l.startAt,l.endAt FROM sporting_loans l JOIN sporting_players p USING(player)
      WHERE p.mint=? AND l.borrower<>? AND l.startAt<? AND l.endAt>?`);
    const credits=db.prepare(`SELECT c.mint,c.club,c.earnedYear FROM regular_youth_credits c
      WHERE c.genesis=? AND c.earnedYear<=? AND NOT EXISTS(SELECT 1 FROM intake_draw_awards WHERE claim=c.mint)
      AND NOT EXISTS(SELECT 1 FROM sales.youth_credit_uses WHERE retiredMint=c.mint)`).all(pool.genesis,throughYear);
    const offer=db.prepare('INSERT INTO intake_elite_offers(claim,opensAt,club,openingWallet,seasons) VALUES(?,?,?,?,?)');
    for (const c of credits) {
      if (!pool.clubOrder.includes(c.club) || expired(c.mint)) continue;
      const cutoff=epoch+c.earnedYear*GAME_YEAR_MS;
      const history=sales.all(c.mint,cutoff);
      let first;
      for (const sale of history) {
        if (sale.buyer!==c.club) break;
        first=sale;
      }
      if (!first || !Number.isSafeInteger(first.observedAt)) continue;
      const since=Math.max(first.effectiveAt,first.observedAt,epoch);
      const loans=away.all(c.mint,c.club,cutoff,since);
      const weeks=reading.all(c.mint,publishedAt).filter(({at,week})=>at>=since && at<cutoff &&
        week===1+Math.floor((at-epoch)/GAME_WEEK_MS) && !loans.some(l=>l.startAt<=at && at<l.endAt));
      const seasons=eliteYears(weeks);
      if (seasons.length>=2) offer.run(c.mint,pool.opensAt,c.club,eligibleWallet(c.club),JSON.stringify(seasons));
    }
  }
  function available(opensAt,claim,club) {
    return !expired(claim) && Boolean(db.prepare('SELECT 1 FROM intake_elite_offers WHERE opensAt=? AND claim=? AND club=?').get(opensAt,claim,club));
  }
  function close(pool,eligibleWallet,availableProspects) {
    if (!availableProspects) return;
    // An accepted, nonempty funded list protects the claim even if a later
    // administrative change prevents the award. An explicit withdrawal is unfunded.
    const unfunded=db.prepare(`SELECT o.* FROM intake_elite_offers o LEFT JOIN intake_rankings r USING(opensAt,claim)
      WHERE o.opensAt=? AND o.openingWallet IS NOT NULL AND (r.claim IS NULL OR r.choices='[]')
      AND NOT EXISTS(SELECT 1 FROM intake_rankings prior JOIN intake_draws d USING(opensAt)
        WHERE prior.claim=o.claim AND prior.opensAt<o.opensAt AND prior.choices<>'[]'
        AND (d.result IS NULL OR json_extract(d.result,'$.allocatedAt')>=?))
      AND NOT EXISTS(SELECT 1 FROM intake_draw_awards a WHERE a.claim=o.claim)
      AND NOT EXISTS(SELECT 1 FROM sales.youth_credit_uses u WHERE u.retiredMint=o.claim)`).all(pool.opensAt,pool.closesAt);
    const mark=db.prepare('UPDATE intake_elite_offers SET skipped=1 WHERE opensAt=? AND claim=?');
    for (const o of unfunded) {
      if (!expired(o.claim) && eligibleWallet(o.club)===o.openingWallet) mark.run(pool.opensAt,o.claim);
    }
  }
  function offers(opensAt) {
    return db.prepare(`SELECT o.claim,o.club,o.seasons,o.skipped,
      (SELECT COUNT(*) FROM intake_elite_offers p WHERE p.claim=o.claim AND p.opensAt<=o.opensAt AND p.skipped=1) AS skipsThroughDraw
      FROM intake_elite_offers o WHERE o.opensAt=? ORDER BY o.club,o.claim`).all(opensAt)
      .map(row=>({...row,seasons:JSON.parse(row.seasons),skipped:Boolean(row.skipped)}));
  }
  return {snapshot,available,close,offers};
}
