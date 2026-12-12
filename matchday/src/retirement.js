import {randomInt} from 'node:crypto';
import {paid,rights} from './paid-records.js';
import {clubs} from './football.js';
import {GAME_YEAR_MS, worldDate} from './world-clock.js';

const squad = new Map(clubs.flatMap(club => club.squad.map(player => [player.id, player])));
export const retirementPercentages = Object.freeze([5, 10, 20, 35, 55, 75, 100]);
export function retirementRisk(age, keeper) {
  const index = age - (keeper ? 35 : 32);
  return index < 0 ? 0 : retirementPercentages[Math.min(index, retirementPercentages.length - 1)];
}

export function serviceChecks(years, appearances, seasons, playedMs) {
  const qualifies = years >= 5 && appearances >= 60 && seasons >= 3;
  return {qualifies, qualifiesWithMinutes: qualifies && playedMs >= 2700 * 60000};
}

export function retirementService(db, mint, epoch, cutoff, asOf = cutoff) {
  const sales = db.prepare(`SELECT s.reference,s.buyer,s.effectiveAt,s.slot,s.position FROM sporting_sales s
    JOIN sporting_players p USING(player) WHERE p.mint=? AND s.status='finalized' AND s.effectiveAt<?
    ORDER BY s.slot,s.position`).all(mint, cutoff);
  const owner = sales.at(-1);
  if (!owner) return null;
  const term=paid(db,mint);
  if(term && !rights(term.s,asOf).play)
    return {club:null,years:0,appearances:0,seasons:0,playedMs:0,...serviceChecks(0,0,0,0)};
  const gap=term && db.prepare("SELECT max(effectiveAt) AS at FROM paid_history WHERE mint=? AND action='draw' AND effectiveAt<? AND json_extract(state,'$.mode')='active'").get(mint,cutoff).at;
  let start = sales.length - 1;
  while (start > 0 && sales[start - 1].buyer === owner.buyer && (!gap || sales[start-1].effectiveAt>=gap)) start--;
  const since = sales[start];
  // Actual time, before the development cap. A fixture can have several roles.
  // Bind the lineup's sale to the present spell, including sales back to a former club.
  const appearances = db.prepare(`SELECT json_extract(f.state,'$.schedule.kickoffAt') AS kickoff, SUM(t.playedMs) AS ms
    FROM league_role_time t JOIN fixtures f ON f.id=t.fixture JOIN sporting_players p ON p.mint=t.mint
    JOIN json_each(f.state,'$.registrations') reg ON reg.key=p.player
    JOIN sporting_sales s ON s.reference=json_extract(reg.value,'$.reference') AND s.player=p.player
    WHERE t.mint=? AND t.club=? AND s.status='finalized' AND s.buyer=t.club AND (s.slot,s.position)>=(?,?)
    AND json_extract(f.state,'$.schedule.kickoffAt')>=? AND json_extract(f.state,'$.schedule.kickoffAt')<?
    GROUP BY t.fixture HAVING SUM(t.playedMs)>0`).all(mint, owner.buyer, since.slot, since.position, Math.max(epoch,since.effectiveAt), cutoff);
  const years = Math.floor((asOf - Math.max(epoch,since.effectiveAt)) / GAME_YEAR_MS);
  const seasons = new Set(appearances.map(row => worldDate(epoch,row.kickoff).year)).size;
  const playedMs = appearances.reduce((sum, row) => sum + row.ms, 0);
  return {club:owner.buyer, years, appearances:appearances.length, seasons, playedMs,
    ...serviceChecks(years,appearances.length,seasons,playedMs)};
}

export function retirementView(db, mint, now) {
  // Purchase recovery can open an older sporting file read-only before migration.
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='career_enrolments'").get()) return null;
  const profile = db.prepare('SELECT * FROM career_enrolments WHERE mint=?').get(mint);
  if (!profile) return null;
  const epoch = db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
  const year = worldDate(epoch,now)?.year;
  if (!year || year < profile.firstYear) return null;
  const last = db.prepare('SELECT year,retired,service FROM career_year_ends WHERE mint=? ORDER BY year DESC LIMIT 1').get(mint);
  if (last?.retired) return {status:'retired',year:last.year,age:profile.firstAge + last.year - profile.firstYear,
    percent:0,service:JSON.parse(last.service)};
  const pending = (last?.year ?? profile.firstYear - 1) + 1 < year;
  const age = profile.firstAge + year - profile.firstYear;
  return {status:pending ? 'awaiting settlement' : 'active', year, age,
    percent:pending ? null : retirementRisk(age,Boolean(profile.keeper)), service:retirementService(db,mint,epoch,now+1,now)};
}

export function retirementPilot(db, clock = Date.now, draw = randomInt) {
  db.exec(`CREATE TABLE IF NOT EXISTS career_enrolments(mint TEXT PRIMARY KEY,firstYear INTEGER NOT NULL,
      firstAge INTEGER NOT NULL CHECK(firstAge BETWEEN 1 AND 100),keeper INTEGER NOT NULL CHECK(keeper IN (0,1))) STRICT;
    CREATE TABLE IF NOT EXISTS career_year_ends(mint TEXT NOT NULL,year INTEGER NOT NULL,age INTEGER NOT NULL,
      percent INTEGER NOT NULL CHECK(percent BETWEEN 0 AND 100),retired INTEGER NOT NULL CHECK(retired IN (0,1)),
      service TEXT NOT NULL,PRIMARY KEY(mint,year)) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS one_retirement_per_title ON career_year_ends(mint) WHERE retired=1;
    CREATE VIEW IF NOT EXISTS regular_youth_credits AS SELECT y.mint,y.year AS earnedYear,
      json_extract(y.service,'$.club') AS club,p.genesis,p.bb,p.sponsor
      FROM career_year_ends y JOIN sporting_players p USING(mint)
      WHERE y.retired=1 AND json_type(y.service,'$.qualifies')='true';`);
  function transaction(mode, work) {
    db.exec('BEGIN '+mode);
    try { const value=work(); db.exec('COMMIT'); return value; }
    catch (error) {db.exec('ROLLBACK'); throw error;}
  }
  function calendar() {
    const now=clock(), epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
    if (!Number.isSafeInteger(epoch) || now<epoch) throw Error('The shared season must have started.');
    return {epoch,now,year:worldDate(epoch,now).year};
  }
  return {
    enrol(mint, firstYear, firstAge) {
      return transaction('IMMEDIATE',()=>{
        const {year,now}=calendar();
        const current=db.prepare('SELECT * FROM career_enrolments WHERE mint=?').get(mint);
        if (current && current.firstYear===firstYear && current.firstAge===firstAge) return;
        if (current || firstYear!==year || !Number.isSafeInteger(firstAge) || firstAge<1 || firstAge>100)
          throw Error('Supply an immutable age at the end of the current game year.');
        const title=db.prepare(`SELECT p.player FROM sporting_players p JOIN sporting_sales s USING(player)
          WHERE p.mint=? AND s.status='finalized' AND s.effectiveAt<=?`).get(mint,now);
        const player=squad.get(title?.player);
        if (!player) throw Error('A finalized registered player is required.');
        db.prepare('INSERT INTO career_enrolments VALUES(?,?,?,?)').run(mint,year,firstAge,Number(player.position==='GK'));
      });
    },
    settleDue() {
      return transaction('IMMEDIATE',()=>{
        const {epoch,year}=calendar();
        const profiles=db.prepare(`SELECT e.*,MAX(y.year) AS lastYear FROM career_enrolments e
          LEFT JOIN career_year_ends y USING(mint) GROUP BY e.mint
          HAVING COALESCE(MAX(y.retired),0)=0 AND COALESCE(MAX(y.year)+1,e.firstYear)<?`).all(year);
        let written=0;
        for (const p of profiles) {
          const unsettled=db.prepare(`SELECT 1 FROM sporting_players p JOIN sporting_sales s USING(player)
            WHERE p.mint=? AND s.status IN ('pending','approved') LIMIT 1`).get(p.mint);
          if (unsettled) continue;
          for (let due=(p.lastYear ?? p.firstYear-1)+1;due<year;due++) {
            const cutoff=epoch+due*GAME_YEAR_MS;
            const unfinished=db.prepare(`SELECT 1 FROM fixtures f, json_each(f.state,'$.registrations') r
              JOIN sporting_players p ON p.player=r.key WHERE p.mint=?
              AND json_extract(f.state,'$.result') IS NULL AND json_extract(f.state,'$.appearanceApproval') IS NOT NULL
              AND json_extract(f.state,'$.schedule.competition')='league'
              AND json_extract(f.state,'$.schedule.kickoffAt')<? LIMIT 1`).get(p.mint,cutoff);
            if (unfinished) break;
            const age=p.firstAge+due-p.firstYear, percent=retirementRisk(age,Boolean(p.keeper));
            const service=retirementService(db,p.mint,epoch,cutoff);
            const retired=percent===100 || (percent>0 && draw(100)<percent);
            db.prepare('INSERT INTO career_year_ends VALUES(?,?,?,?,?,?)')
              .run(p.mint,due,age,percent,Number(retired),JSON.stringify(service));
            written++;
            if (retired) break;
          }
        }
        return written;
      });
    },
    player(id) {
      return transaction('DEFERRED',()=>{
        const title=db.prepare('SELECT mint FROM sporting_players WHERE player=?').get(id);
        return title ? retirementView(db,title.mint,clock()) : null;
      });
    }
  };
}
