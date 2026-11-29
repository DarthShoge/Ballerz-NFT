import { appearanceSides } from './appearance-rewards.js';
import { clubs } from './football.js';

export const officialResults=db=>db.prepare(`SELECT count(*) AS n FROM fixtures
  WHERE json_type(state,'$.appearanceApproval')='object' AND json_type(state,'$.result')='object'`).get().n;

export function fixtureSuspensions(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS transfer_discipline(
    mint TEXT PRIMARY KEY, remaining INTEGER NOT NULL CHECK(remaining>=0), checkedAt INTEGER NOT NULL,
    results INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1) STRICT;
    CREATE TABLE IF NOT EXISTS suspension_locks(
      fixture TEXT NOT NULL, deadline INTEGER NOT NULL, mint TEXT NOT NULL, club TEXT NOT NULL,
      eligible INTEGER NOT NULL, releasedAt INTEGER, served INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(fixture,deadline,mint)) STRICT;
    CREATE INDEX IF NOT EXISTS open_suspension_locks ON suspension_locks(mint,club) WHERE releasedAt IS NULL;`);
  if (!db.prepare("SELECT 1 FROM pragma_table_info('transfer_discipline') WHERE name='ruling'").get())
    db.exec('ALTER TABLE transfer_discipline ADD COLUMN ruling INTEGER NOT NULL DEFAULT 1');

  function apply(assignments) {
    const count=officialResults(db);
    for (const row of db.prepare(`SELECT p.player,d.remaining,d.results,d.ruling FROM transfer_discipline d
      JOIN sporting_players p USING(mint) WHERE d.remaining>0 OR d.results<>?`).all(count)) {
      const home=clubs.find(club=>club.squad.some(p=>p.id===row.player));
      const entry=assignments[row.player] ?? (home && (assignments[row.player]={club:home.id}));
      if (entry) Object.assign(entry,{suspended:true,ruling:row.ruling,disciplinePending:row.results!==count});
    }
  }

  // Capture every sheet already locked before releasing any of them. This also
  // reconstructs crossed deadlines in order after the match worker was offline.
  function capture(now) {
    const rows=db.prepare(`SELECT f.id, json_extract(f.state,'$.schedule.deadlineAt') AS deadline,
      p.mint,json_extract(r.value,'$.club') AS club FROM fixtures f,json_each(f.state,'$.registrations') r
      JOIN sporting_players p ON p.player=r.key
      WHERE json_extract(f.state,'$.result') IS NULL AND json_type(f.state,'$.appearanceApproval')='object'
      AND json_extract(f.state,'$.schedule.playtestKickoffAt') IS NULL AND deadline<=?
      AND json_extract(r.value,'$.suspended')=1
      AND COALESCE(json_extract(r.value,'$.returnPending'),0)=0
      AND NOT EXISTS(SELECT 1 FROM suspension_locks l WHERE l.fixture=f.id AND l.mint=p.mint
        AND l.deadline=json_extract(f.state,'$.schedule.deadlineAt'))
      ORDER BY deadline,f.id,p.mint`).all(now);
    for (const {id,deadline,mint,club} of rows)
      db.prepare(`INSERT INTO suspension_locks(fixture,deadline,mint,club,eligible)
        SELECT ?,?,?,?,NOT EXISTS(SELECT 1 FROM suspension_locks WHERE mint=? AND club<>?
        AND eligible=1 AND releasedAt IS NULL)`).run(id,deadline,mint,club,mint,club);
  }
  function release(id,now) {
    db.prepare('UPDATE suspension_locks SET releasedAt=? WHERE fixture=? AND releasedAt IS NULL').run(now,id);
  }

  function finish(id,state,now) {
    if (!state.appearanceApproval || state.computerAway) return;
    const count=officialResults(db);
    const {result}=state;
    const played=!state.schedule.playtestKickoffAt && !result.kind && appearanceSides(state).length===2;
    // The absence of a player is meaningful only in a complete match report.
    const participants=new Set();
    const complete=played && result.performances?.length===2 && state.plans.every((plan,side)=>{
      const team=result.performances[side];
      if (!Array.isArray(team) || !Array.isArray(plan?.xi) || new Set(plan.xi).size!==11 || plan.xi.length!==11) return false;
      const ids=new Set(team.map(p=>p?.playerId));
      if (ids.size!==team.length || !plan.xi.every(id=>ids.has(id))) return false;
      for (const id of ids) {
        if (typeof id!=='string' || participants.has(id)) return false;
        participants.add(id);
      }
      return true;
    });
    if (complete) {
      for (const {mint,player,ruling} of db.prepare(`SELECT l.mint,p.player,d.ruling FROM suspension_locks l
        JOIN transfer_discipline d USING(mint) JOIN sporting_players p USING(mint)
        WHERE l.fixture=? AND l.releasedAt IS NULL AND l.eligible=1 AND d.remaining>0 AND d.results=?`).all(id,count-1)) {
        const registration=state.registrations?.[player];
        if (registration?.ruling!==ruling || registration.disciplinePending || participants.has(player)) continue;
        db.prepare('UPDATE transfer_discipline SET remaining=remaining-1,revision=revision+1,checkedAt=? WHERE mint=?').run(now,mint);
        db.prepare('UPDATE suspension_locks SET served=1 WHERE fixture=? AND deadline=? AND mint=?').run(id,state.schedule.deadlineAt,mint);
      }
    }
    release(id,now);
    if (played && !complete) return; // Keep the buyer disclosure unverified until the operator reconciles it.
    // A missing historical result still needs an operator review. Only advance
    // baselines that were current immediately before this result was committed.
    db.prepare('UPDATE transfer_discipline SET results=? WHERE results=?').run(count,count-1);
    for (const event of state.schedule.playtestKickoffAt ? [] : result.timeline ?? []) {
      if (event.type!=='red-card') continue;
      db.prepare(`INSERT INTO transfer_discipline(mint,remaining,checkedAt,results)
        SELECT mint,0,?,-1 FROM sporting_players WHERE player=?
        ON CONFLICT(mint) DO UPDATE SET results=-1,checkedAt=excluded.checkedAt,
        revision=revision+1,ruling=ruling+1`).run(now,event.playerId);
    }
  }
  return {apply,capture,release,finish};
}
