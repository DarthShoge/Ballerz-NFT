import {createHash} from 'node:crypto';
import {GAME_WEEK_MS as day} from './world-clock.js';
import {opportunity,commitment,assessment} from './role-policy.js';
import {signedProgress} from './development-promises.js';

export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const hasRegister=db=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='role_contracts' AND type='table'").get();

export function initRegister(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS role_loan_plans(id TEXT PRIMARY KEY,plan TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS role_invitations(reference TEXT NOT NULL,club TEXT NOT NULL,nonce TEXT NOT NULL,PRIMARY KEY(reference,club)) STRICT;
    CREATE TABLE IF NOT EXISTS role_bridges(root TEXT NOT NULL,reference TEXT NOT NULL,PRIMARY KEY(root,reference)) STRICT;
    CREATE TABLE IF NOT EXISTS role_contracts(
    mint TEXT PRIMARY KEY,player TEXT UNIQUE NOT NULL,reference TEXT NOT NULL,club TEXT NOT NULL,
    expires INTEGER NOT NULL,root TEXT,state TEXT NOT NULL,notice TEXT,decision TEXT,round INTEGER,draw TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS role_groups(club TEXT PRIMARY KEY,control TEXT NOT NULL,wallet TEXT UNIQUE NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS role_acceptances(
      id TEXT PRIMARY KEY,mint TEXT NOT NULL,reference TEXT NOT NULL,club TEXT NOT NULL,action TEXT NOT NULL,
      terms TEXT NOT NULL,origin TEXT NOT NULL,signature TEXT NOT NULL,recordedAt INTEGER NOT NULL,slot INTEGER NOT NULL,
      UNIQUE(mint,reference,club,action,recordedAt)) STRICT;
    CREATE TABLE IF NOT EXISTS role_spells(
      mint TEXT NOT NULL,reference TEXT PRIMARY KEY,club TEXT NOT NULL,control TEXT NOT NULL,
      root TEXT NOT NULL,started INTEGER NOT NULL,ended INTEGER,history TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS role_holds(
      mint TEXT NOT NULL,club TEXT NOT NULL,action TEXT NOT NULL,approval TEXT NOT NULL UNIQUE,
      PRIMARY KEY(mint,club,action)) STRICT;
    CREATE TABLE IF NOT EXISTS role_reserves(
      receipt TEXT PRIMARY KEY,mint TEXT NOT NULL,club TEXT NOT NULL,round INTEGER NOT NULL,
      amount INTEGER NOT NULL,status TEXT NOT NULL,UNIQUE(mint,club,round)) STRICT;`);
}

export function contract(db,mint) {
  return hasRegister(db) && db.prepare('SELECT * FROM role_contracts WHERE mint=?').get(mint);
}
export const group=(db,club)=>db.prepare('SELECT * FROM role_groups WHERE club=?').get(club);
export const promiseById=(db,id)=>db.prepare('SELECT * FROM signed_development_promises WHERE id=?').get(id);
export function capacity(db,club,mint,player,role,now) {
  const rows=new Map();
  const latest=db.prepare(`WITH sales AS (SELECT p.player,p.mint,s.reference,s.buyer,
    row_number() OVER (PARTITION BY p.mint ORDER BY s.slot DESC,s.position DESC) AS n
    FROM sporting_players p JOIN sporting_sales s USING(player) WHERE s.status='finalized')
    SELECT s.mint,s.player,p.terms FROM sales s LEFT JOIN role_contracts c ON c.mint=s.mint
    JOIN signed_development_promises p ON p.mint=s.mint AND
      (p.id=c.root OR (c.root IS NULL AND s.reference=p.reference))
    WHERE s.n=1 AND s.buyer=? AND (c.state IS NULL OR c.state='active')`).all(club);
  const loans=db.prepare(`SELECT l.mint,json_extract(l.terms,'$.player') AS player,p.terms
    FROM loan_agreements l JOIN signed_development_promises p ON p.id=coalesce(json_extract(l.terms,'$.playingTimePromise'),
    json_extract(l.terms,'$.developmentPromise')) WHERE l.confirmedAt IS NOT NULL AND l.endAt>?
    AND json_extract(l.terms,'$.borrower')=?`).all(now,club);
  for (const item of [...latest,...loans]) {
    if (item.mint!==mint) rows.set(item.mint,commitment(item.mint,item.player,JSON.parse(item.terms).role??'development'));
  }
  const holds=db.prepare(`SELECT a.mint,a.terms,h.action FROM role_holds h JOIN role_acceptances a ON h.approval=a.id WHERE h.club=?`).all(club);
  const proposed=commitment(mint,player,role);
  const future=new Map(rows);
  for (const item of holds) {
    if (item.mint===mint) continue;
    const p=JSON.parse(item.terms),row=commitment(item.mint,p.player,p.role);
    if (item.action!=='renew') rows.set(item.mint,row);
    future.set(item.mint,row);
  }
  const current=opportunity([...rows.values(),proposed]);
  const next=opportunity([...future.values(),proposed]);
  return current && next && {...current,tight:current.tight||next.tight};
}

export function activate(db,c,approval,reference,at) {
  const o=JSON.parse(approval.terms),g=group(db,o.club);
  let root=o.carry;
  if (root && root!==c.root) {
    const ended=db.prepare('SELECT max(ended) AS at FROM role_spells WHERE root=?').get(root).at;
    db.prepare(`INSERT OR IGNORE INTO role_bridges SELECT ?,reference FROM role_spells
      WHERE mint=? AND started>=? AND root<>?`).run(root,c.mint,ended,root);
  }
  if (!root) {
    root=approval.id;
    const epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get().start_at;
    const startWeek=epoch+(Math.floor((at-epoch)/day)+1)*day;
    const terms={mint:c.mint,reference,player:c.player,club:o.club,wallet:o.wallet,genesis:o.genesis,
      bbMint:o.bbMint,sponsor:o.sponsor,...(o.role==='development'?{skill:o.skill,startWeek,endWeek:startWeek+6*day}:{role:o.role})};
    db.prepare('INSERT INTO signed_development_promises VALUES(?,?,?,?,?,?,?,?)')
      .run(root,c.mint,reference,JSON.stringify(terms),approval.origin,approval.signature,at,approval.slot);
  }
  if (c.root) db.prepare('UPDATE role_spells SET ended=?,history=? WHERE reference=? AND ended IS NULL')
    .run(at,JSON.stringify(o.history),c.reference);
  db.prepare('INSERT INTO role_spells VALUES(?,?,?,?,?,?,NULL,NULL)').run(c.mint,reference,o.club,g.control,root,at);
  db.prepare("UPDATE role_contracts SET reference=?,club=?,root=?,notice=NULL,state='active' WHERE mint=?")
    .run(reference,o.club,root,c.mint);
  db.prepare('DELETE FROM role_holds WHERE mint=?').run(c.mint);
}

export function held(db,mint,club,action) {
  return db.prepare(`SELECT a.* FROM role_holds h JOIN role_acceptances a ON h.approval=a.id
    WHERE h.mint=? AND h.club=? AND h.action=?`).get(mint,club,action);
}

function purchaseApproval(db,c,buyer,relationship) {
  const g=db.prepare('SELECT * FROM role_groups WHERE wallet=?').get(buyer);
  const approval=g && held(db,c.mint,g.club,'purchase');
  const expected=g && g.control===group(db,c.club).control?'connected':'independent';
  if (!approval || c.state!=='active' || approval.reference!==c.reference || expected!==relationship)
    throw Error('Review the signed role and club relationship before purchase.');
  return approval;
}

export function purchaseDigest(db,view,wallet,relationship,ack,now) {
  const c=contract(db,view.mint);
  if (!c) return ack;
  const a=purchaseApproval(db,c,wallet,relationship),o=JSON.parse(a.terms);
  const progress=signedProgress(db,promiseById(db,c.root),now);
  if (view.reference!==c.reference || c.expires<=now || c.notice || o.wallet!==wallet ||
      progress.pending || JSON.stringify(summary(progress))!==JSON.stringify(o.history) ||
      inherited(db,c,group(db,o.club),now)!==o.carry ||
      !capacity(db,o.club,c.mint,c.player,o.role,now) ||
      JSON.stringify(assessment(db,c.player,o.club,now))!==JSON.stringify(o.assessment))
    throw Error('Recheck role capacity, age and ability before purchase.');
  return digest([ack,a.id]);
}

// Finalized sale registration runs inside the same transaction as the squad change.
// Reconstruct the exact acceptance from the committed disclosure, never from a new quote.
export function transferRole(db,reference,at) {
  if (!hasRegister(db)) return;
  const sale=db.prepare(`SELECT c.*,s.terms,s.buyer AS destination FROM sporting_sales s JOIN role_contracts c USING(player)
    WHERE s.reference=?`).get(reference);
  if (!sale) return;
  const {listing,buyer}=JSON.parse(sale.terms);
  const approval=purchaseApproval(db,sale,String(buyer),listing?.grant?.relationship);
  if (approval.club!==sale.destination || !db.prepare('SELECT digest FROM transfer_acknowledgements WHERE buyer=?').all(String(buyer))
      .some(row=>digest([row.digest,approval.id])===listing.disclosures))
    throw Error('Reconcile the signed role for this purchase.');
  activate(db,sale,approval,reference,at);
}

export function summary(progress) {
  if (!progress) return null;
  return {role:progress.role??'development',completed:progress.windows.length,misses:progress.misses,
    last:progress.windows.slice(-2).map(w=>w.playedMs??w.creditedWeeks),
    remaining:progress.role?progress.remainingMs:progress.current.remainingWeeks,
    periods:progress.role?6-progress.fixtures:6-progress.current.elapsed,
    ...(progress.current && {endWeek:progress.current.endWeek})};
}

export function inherited(db,c,g,now) {
  if (group(db,c.club).control===g.control) return c.root;
  const prior=db.prepare('SELECT * FROM role_spells WHERE mint=? AND control=? AND ended IS NOT NULL ORDER BY ended DESC LIMIT 1')
    .get(c.mint,g.control);
  if (!prior) return null;
  const h=JSON.parse(prior.history);
  if (!h || !(h.misses || h.periods<6)) return null;
  if (h.role==='development') return now<h.endWeek?prior.root:null;
  const elapsed=db.prepare(`SELECT count(*) AS n FROM playing_time_evidence e JOIN fixtures f ON e.fixture=f.id
    LEFT JOIN playing_time_availability a USING(fixture,mint)
    LEFT JOIN role_rulings d ON d.kind='fixture' AND d.mint=e.mint AND d.event=e.fixture AND
      d.revision=(SELECT max(revision) FROM role_rulings WHERE kind='fixture' AND mint=e.mint AND event=e.fixture)
    WHERE e.mint=? AND json_extract(f.state,'$.schedule.deadlineAt')>? AND e.kind!='opponent'
      AND (e.kind='played' OR coalesce(nullif(d.verdict,'restore'),a.verdict)='fit')`).get(c.mint,prior.ended).n;
  return elapsed<h.periods?prior.root:null;
}
