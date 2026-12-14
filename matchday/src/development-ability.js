import { GAME_WEEK_MS } from './world-clock.js';

// A session weight describes workload. Only a settled development result
// supplies a new absolute ability. All timestamps come from the game server.
export function developmentAbility(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS wage_mint_assessments(
      mint TEXT PRIMARY KEY, ability INTEGER NOT NULL CHECK(ability BETWEEN 0 AND 1000),
      reference TEXT NOT NULL, recordedAt INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS wage_weekly_ability(
      mint TEXT NOT NULL, week INTEGER NOT NULL, ability INTEGER NOT NULL CHECK(ability BETWEEN 0 AND 1000),
      recordedAt INTEGER NOT NULL, PRIMARY KEY(mint,week)) STRICT;
    CREATE TABLE IF NOT EXISTS development_results(
      session TEXT PRIMARY KEY, mint TEXT NOT NULL, beforeAbility INTEGER NOT NULL,
      ability INTEGER NOT NULL CHECK(ability BETWEEN 0 AND 1000), recordedAt INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS development_by_title ON development_results(mint,recordedAt);
    CREATE TABLE IF NOT EXISTS development_skill_changes(
      session TEXT PRIMARY KEY REFERENCES development_results(session), mint TEXT NOT NULL, skill TEXT NOT NULL,
      beforeMilli INTEGER NOT NULL CHECK(beforeMilli BETWEEN 1000 AND 20000),
      afterMilli INTEGER NOT NULL CHECK(afterMilli BETWEEN 1000 AND 20000)) STRICT;
    CREATE INDEX IF NOT EXISTS development_by_skill ON development_skill_changes(mint,skill);
    CREATE TABLE IF NOT EXISTS wage_sample_sources(
      mint TEXT NOT NULL, week INTEGER NOT NULL, sampledAt INTEGER NOT NULL,
      source TEXT NOT NULL, reference TEXT NOT NULL, sourceAt INTEGER NOT NULL,
      PRIMARY KEY(mint,week), FOREIGN KEY(mint,week) REFERENCES wage_weekly_ability(mint,week)) STRICT;
    CREATE TABLE IF NOT EXISTS wage_capture_progress(mint TEXT PRIMARY KEY, week INTEGER NOT NULL) STRICT;`);
  // Older, private operator observations are verified checkpoints too. Never
  // turn an automatic observation into the source of another observation.
  const sources=`SELECT ability,recordedAt,'mint assessment' AS source,reference,0 AS priority,0 AS sequence
      FROM wage_mint_assessments WHERE mint=:mint
    UNION ALL SELECT w.ability,w.recordedAt,'verified weekly import',CAST(w.week AS TEXT),1,w.week
      FROM wage_weekly_ability w WHERE w.mint=:mint AND NOT EXISTS
        (SELECT 1 FROM wage_sample_sources s WHERE s.mint=w.mint AND s.week=w.week)
    UNION ALL SELECT ability,recordedAt,'completed training',session,2,rowid
      FROM development_results WHERE mint=:mint`;
  const latest=db.prepare(`SELECT * FROM (${sources}) WHERE recordedAt<=:at
    ORDER BY (priority=0) ASC,recordedAt DESC,priority DESC,sequence DESC LIMIT 1`);
  const earliest=db.prepare(`SELECT min(recordedAt) AS at FROM (${sources})`);
  const prior=db.prepare('SELECT mint,beforeAbility,ability FROM development_results WHERE session=?');
  const savedSkill=db.prepare('SELECT skill,beforeMilli,afterMilli FROM development_skill_changes WHERE session=?');
  const latestSkill=db.prepare('SELECT afterMilli FROM development_skill_changes WHERE mint=? AND skill=? ORDER BY rowid DESC LIMIT 1');
  const saveSkill=db.prepare('INSERT INTO development_skill_changes(session,mint,skill,beforeMilli,afterMilli) VALUES(?,?,?,?,?)');
  const progressFor=db.prepare('SELECT week FROM wage_capture_progress WHERE mint=?');
  const existingWeek=db.prepare('SELECT 1 FROM wage_weekly_ability WHERE mint=? AND week=?');
  const record=db.prepare('INSERT INTO wage_weekly_ability VALUES(?,?,?,?)');
  const receipt=db.prepare('INSERT INTO wage_sample_sources VALUES(?,?,?,?,?,?)');
  const advance=db.prepare(`INSERT INTO wage_capture_progress VALUES(?,?)
    ON CONFLICT(mint) DO UPDATE SET week=excluded.week`);
  function settle(row,result,weight,now) {
    if (!result || result.session!==row.id || result.mint!==row.mint ||
        Object.keys(result).length!==(Object.hasOwn(result,'skillChange')?6:5) ||
        ![result.beforeAbility,result.ability].every(n=>Number.isInteger(n) && n>=0 && n<=1000))
      throw Error('The settled development result must identify the exact session, mint, weight and before/after abilities.');
    const change=result.skillChange;
    if (Object.hasOwn(result,'skillChange') && (!change || change.skill!==row.skill || Object.keys(change).length!==3 ||
        ![change.beforeMilli,change.afterMilli].every(n=>Number.isInteger(n) && n>=1000 && n<=20000)))
      throw Error('Skill evidence must match the booked skill and contain exact readings in thousandths from 1 to 20.');
    if (![50,100].includes(weight) || result.weight!==weight)
      throw Error('The development result must match the completed session weight.');
    const saved=prior.get(row.id);
    if (saved) {
      const old=savedSkill.get(row.id);
      if (saved.mint!==row.mint || saved.beforeAbility!==result.beforeAbility || saved.ability!==result.ability ||
          old?.skill!==change?.skill || old?.beforeMilli!==change?.beforeMilli || old?.afterMilli!==change?.afterMilli)
        throw Error('A different development result is already settled.');
      return;
    }
    if (row.status!=='reserved') throw Error('Only a newly completed session can settle a development result.');
    const current=latest.get({mint:row.mint,at:Number.MAX_SAFE_INTEGER});
    if (!current || current.recordedAt>now || current.ability!==result.beforeAbility)
      throw Error('The prior settled ability does not match this development result.');
    db.prepare('INSERT INTO development_results VALUES(?,?,?,?,?)').run(row.id,row.mint,result.beforeAbility,result.ability,now);
    if (change) {
      const previous=latestSkill.get(row.mint,row.skill);
      if (previous && previous.afterMilli!==change.beforeMilli) throw Error('Prior settled skill reading does not match.');
      saveSkill.run(row.id,row.mint,row.skill,change.beforeMilli,change.afterMilli);
    }
  }
  // Caller holds BEGIN IMMEDIATE. The cursor, original observation and source
  // receipt move together. A bounded pass can resume after downtime or a crash.
  function sample(mint,registeredAt,time) {
    const progress=progressFor.get(mint);
    if (progress?.week>=time.week) return {written:0};
    const first=earliest.get({mint}).at;
    if (first===null) return {written:0,missing:true};
    const available=Math.max(first,registeredAt,time.start);
    if (available>time.now) return {written:0};
    const firstWeek=1+Math.floor((available-time.start)/GAME_WEEK_MS);
    const from=Math.max(firstWeek,(progress?.week ?? 0)+1), last=Math.min(time.week,from+7);
    let written=0;
    for (let week=from;week<=last;week++) {
      if (existingWeek.get(mint,week)) continue;
      const sampledAt=Math.max(available,time.start+(week-1)*GAME_WEEK_MS);
      const reading=latest.get({mint,at:sampledAt});
      record.run(mint,week,reading.ability,time.now);
      receipt.run(mint,week,sampledAt,reading.source,reading.reference,reading.recordedAt);
      written++;
    }
    if (last>=from) advance.run(mint,last);
    return {written};
  }
  return {settle,sample,current:(mint,at=Number.MAX_SAFE_INTEGER)=>latest.get({mint,at}),
    skill:(mint,skill)=>latestSkill.get(mint,skill)?.afterMilli};
}
