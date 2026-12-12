import {clubs} from './football.js';
import {GAME_WEEK_MS} from './world-clock.js';
import {roleCatalog} from './match-roles.js';
import {appearanceSides} from './appearance-rewards.js';
import {initPlayingTime,recordPlayingTime} from './playing-time-progress.js';

const weeklyLimitMs=90*60000;
const skills={
  goalkeeper:['positioning','decisions'], centreBack:['positioning','decisions'],
  fullBack:['positioning','offBall'], wingBack:['offBall','decisions'],
  defensiveMidfield:['positioning','decisions'], centralMidfield:['vision','decisions'],
  attackingMidfield:['offBall','vision'], wideMidfield:['offBall','decisions'],
  wideForward:['offBall','decisions'], striker:['offBall','decisions']
};

// Proportional allocation across all verified roles is independent of fixture
// arrival order. Distribute residual milliseconds by largest remainder.
export function weeklyExperience(rows) {
  const playedMs=rows.reduce((sum,row)=>sum+row.playedMs,0);
  const creditedMs=Math.min(weeklyLimitMs,playedMs);
  const roles=rows.map(({family,role,playedMs:duration})=>{
    const scaled=BigInt(duration)*BigInt(creditedMs);
    return {family,role,skills:skills[family],playedMs:duration,creditedMs:Number(scaled/BigInt(playedMs)),
      remainder:Number(scaled%BigInt(playedMs))};
  });
  roles.sort((a,b)=>b.remainder-a.remainder || a.family.localeCompare(b.family,'en') || a.role.localeCompare(b.role,'en'));
  const residual=creditedMs-roles.reduce((sum,r)=>sum+r.creditedMs,0);
  for (let i=0;i<residual;i++) roles[i].creditedMs++;
  return {playedMs,creditedMs,roles:roles.map(({remainder,...r})=>r)};
}

export function leagueExperience(db) {
  initPlayingTime(db);
  db.exec(`CREATE TABLE IF NOT EXISTS league_role_time(
    fixture TEXT NOT NULL,mint TEXT NOT NULL,weekStart INTEGER NOT NULL,club TEXT NOT NULL,
    family TEXT NOT NULL,role TEXT NOT NULL,playedMs INTEGER NOT NULL CHECK(playedMs>0),
    PRIMARY KEY(fixture,mint,family,role)) STRICT;
    CREATE INDEX IF NOT EXISTS league_experience_week ON league_role_time(mint,weekStart);
    CREATE TABLE IF NOT EXISTS loan_unused_bench(
      fixture TEXT NOT NULL,mint TEXT NOT NULL,agreement TEXT NOT NULL,club TEXT NOT NULL,kickoffAt INTEGER NOT NULL,
      PRIMARY KEY(fixture,mint)) STRICT;
    CREATE INDEX IF NOT EXISTS loan_unused_agreement ON loan_unused_bench(agreement,mint,club);`);
  const title=db.prepare(`SELECT p.mint FROM sporting_players p JOIN sporting_sales s USING(player)
    WHERE p.player=? AND s.reference=? AND s.status='finalized' AND s.effectiveAt<? AND s.observedAt<?`);
  const save=db.prepare('INSERT INTO league_role_time VALUES(?,?,?,?,?,?,?)');
  let saveUnused;
  const durations=db.prepare(`SELECT family,role,sum(playedMs) AS playedMs FROM league_role_time
    WHERE mint=? AND weekStart=? GROUP BY family,role`);
  function recordRoles(id,state,bench) {
    const {schedule,result}=state;
    if (!state.appearanceApproval || schedule?.competition!=='league' || schedule.playtestKickoffAt!==undefined || state.computerAway ||
        !result?.engineVersion || !result.performances || (result.kind && !['abandoned','double-abandonment'].includes(result.kind))) return;
    const epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
    if (!Number.isSafeInteger(epoch) || schedule.kickoffAt<epoch) throw Error('Missing league game clock.');
    const weekStart=epoch+Math.floor((schedule.kickoffAt-epoch)/GAME_WEEK_MS)*GAME_WEEK_MS;
    for (const [player,registration] of Object.entries(state.registrations ?? {})) {
      if (!registration.reference || registration.returnPending || registration.suspended) continue;
      const side=clubs.findIndex(c=>c.id===registration.club);
      const appearance=result.performances[side]?.find(p=>p.playerId===player);
      if (registration.loan && !registration.disciplinePending && bench?.[side]?.includes(player)) {
        const binding=title.get(player,registration.reference,schedule.deadlineAt,schedule.deadlineAt);
        if (binding && db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='loan_agreements'").get()) {
          saveUnused??=db.prepare(`INSERT INTO loan_unused_bench SELECT ?,mint,id,?,? FROM loan_agreements
            WHERE id=? AND mint=? AND json_extract(terms,'$.player')=? AND json_extract(terms,'$.borrower')=?
            AND confirmedAt<? AND startAt<? AND endAt>=? ON CONFLICT(fixture,mint) DO NOTHING`);
          const lock=schedule.deadlineAt;
          saveUnused.run(id,registration.club,schedule.kickoffAt,registration.loan,binding.mint,player,registration.club,lock,lock,lock);
        }
      }
      if (!appearance?.roleTimeMs) continue;
      const binding=title.get(player,registration.reference,schedule.deadlineAt,schedule.deadlineAt);
      if (!binding) continue;
      const totalMs=Object.values(appearance.roleTimeMs).reduce((total,ms)=>total+ms,0);
      if (!Number.isSafeInteger(totalMs) || !Number.isSafeInteger(appearance.minutes) ||
          Math.abs(appearance.minutes*60000-totalMs)>30001) throw Error('League role time differs from time on the pitch.');
      for (const [key,ms] of Object.entries(appearance.roleTimeMs)) {
        if (!ms) continue;
        const [family,role]=key.split('/');
        // A wide centre-back is a tactical variant of the centre-back slot.
        const options=roleCatalog[family],wide=family==='centreBack' && roleCatalog.wideCentreBack;
        if (!skills[family] || !Number.isSafeInteger(ms) || ms<0 ||
            ![options,wide].some(o=>o && (Object.hasOwn(o.inPossession,role) || Object.hasOwn(o.outOfPossession,role))))
          throw Error('Invalid league role time in the match report.');
        save.run(id,binding.mint,weekStart,registration.club,family,role,ms);
      }
    }
  }
  function record(id,state) {
    const bench=state.result && confirmedBench(state);
    recordRoles(id,state,bench);
    recordPlayingTime(db,id,state,bench);
  }
  return {record,week:(mint,start)=>weeklyExperience(durations.all(mint,start))};
}

// A missing appearance alone cannot establish an unused substitute.
function confirmedBench(state) {
  const {result,plans}=state;
  if (result.kind || !Array.isArray(plans) || plans.length!==2 || !Array.isArray(result.unusedBench) ||
      result.unusedBench.length!==2 || result.performances?.length!==2) return;
  try {if (appearanceSides(state).length!==2) return;} catch {return;}
  const seen=new Set();
  for (let i=0;i<2;i++) {
    const rows=result.performances[i],xi=plans[i]?.xi,bench=result.unusedBench[i];
    if (!Array.isArray(rows) || !Array.isArray(xi) || xi.length!==11 || new Set(xi).size!==11 || !Array.isArray(bench)) return;
    const played=rows.map(p=>p?.playerId);
    if (!xi.every(id=>played.includes(id))) return;
    for (const id of [...played,...bench]) {
      if (typeof id!=='string' || !id || seen.has(id)) return;
      seen.add(id);
    }
  }
  return result.unusedBench;
}
