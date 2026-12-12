import {createHash} from 'node:crypto';
import {playingTimeProgress} from './playing-time-progress.js';

const authority=(kind,id)=>createHash('sha256').update(JSON.stringify([kind,id])).digest('hex');

export function developmentPromises(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS signed_development_promises(
    id TEXT PRIMARY KEY, mint TEXT NOT NULL, reference TEXT NOT NULL, terms TEXT NOT NULL,
    origin TEXT NOT NULL, signature TEXT NOT NULL, recordedAt INTEGER NOT NULL, checkedSlot INTEGER NOT NULL,
    UNIQUE(mint,reference)) STRICT;
    CREATE INDEX IF NOT EXISTS loan_development_promise ON loan_agreements(json_extract(terms,'$.developmentPromise'))
      WHERE confirmedAt IS NOT NULL;`);
  const find=db.prepare('SELECT * FROM signed_development_promises WHERE mint=? AND reference=?');
  function binding(terms) {
    const row=find.get(terms.mint,terms.ownershipReference);
    if (!row) return;
    const p=JSON.parse(row.terms);
    if (p.wallet===terms.ownerWallet && p.club===terms.parent && p.player===terms.player && p.genesis===terms.genesis &&
        p.sponsor===terms.sponsor && p.bbMint===terms.bbMint)
      return p.role ? {playingTimePromise:row.id} : {developmentPromise:row.id};
  }
  function progress(row,now) {
    const p=JSON.parse(row.terms);
    if (p.role) return playingTimeProgress(db,row,p,now);
    const authorities=[authority('title',p.reference),...db.prepare(`SELECT id FROM loan_agreements
      WHERE confirmedAt IS NOT NULL AND mint=? AND json_extract(terms,'$.developmentPromise')=?`).all(p.mint,row.id)
      .map(a=>authority('loan',a.id))];
    const count=db.prepare(`SELECT count(DISTINCT week) AS weeks FROM focused_sessions WHERE
      mint=? AND player=? AND skill=? AND status='completed' AND week>=? AND week<? AND
      week<=? AND authority IN (SELECT value FROM json_each(?))`);
    function window(startWeek,endWeek) {
      const weeks=count.get(p.mint,p.player,p.skill,startWeek,endWeek,now,JSON.stringify(authorities)).weeks;
      return {startWeek,endWeek,creditedWeeks:weeks,remainingWeeks:Math.max(0,4-weeks)};
    }
    const first=window(p.startWeek,p.endWeek);
    return {id:row.id,skill:p.skill,...first,...(now>=p.endWeek && first.remainingWeeks>0 &&
      {remedy:window(p.endWeek,p.endWeek+(p.endWeek-p.startWeek))})};
  }
  return {find:(mint,reference)=>find.get(mint,reference),binding,progress,save(p,origin,signature,now,slot) {
    const id=createHash('sha256').update(Buffer.from(signature,'base64')).digest('hex');
    db.prepare('INSERT INTO signed_development_promises VALUES(?,?,?,?,?,?,?,?)')
      .run(id,p.mint,p.reference,JSON.stringify(p),origin,signature,now,slot);
    return id;
  }};
}
