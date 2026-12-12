import {createHash} from 'node:crypto';
import {playingTimeProgress} from './playing-time-progress.js';
import {initRoleEvidence,rulings,trainingWindows} from './role-evidence.js';

const authority=(kind,id)=>createHash('sha256').update(JSON.stringify([kind,id])).digest('hex');

export function developmentPromises(db) {
  initRoleEvidence(db);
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
    const sessions=db.prepare(`SELECT id,week,status FROM focused_sessions WHERE
      mint=? AND player=? AND skill=? AND week>=? AND week<=? AND createdAt>=?
      AND authority IN (SELECT value FROM json_each(?))`)
      .all(p.mint,p.player,p.skill,p.startWeek,now,row.recordedAt,JSON.stringify(authorities));
    const decisions=rulings(db,p.mint,'session');
    const worked=new Set(sessions.filter(s=>(decisions.get(s.id)??s.status)==='completed').map(s=>s.week));
    return {id:row.id,skill:p.skill,...trainingWindows(p.startWeek,now,worked,rulings(db,p.mint,'week'))};
  }
  return {find:(mint,reference)=>find.get(mint,reference),binding,progress,save(p,origin,signature,now,slot) {
    const id=createHash('sha256').update(Buffer.from(signature,'base64')).digest('hex');
    db.prepare('INSERT INTO signed_development_promises VALUES(?,?,?,?,?,?,?,?)')
      .run(id,p.mint,p.reference,JSON.stringify(p),origin,signature,now,slot);
    return id;
  }};
}
