import { GAME_WEEK_MS,worldDate } from './world-clock.js';

const rates=[3000,5000,10000,20000,40000];
const rule='pilot-eight-week-v1';

function abilityScore(value) {
  if (!Number.isInteger(value) || value<0 || value>1000)
    throw Error('Underlying ability must be a whole number from 0 to 1000.');
  return value;
}

export function annualWage(abilities) {
  if (!Array.isArray(abilities) || abilities.length<1 || abilities.length>8)
    throw Error('Use one to eight underlying ability readings.');
  const sorted=abilities.map(abilityScore).sort((a,b)=>a-b);
  const median=(sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
  const segment=Math.min(3,Math.floor(median/250));
  const annualBB=Math.round(rates[segment]+(median-250*segment)*(rates[segment+1]-rates[segment])/250);
  return {median,annualBB};
}

// Private operator inputs. Weekly observations are keyed by the permanent title,
// independent of ownership, team selection, temporary condition and loan status.
export function wageObservations(db,loadConfig,clock=Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS wage_mint_assessments(
      mint TEXT PRIMARY KEY, ability INTEGER NOT NULL CHECK(ability BETWEEN 0 AND 1000),
      reference TEXT NOT NULL, recordedAt INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS wage_weekly_ability(
      mint TEXT NOT NULL, week INTEGER NOT NULL, ability INTEGER NOT NULL CHECK(ability BETWEEN 0 AND 1000),
      recordedAt INTEGER NOT NULL, PRIMARY KEY(mint,week)) STRICT;`);
  function calendar(now=clock()) {
    const start=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(now) || now<start)
      throw Error('A started shared world clock is required.');
    return {now,week:1+Math.floor((now-start)/GAME_WEEK_MS),year:worldDate(start,now).year};
  }
  function roster() {
    const config=loadConfig();
    const rows=db.prepare(`SELECT mint,player,genesis,bb,sponsor FROM sporting_players p WHERE EXISTS
      (SELECT 1 FROM sporting_sales s WHERE s.player=p.player AND s.status='finalized') ORDER BY mint`).all();
    if (!rows.length || rows.some(p=>config.players?.[p.mint]!==p.player || p.genesis!==config.genesis ||
        p.bb!==config.bbMint || p.sponsor!==config.sponsor))
      throw Error('Verify the registered player bindings for this pilot.');
    return rows.map(p=>p.mint);
  }
  function atomic(action) {
    db.exec('BEGIN IMMEDIATE');
    try {const result=action();db.exec('COMMIT');return result;}
    catch (error) {db.exec('ROLLBACK');throw error;}
  }
  function assess({mint,ability,reference}) {
    return atomic(()=>{
      if (!roster().includes(mint)) throw Error('Unknown registered player.');
      abilityScore(ability);
      if (typeof reference!=='string' || !reference.trim() || reference.length>256)
        throw Error('Supply the verified mint assessment reference.');
      db.prepare('INSERT INTO wage_mint_assessments VALUES(?,?,?,?) ON CONFLICT(mint) DO NOTHING')
        .run(mint,ability,reference,calendar().now);
      const prior=db.prepare('SELECT * FROM wage_mint_assessments WHERE mint=?').get(mint);
      if (prior.ability!==ability || prior.reference!==reference) throw Error('The mint assessment is already recorded.');
      return prior;
    });
  }
  function capture({week,readings}) {
    return atomic(()=>{
      const time=calendar(), mints=roster();
      if (week!==time.week) throw Error('Capture the current absolute game week.');
      if (!Array.isArray(readings) || readings.length!==mints.length) throw Error('Supply one reading for every registered player.');
      const values=new Map(readings.map(row=>[row.mint,abilityScore(row.ability)]));
      const insert=db.prepare('INSERT INTO wage_weekly_ability VALUES(?,?,?,?) ON CONFLICT(mint,week) DO NOTHING');
      const read=db.prepare('SELECT ability FROM wage_weekly_ability WHERE mint=? AND week=?');
      for (const mint of mints) {
        if (!values.has(mint)) throw Error('Supply one reading for every registered player.');
        insert.run(mint,week,values.get(mint),time.now);
        if (read.get(mint,week).ability!==values.get(mint)) throw Error('A different ability is already recorded for this week.');
      }
      return {week,players:mints.length};
    });
  }
  function snapshot(mint,{week,year,now}) {
    const readings=db.prepare('SELECT week,ability FROM wage_weekly_ability WHERE mint=? AND week<=? AND recordedAt<=? ORDER BY week DESC LIMIT 8')
      .all(mint,week,now).reverse();
    const assessment=readings.length ? null : db.prepare('SELECT reference,ability FROM wage_mint_assessments WHERE mint=? AND recordedAt<=?').get(mint,now);
    const current=db.prepare('SELECT annualBB FROM player_wage_rates WHERE mint=? AND year=?').get(mint,year);
    const estimate=readings.length || assessment ? {year:year+1,rule,readings,mintAssessment:assessment,
      ...annualWage(readings.length?readings.map(r=>r.ability):[assessment.ability])} : null;
    return {mint,current:{year,lockedAnnualBB:current?.annualBB ?? null},estimate};
  }
  function estimate(mint) {
    return atomic(()=>{
      if (!roster().includes(mint)) throw Error('Unknown registered player.');
      const result=snapshot(mint,calendar());
      if (!result.estimate) throw Error('A weekly reading or verified mint assessment is required.');
      return result;
    });
  }
  // Called inside the authenticated statement's read transaction. Only the
  // current title owner's club receives amounts. The underlying observations stay private.
  function clubEstimates(club,asOf) {
    const time=calendar(asOf);
    const config=loadConfig();
    const rows=db.prepare(`SELECT p.mint,p.player FROM sporting_players p WHERE p.genesis=? AND p.bb=? AND p.sponsor=?
      AND (SELECT s.buyer FROM sporting_sales s WHERE s.player=p.player AND s.status='finalized'
        ORDER BY s.slot DESC,s.position DESC LIMIT 1)=? ORDER BY p.player`).all(config.genesis,config.bbMint,config.sponsor,club);
    return rows.filter(p=>config.players?.[p.mint]===p.player).map(({mint,player})=>{
      const result=snapshot(mint,time);
      return {player,lockedAnnualBB:result.current.lockedAnnualBB,nextAnnualBB:result.estimate?.annualBB ?? null};
    });
  }
  return {assess,capture,estimate,clubEstimates};
}
