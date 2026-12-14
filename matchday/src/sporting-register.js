import { fixtureClubs, validatePlan } from './football.js';
import { computerPlan } from './computer-manager.js';
import { clubWallets } from './club-wallets.js';
import { fixtureLoans } from './fixture-loans.js';
import {transferRole} from './role-register.js';
import {projectPaid} from './paid-records.js';
import { leagueExperience } from './league-experience.js';
import {observeScouts} from './scouting.js';
import { fixtureSuspensions } from './fixture-suspensions.js';
import { TEAM_SHEET_LOCK_MS, worldDate } from './world-clock.js';

// Only the local settlement worker writes this register. Matchday managers
// read public references and choose their XI through the existing fixture API.
export function sportingRegister(db,clock=Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS sporting_players (
      player TEXT PRIMARY KEY, mint TEXT UNIQUE NOT NULL, genesis TEXT NOT NULL, bb TEXT NOT NULL, sponsor TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sporting_sales (
      reference TEXT PRIMARY KEY, player TEXT NOT NULL, seller TEXT NOT NULL, buyer TEXT NOT NULL,
      terms TEXT NOT NULL,status TEXT NOT NULL, slot INTEGER, position INTEGER, effectiveAt INTEGER, observedAt INTEGER);
    CREATE INDEX IF NOT EXISTS sporting_order ON sporting_sales(player,slot,position);`);
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result=fn(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function checkPilot(genesis,bb,sponsor) {
    if (db.prepare('SELECT 1 FROM sporting_players WHERE genesis<>? OR bb<>? OR sponsor<>? LIMIT 1').get(genesis,bb,sponsor))
      throw new Error('Fixture database belongs to a different registration network, currency or sponsor.');
  }
  const wallets=clubWallets(db);
  const loans=fixtureLoans(db);
  const experience=leagueExperience(db);
  const discipline=atomic(()=>fixtureSuspensions(db));
  function assignmentsAt(deadline) {
    const rows=db.prepare(`SELECT player,buyer,reference FROM (
      SELECT *,row_number() OVER (PARTITION BY player ORDER BY slot DESC,position DESC) AS ord
      FROM sporting_sales WHERE status='finalized' AND effectiveAt < ? AND observedAt < ?)
      WHERE ord=1 ORDER BY player`).all(deadline,deadline);
    const assignments=Object.fromEntries(rows.map(r=>[r.player,{club:r.buyer,reference:r.reference}]));
    loans.apply(assignments,deadline);
    projectPaid(db,assignments,deadline);
    return assignments;
  }
  function project(state) {
    if (!state.schedule) return false;
    const assignments=assignmentsAt(state.schedule.deadlineAt);
    if (state.appearanceApproval && !state.computerAway) discipline.apply(assignments);
    if (!Object.keys(assignments).length && !state.registrations) return false;
    if (JSON.stringify(assignments)===JSON.stringify(state.registrations)) return false;
    state.registrations=assignments;
    const rosters=fixtureClubs(assignments);
    for (const [side,plan] of state.plans.entries()) {
      if ((plan && validatePlan(rosters[side],plan,rosters[1-side])) || (!plan && side===1 && state.computerAway)) {
        state.plans[side]=side===1 && state.computerAway ? computerPlan(rosters[side]) : null;
      }
    }
    return true;
  }
  function refreshOpen(after) {
    const open=db.prepare(`SELECT id,state FROM fixtures WHERE json_extract(state,'$.schedule.deadlineAt')>?
      AND json_extract(state,'$.result') IS NULL AND json_extract(state,'$.live') IS NULL`).all(after);
    for (const row of open) {
      const state=JSON.parse(row.state);
      if (project(state)) db.prepare('UPDATE fixtures SET state=?,version=version+1 WHERE id=?').run(JSON.stringify(state),row.id);
    }
  }
  const advance=now=>loans.processReturns(now,refreshOpen,assignmentsAt);
  const confirmed=now=>loans.importConfirmed(now,refreshOpen,assignmentsAt);
  atomic(()=>{
    const now=clock();
    confirmed(now);
    if (db.prepare('SELECT 1 FROM transfer_discipline LIMIT 1').get()) refreshOpen(now);
  });
  return {
    confirmed,
    refreshOpen,
    approve(id,version,state) {
      return atomic(()=>{
        project(state);
        return db.prepare('UPDATE fixtures SET state=?,version=version+1 WHERE id=? AND version=?')
          .run(JSON.stringify(state),id,version).changes===1;
      });
    },
    reschedule(id,mode,kickoffAt,now=clock()) {
      return atomic(()=>{
        advance(now);
        const row=db.prepare('SELECT state FROM fixtures WHERE id=?').get(id);
        const state=row && JSON.parse(row.state);
        if (!state?.appearanceApproval || state.live || state.result || !state.schedule ||
            !['delay','postpone'].includes(mode) || !Number.isSafeInteger(kickoffAt) ||
            !Number.isFinite(new Date(kickoffAt).getTime()) || kickoffAt<=Math.max(now,state.schedule.kickoffAt))
          throw Error('Choose a later kickoff for an approved fixture before play starts.');
        const start=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
        if (start==null) throw Error('The fixture world clock is required.');
        if (mode==='postpone') {
          const deadline=kickoffAt-TEAM_SHEET_LOCK_MS;
          if (deadline<=now) throw Error('The replacement team-sheet deadline must be in the future.');
          discipline.capture(now);
          discipline.release(id,now);
          loans.release(id);
          state.schedule.deadlineAt=deadline;
          state.plans=[null,null];
          delete state.receivedAt;
          delete state.withdrawnLoanReserves;
          project(state);
        }
        Object.assign(state.schedule,{kickoffAt,gameDate:worldDate(start,kickoffAt)});
        db.prepare('UPDATE fixtures SET state=?,version=version+1 WHERE id=?').run(JSON.stringify(state),id);
        if (mode==='postpone') refreshOpen(now);
        return state.schedule;
      });
    },
    recall(id,now) {
      if (db.prepare('UPDATE sporting_loans SET endAt=? WHERE agreement=? AND returned=0 AND endAt>?')
        .run(now,id,now).changes!==1) throw Error('Reconcile the active sporting loan before confirming the recall.');
      advance(now);
      refreshOpen(now);
    },
    advance(now) { if (loans.hasDue(now)) atomic(()=>advance(now)); },
    create(fn,state,now) { return atomic(()=>{advance(now);project(state);return fn();}); },
    finish(id,state,now,write) {
      return atomic(()=>{
        advance(now);
        const first=state.appearanceApproval && db.prepare("SELECT 1 FROM fixtures WHERE id=? AND json_extract(state,'$.result') IS NULL").get(id);
        if (first) discipline.capture(now);
        if (!write()) return false;
        if (first) {
          discipline.finish(id,state,now);
          experience.record(id,state);
          observeScouts(db,id,state.schedule.deadlineAt,now);
        }
        loans.recordMinutes(id,state);
        if (loans.release(id) || first) refreshOpen(now);
        return true;
      });
    },
    canKickoffEarly(state,now) {
      if (now>=state.schedule.deadlineAt || !loans.hasPeriods()) return true;
      const current=assignmentsAt(now);
      if (state.appearanceApproval) discipline.apply(current);
      const eligible=fixtureClubs(current);
      const scheduled=fixtureClubs(state.registrations);
      const side=(rosters,player)=>rosters.findIndex(club=>club.squad.some(p=>p.id===player));
      return loans.players().every(({player})=>side(eligible,player)===side(scheduled,player));
    },
    observe({player,mint,genesis,bb,sponsor,reference,seller,buyer,terms}) {
      return atomic(()=>{
        checkPilot(genesis,bb,sponsor);
        for (const [wallet,club] of [[terms.listing?.seller,seller],[terms.buyer,buyer]]) {
          if (wallet) wallets.bind(String(wallet),club);
        }
        db.prepare('INSERT OR IGNORE INTO sporting_players VALUES(?,?,?,?,?)').run(player,mint,genesis,bb,sponsor);
        if (!db.prepare('SELECT 1 FROM sporting_players WHERE player=? AND mint=? AND genesis=? AND bb=? AND sponsor=?')
          .get(player,mint,genesis,bb,sponsor)) throw new Error('Conflicting pilot player or network binding.');
        db.prepare('INSERT OR IGNORE INTO sporting_sales(reference,player,seller,buyer,terms,status) VALUES(?,?,?,?,?,?)')
          .run(reference,player,seller,buyer,JSON.stringify(terms),terms.payrollApproval?'approved':'pending');
        const row=db.prepare('SELECT status FROM sporting_sales WHERE reference=? AND player=? AND seller=? AND buyer=?')
          .get(reference,player,seller,buyer);
        if (!row) throw new Error('Club mapping changed for an existing transfer reference.');
        return row.status;
      });
    },
    unresolved({genesis,bbMint,sponsor}) {
      checkPilot(genesis,bbMint,sponsor);
      return db.prepare(`SELECT reference,terms,status FROM sporting_sales JOIN sporting_players USING(player)
        WHERE genesis=? AND status IN ('approved','pending','expired') ORDER BY sporting_sales.rowid`).all(genesis);
    },
    mark(reference,status) {
      if (!['pending','failed','expired'].includes(status)) throw new Error('Invalid transfer status.');
      db.prepare("UPDATE sporting_sales SET status=? WHERE reference=? AND status IN ('approved','pending','expired')").run(status,reference);
    },
    finalize(reference,{slot,position,effectiveAt},clock=Date.now) {
      return atomic(()=>{
        const observedAt=clock();
        const changed=db.prepare(`UPDATE sporting_sales SET status='finalized',slot=?,position=?,effectiveAt=?,observedAt=?
          WHERE reference=? AND status IN ('approved','pending','expired')`).run(slot,position,effectiveAt,observedAt,reference);
        if (!changed.changes) return;
        transferRole(db,reference,effectiveAt);
        // The registration and all still-editable squads change in the same
        // write transaction. An in-flight sheet then retries its version check.
        advance(observedAt);
        refreshOpen(observedAt);
      });
    },
    status() {
      return db.prepare(`SELECT s.reference,s.player,s.seller,s.buyer,s.status,s.effectiveAt,
        (SELECT f.id FROM fixtures f, json_each(f.state,'$.registrations') r
          WHERE r.key=s.player AND json_extract(r.value,'$.reference')=s.reference AND json_extract(r.value,'$.club')=s.buyer
            AND json_extract(r.value,'$.returnPending') IS NULL
            AND json_extract(r.value,'$.suspended') IS NULL
          ORDER BY json_extract(f.state,'$.schedule.deadlineAt'),f.id LIMIT 1) AS firstFixture
        FROM sporting_sales s WHERE s.status='finalized' OR COALESCE(json_extract(s.terms,'$.payrollApproval'),0)=0
        ORDER BY s.rowid DESC`).all();
    }
  };
}
