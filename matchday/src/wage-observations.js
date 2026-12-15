import { GAME_WEEK_MS,GAME_YEAR_MS,worldDate } from './world-clock.js';
import { developmentAbility } from './development-ability.js';
import { retirementView } from './retirement.js';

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

export function ensureWageRates(db){
  db.exec(`CREATE TABLE IF NOT EXISTS player_wage_rates (
    mint TEXT NOT NULL, year INTEGER NOT NULL, startAt INTEGER NOT NULL,
    annualBB INTEGER NOT NULL CHECK(annualBB >= 0), PRIMARY KEY(mint,year)) STRICT;
    CREATE TABLE IF NOT EXISTS player_wage_proofs(
      mint TEXT NOT NULL, year INTEGER NOT NULL, evidence TEXT NOT NULL,
      PRIMARY KEY(mint,year), FOREIGN KEY(mint,year) REFERENCES player_wage_rates(mint,year)) STRICT;`);
}

// Private operator inputs. Weekly observations are keyed by the permanent title,
// independent of ownership, team selection, temporary condition and loan status.
export function wageObservations(db,loadConfig,clock=Date.now) {
  const development=developmentAbility(db);
  ensureWageRates(db);
  function calendar(now=clock()) {
    const start=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(now) || now<start)
      throw Error('A started shared world clock is required.');
    return {start,now,week:1+Math.floor((now-start)/GAME_WEEK_MS),year:worldDate(start,now).year};
  }
  function registered() {
    const config=loadConfig();
    const rows=db.prepare(`SELECT p.*,min(max(s.effectiveAt,s.observedAt)) AS registeredAt
      FROM sporting_players p JOIN sporting_sales s USING(player) WHERE s.status='finalized' GROUP BY p.mint ORDER BY p.mint`).all();
    if (rows.some(p=>!Number.isSafeInteger(p.registeredAt) || config.players?.[p.mint]!==p.player || p.genesis!==config.genesis ||
        p.bb!==config.bbMint || p.sponsor!==config.sponsor))
      throw Error('Verify the registered player bindings for this pilot.');
    return rows;
  }
  function roster() {
    const rows=registered();
    if (!rows.length) throw Error('Verify the registered player bindings for this pilot.');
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
        if (!read.get(mint,week) && db.prepare('SELECT 1 FROM wage_capture_progress WHERE mint=?').get(mint))
          throw Error('This title already uses automatic weekly capture.');
        insert.run(mint,week,values.get(mint),time.now);
        if (read.get(mint,week).ability!==values.get(mint)) throw Error('A different ability is already recorded for this week.');
      }
      return {week,players:mints.length};
    });
  }
  function captureDue() {
    return atomic(()=>{
      const time=calendar(), rows=registered();
      let written=0, missing=0;
      for (const row of rows) {
        const result=development.sample(row.mint,row.registeredAt,time);
        written+=result.written;
        if (result.missing) missing++;
      }
      return {week:time.week,players:rows.length,written,missing};
    });
  }
  // A live estimate or new publication must not silently drop evidence when
  // the host clock steps backwards. Historical statements retain their cutoff.
  function currentEvidenceTime(mint) {
    const time=calendar();
    const ahead=db.prepare(`SELECT 1 FROM wage_weekly_ability WHERE mint=? AND recordedAt>?
      UNION ALL SELECT 1 FROM wage_mint_assessments WHERE mint=? AND recordedAt>?
      UNION ALL SELECT 1 FROM player_wage_proofs WHERE mint=? AND json_extract(evidence,'$.publishedAt')>?
      LIMIT 1`).get(mint,time.now,mint,time.now,mint,time.now);
    if(ahead)throw Error('Clock is behind recorded wage evidence. Reconcile the clock before continuing.');
    return time;
  }
  function inputs(mint,{week,now}) {
    const readings=db.prepare(`SELECT w.week,w.ability,w.recordedAt,s.sampledAt,s.source,s.reference,s.sourceAt
      FROM wage_weekly_ability w LEFT JOIN wage_sample_sources s USING(mint,week)
      WHERE w.mint=? AND w.week<=? AND w.recordedAt<=? ORDER BY w.week DESC LIMIT 8`)
      .all(mint,week,now).reverse().map(row=>row.source ? row : {week:row.week,ability:row.ability,recordedAt:row.recordedAt});
    const assessment=readings.length ? null : mintAssessment(mint,now);
    if (!readings.length && !assessment) return null;
    return {rule,readings,mintAssessment:assessment,...annualWage(readings.length?readings.map(r=>r.ability):[assessment.ability])};
  }
  function mintAssessment(mint,asOf) {
    return db.prepare('SELECT reference,ability,recordedAt FROM wage_mint_assessments WHERE mint=? AND recordedAt<=?').get(mint,asOf);
  }
  function snapshot(mint,time) {
    const {year}=time;
    const published=db.prepare(`SELECT r.annualBB FROM player_wage_rates r LEFT JOIN player_wage_proofs e USING(mint,year)
      WHERE r.mint=? AND r.year=? AND (e.evidence IS NULL OR json_extract(e.evidence,'$.publishedAt')<=?)`);
    const next=published.get(mint,year+1,time.now);
    const current=published.get(mint,year,time.now);
    const basis=next ? null : inputs(mint,time);
    return {mint,current:{year,lockedAnnualBB:current?.annualBB ?? null},nextLockedAnnualBB:next?.annualBB ?? null,
      estimate:basis && {...basis,year:year+1}};
  }
  function identity(mint,year) {
    if (!Number.isSafeInteger(year) || year<1) throw Error('Choose a positive wage year.');
    const config=loadConfig();
    const player=config.players?.[mint];
    if (!player || !db.prepare(`SELECT 1 FROM sporting_players p WHERE mint=? AND player=? AND genesis=? AND bb=? AND sponsor=?
      AND EXISTS(SELECT 1 FROM sporting_sales s WHERE s.player=p.player AND s.status='finalized')`)
      .get(mint,player,config.genesis,config.bbMint,config.sponsor)) throw Error('Choose a registered player in this pilot.');
    return {mint,player,genesis:config.genesis,bbMint:config.bbMint,sponsor:config.sponsor};
  }
  function stored(mint,year) {
    const row=db.prepare(`SELECT r.year,r.startAt,r.annualBB,e.evidence FROM player_wage_rates r
      LEFT JOIN player_wage_proofs e USING(mint,year) WHERE r.mint=? AND r.year=?`).get(mint,year);
    return row && {...row,evidence:row.evidence && JSON.parse(row.evidence)};
  }
  function evidence({mint,year}) {
    identity(mint,year);
    const row=stored(mint,year);
    if (!row) throw Error('No published wage for this year.');
    return row;
  }
  function lock(request) {
    const {mint,year,annualBB}=request;
    if (Object.keys(request).some(k=>!['mint','year','annualBB'].includes(k)) ||
        (annualBB!==undefined && (!Number.isSafeInteger(annualBB) || annualBB<0)))
      throw Error('Supply the mint, wage year and optionally an expected whole-BB amount.');
    return atomic(()=>{
      const market=identity(mint,year);
      const previous=stored(mint,year);
      if (previous) {
        if (annualBB!==undefined && previous.annualBB!==annualBB) throw Error('The published wage is locked.');
        return previous;
      }
      const time=currentEvidenceTime(mint);
      if (year!==time.year && year!==time.year+1) throw Error('Publish for the current or next wage year.');
      const progress=db.prepare('SELECT week FROM wage_capture_progress WHERE mint=?').get(mint);
      if (year===time.year+1 && progress && progress.week<time.week)
        throw Error('Complete the due weekly ability capture before publishing next year’s wage.');
      const startAt=time.start+(year-1)*GAME_YEAR_MS;
      let cutoffAt=Math.min(time.now,startAt-1);
      let basis=inputs(mint,{now:cutoffAt,week:1+Math.floor((cutoffAt-time.start)/GAME_WEEK_MS)});
      let source=year===time.year?'rollover':'advance publication';
      if (!basis && year===time.year) {
        // First registration can happen after rollover. Only its verified mint
        // assessment may set the initial rate in that case.
        const first=db.prepare(`SELECT MIN(effectiveAt) AS at FROM sporting_sales WHERE player=? AND status='finalized'`).get(market.player);
        const prior=db.prepare('SELECT 1 FROM player_wage_rates WHERE mint=? AND year<?').get(mint,year);
        const assessment=mintAssessment(mint,time.now);
        if (!prior && assessment && (year===1 || first.at>=startAt)) {
          cutoffAt=time.now;
          source='initial mint assessment';
          basis={rule,readings:[],mintAssessment:assessment,...annualWage([assessment.ability])};
        }
      }
      if (!basis) throw Error('No eligible wage evidence at the publication cutoff.');
      if (annualBB!==undefined && annualBB!==basis.annualBB) throw Error('Expected amount differs from the calculated wage.');
      const proof={...market,year,startAt,publishedAt:time.now,cutoffAt,source,
        anchors:rates.map((bb,i)=>({ability:i*250,annualBB:bb})),...basis};
      db.prepare('INSERT INTO player_wage_rates VALUES(?,?,?,?)').run(mint,year,startAt,basis.annualBB);
      db.prepare('INSERT INTO player_wage_proofs VALUES(?,?,?)').run(mint,year,JSON.stringify(proof));
      return stored(mint,year);
    });
  }
  function estimate(mint) {
    return atomic(()=>{
      if (!roster().includes(mint)) throw Error('Unknown registered player.');
      const result=snapshot(mint,currentEvidenceTime(mint));
      if (!result.estimate && result.nextLockedAnnualBB===null) throw Error('A weekly reading or verified mint assessment is required.');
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
      const career=retirementView(db,mint,asOf);
      return {player,...(career && {career}),lockedAnnualBB:result.current.lockedAnnualBB,nextLockedAnnualBB:result.nextLockedAnnualBB,
        nextAnnualBB:result.nextLockedAnnualBB ?? result.estimate?.annualBB ?? null};
    });
  }
  return {assess,capture,captureDue,estimate,clubEstimates,lock,evidence};
}
