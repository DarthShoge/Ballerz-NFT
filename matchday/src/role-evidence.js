import {GAME_WEEK_MS as week} from './world-clock.js';

export function initRoleEvidence(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS role_rulings(
    mint TEXT NOT NULL,kind TEXT NOT NULL,event TEXT NOT NULL,revision INTEGER NOT NULL,
    verdict TEXT NOT NULL,source TEXT NOT NULL UNIQUE,recordedAt INTEGER NOT NULL,
    PRIMARY KEY(mint,kind,event,revision)) STRICT;`);
}

// Private operator only. No changes to match reports, rewards, ability or actual session records.
export function ruleOnEvidence(db,{mint,kind,event,previous,verdict,source},now) {
  if (![mint,event,source,kind,verdict].every(v=>typeof v==='string' && v.length>0 && v.length<=96) ||
      !/^[A-Za-z0-9_-]{8,96}$/.test(source) || !Number.isSafeInteger(previous) || previous<0)
    throw Error('Provide the event, prior revision and a unique opaque source.');
  const prior=db.prepare('SELECT * FROM role_rulings WHERE mint=? AND kind=? AND event=? ORDER BY revision DESC LIMIT 1')
    .get(mint,kind,event);
  if (prior?.source===source && prior.revision===previous+1 && prior.verdict===verdict) return {revision:prior.revision};
  if ((prior?.revision??0)!==previous) throw Error('Stale evidence revision.');
  if (kind==='week') {
    const start=Number(event),epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
    if (!Number.isSafeInteger(start) || String(start)!==event || !Number.isSafeInteger(epoch) || start<epoch ||
        (start-epoch)%week || start+week>now || !['injured','available'].includes(verdict) ||
        !db.prepare('SELECT 1 FROM sporting_players WHERE mint=?').get(mint)) throw Error('Check the completed training week.');
    const sessions=rulings(db,mint,'session');
    if (verdict==='injured' && db.prepare('SELECT id,status FROM focused_sessions WHERE mint=? AND week=?').all(mint,start)
        .some(s=>(sessions.get(s.id)??s.status)==='completed'))
      throw Error('A week with completed work cannot be a full absence.');
  } else if (kind==='session') {
    const session=db.prepare("SELECT week FROM focused_sessions WHERE mint=? AND id=? AND status IN ('completed','skipped')").get(mint,event);
    if (!['completed','skipped'].includes(verdict) || !session)
      throw Error('Only an adjudicated session can be corrected.');
    if (verdict==='completed' && rulings(db,mint,'week').get(String(session.week))==='injured')
      throw Error('Resolve the full absence before crediting work.');
  } else if (kind==='fixture') {
    const row=db.prepare(`SELECT e.kind,json_extract(f.state,'$.result.kind') AS result,
      json_extract(f.state,'$.registrations."'||p.player||'".reference') AS title
      FROM fixtures f JOIN sporting_players p ON p.mint=? LEFT JOIN playing_time_evidence e ON e.fixture=f.id AND e.mint=p.mint
      WHERE f.id=? AND json_type(f.state,'$.appearanceApproval')='object'
      AND json_extract(f.state,'$.schedule.competition')='league' AND json_extract(f.state,'$.schedule.kickoffAt')<=?
      AND json_extract(f.state,'$.schedule.playtestKickoffAt') IS NULL AND json_type(f.state,'$.result')='object'`).get(mint,event,now);
    if (!row?.title || !(verdict==='restore' && prior ||
        ['fit','injured'].includes(verdict) && ['own-forfeit','unused'].includes(row.kind) ||
        verdict==='service' && ['abandoned','double-abandonment','forfeit','double-forfeit','no-contest'].includes(row.result)))
      throw Error('Check the locked official fixture and eligible ruling.');
  } else throw Error('Unknown evidence kind.');
  db.prepare('INSERT INTO role_rulings VALUES(?,?,?,?,?,?,?)').run(mint,kind,event,previous+1,verdict,source,now);
  return {revision:previous+1};
}

export function rulings(db,mint,kind) {
  const rows=db.prepare('SELECT event,verdict FROM role_rulings WHERE mint=? AND kind=? ORDER BY revision').all(mint,kind);
  return new Map(rows.map(r=>[r.event,r.verdict]));
}

export function trainingWindows(startWeek,now,completed,absences) {
  const windows=[],timeline=[];
  let misses=0,paused=0,start=startWeek,credited=0,elapsed=0;
  if (!Number.isSafeInteger(startWeek) || !Number.isSafeInteger(now) || now-startWeek>week*5200)
    throw Error('Review requires a valid game calendar.');
  for (let t=startWeek;t<=now;t+=week) {
    const worked=completed.has(t),skip=!worked && absences.get(String(t))==='injured';
    timeline.push({at:t,outcome:skip?'Excused absence':worked?'Completed':t+week>now?'Week open':'No qualifying work'});
    if (skip) {paused++;continue;}
    if (worked) credited++;
    if (t+week>now || ++elapsed<6) continue;
    const met=credited>=4;
    windows.push({startWeek:start,endWeek:t+week,creditedWeeks:credited,remainingWeeks:Math.max(0,4-credited),met,remedy:misses>0});
    misses=met?0:misses+1;
    start=t+week;elapsed=credited=0;
  }
  const current={startWeek:start,endWeek:start+(6+timeline.filter(t=>t.at>=start && t.outcome==='Excused absence').length)*week,
    elapsed,creditedWeeks:credited,remainingWeeks:Math.max(0,4-credited)};
  return {...(windows[0]??current),...(windows[0]?.met===false && {remedy:windows[1]??current}),
    current,windows,misses,paused,timeline};
}
