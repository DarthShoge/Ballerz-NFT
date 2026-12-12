import {clubs,formations} from './football.js';
import {capacityPlan,roleTargets} from '../public/role-capacity.js';
import {GAME_WEEK_MS as day} from './world-clock.js';
import {retirementView} from './retirement.js';

export const players=new Map(clubs.flatMap(c=>c.squad.map(p=>[p.id,p])));
export const skillsFor=position=>position==='GK'?['handling','reflexes','passing']:['crossing','firstTouch','passing','finishing','dribbling','tackling'];
export function median(values) {
  if (!values.length || values.some(v=>!Number.isFinite(v) || v<0 || v>1000)) throw Error('Missing verified ability.');
  const sorted=[...values].sort((a,b)=>a-b),n=sorted.length;
  return (sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2;
}

export function minimumRole(age,ability,peers,renewal) {
  const comparison=peers.length?median(peers):null;
  const development=comparison!==null && (ability<comparison || (!renewal && age<=21 && ability<Math.max(...peers)));
  return {age,ability,comparison,peerCount:peers.length,roles:development?['development','rotation','regular']:['rotation','regular']};
}

export function assessment(db,player,club,now,renewal=false) {
  const epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
  const week=1+Math.floor((now-epoch)/day);
  const roster=db.prepare(`WITH latest AS (SELECT p.mint,p.player,s.buyer,
    row_number() OVER (PARTITION BY p.mint ORDER BY s.slot DESC,s.position DESC) AS rank
    FROM sporting_players p JOIN sporting_sales s USING(player) WHERE s.status='finalized')
    SELECT mint,player FROM latest WHERE rank=1 AND (buyer=? OR player=?) ORDER BY mint`).all(club,player);
  const self=roster.find(p=>p.player===player);
  const career=self && retirementView(db,self.mint,now);
  if (!career || career.status!=='active') throw Error('Reconcile the registered age and career year first.');
  const peers=roster.filter(p=>p!==self && players.get(p.player)?.position===players.get(player).position);
  function score({mint}) {
    const readings=db.prepare('SELECT week,ability FROM wage_weekly_ability WHERE mint=? AND week<=? AND recordedAt<=? ORDER BY week DESC LIMIT 8')
      .all(mint,week,now);
    if (renewal) {
      if (readings.length!==8 || readings.some((r,i)=>r.week!==week-i)) throw Error('Eight consecutive weekly readings required for player and peers.');
      return median(readings.map(r=>r.ability));
    }
    const current=db.prepare(`SELECT ability FROM (
      SELECT ability,recordedAt FROM wage_weekly_ability WHERE mint=? AND week<=?
      UNION ALL SELECT ability,recordedAt FROM development_results WHERE mint=?
      UNION ALL SELECT ability,recordedAt FROM wage_mint_assessments WHERE mint=?)
      WHERE recordedAt<=? ORDER BY recordedAt DESC LIMIT 1`).get(mint,week,mint,mint,now);
    return median([current?.ability]);
  }
  return {...minimumRole(career.age,score(self),peers.map(score),renewal),week,position:players.get(player).position};
}

// Try every legal shape. The formation selected in a manager's draft cannot create a binding ban.
export function opportunity(rows) {
  let best;
  for (const [formation,shape] of Object.entries(formations)) {
    const {minutes,training}=capacityPlan(rows,shape);
    if (minutes.required!==minutes.assigned || training.required!==training.assigned) continue;
    const plan={formation,minutesLeft:5940-minutes.required,slotsLeft:36-training.required,tight:minutes.tight||training.tight};
    if (!best || !plan.tight) best=plan;
    if (!plan.tight) break;
  }
  return best;
}

export function commitment(id,player,role) {
  return {id,positions:[players.get(player).position],role,start:1};
}

export function renewalOutcome(progress,notice,expiry,now) {
  if (!notice || notice.at>expiry-3*day || now<expiry) throw Error('Allow the full 72-hour notice before expiry.');
  if (progress.pending) throw Error('Resolve the pending review evidence before deciding.');
  return notice.misses>=2 && progress.misses>=2 && progress.windows.slice(notice.completed).every(w=>!w.met)
    && progress.windows.slice(notice.completed-2,notice.completed).length===2
    && progress.windows.slice(notice.completed-2,notice.completed).every(w=>!w.met) ? 'refused':'eligible';
}

export function canClaim(outcome,sameGroup,expiry,now) {
  return now>=expiry && (outcome==='expired' || outcome==='refused' && (!sameGroup || now>=expiry+7*day));
}

export function loanOpportunity(progress) {
  if (progress.pending) throw Error('Resolve incomplete evidence before offering a remedy loan.');
  return progress.role?{role:progress.role,target:roleTargets[progress.role],remainingMs:progress.remainingMs,periods:6-progress.fixtures}:
    {role:'development',target:4,skill:progress.skill,remainingWeeks:progress.current.remainingWeeks,periods:6-progress.current.elapsed};
}
