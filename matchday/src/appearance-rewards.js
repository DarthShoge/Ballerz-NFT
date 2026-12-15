import {hasStoppage,scorePair,validStoppage} from './match-ruling.js';

// The match service attests eligibility. The settlement operator reads this durable
// state from SQLite, never a score or recipient list supplied by a browser.
export const APPEARANCE_BB = 8_000;

function eligibleSides(state,disruption) {
  const {schedule,result}=state;
  if (!schedule || state.computerAway || state.officeClub || schedule.neutral ||
      (schedule.competition!==undefined && !['league','cup'].includes(schedule.competition)))
    throw new Error('Only scheduled two-manager fixtures qualify.');
  const allowed=side=>{
    if(!schedule.starter && state.kickoffCover===undefined)return true;
    const cover=state.kickoffCover?.[side];
    return cover?.eligible===true && Number.isInteger(cover.need) && cover.need>=0 && cover.need<=2 &&
      (cover.need===0?cover.charge===null:['normal','injury'].includes(cover.charge));
  };
  if (!result) throw new Error('Fixture is not final.');
  const abandoned=['abandoned','double-abandonment'].includes(result.kind);
  if(!abandoned && hasStoppage(result))throw new Error('Unexpected abandonment evidence.');
  if (!Array.isArray(state.plans) || state.plans.length!==2 || !Number.isSafeInteger(schedule.deadlineAt))
    throw new Error('Missing two-club kickoff evidence.');
  const ready=[0,1].filter(side=>state.plans[side] && Number.isSafeInteger(state.receivedAt?.[side]) &&
    state.receivedAt[side]<schedule.deadlineAt);
  // Only the league desk can resolve the last reserve date. Never turn an
  // arbitrary no-contest result into an approval for the legacy payout path.
  if(disruption!==undefined){
    if(schedule.starter===true && result.kind==='no-contest' && result.score===null &&
        typeof disruption==='string' && /^[a-z0-9-]{1,64}$/.test(disruption))return ready.filter(allowed);
    throw new Error('Missing league disruption ruling.');
  }
  if(result.kind==='double-forfeit' && !ready.length && result.score==null)return [];
  if(result.kind==='forfeit' && ready.length===1 &&
      (result.score===undefined || (scorePair(result.score) && result.score[ready[0]]===3 && result.score[1-ready[0]]===0)))
    return ready.filter(allowed);
  if(ready.length!==2)throw new Error('Inconsistent kickoff evidence.');
  if(result.kind===undefined && result.engineVersion && scorePair(result.score))return ready.filter(allowed);
  if(abandoned &&
      Array.isArray(result.abandonmentEligible) && result.abandonmentEligible.length===2 &&
      ready.every(i=>typeof result.abandonmentEligible[i]==='boolean')){
    // Historical engine reports may include the played score but no counts.
    const historical=result.stoppage===undefined && (result.engineVersion===undefined
      ? result.playedScore===undefined : Number.isSafeInteger(result.engineVersion) &&
        result.engineVersion>0 && result.engineVersion<14);
    if(!historical && !validStoppage(result))
      throw new Error('Inconsistent abandonment ruling.');
    return ready.filter(side=>allowed(side) && result.abandonmentEligible[side]);
  }
  throw new Error('Unrecognized result or missing abandonment evidence.');
}

export function appearanceSides(state){
  return eligibleSides(state);
}

export function leagueAppearanceSides(state,incident){
  return eligibleSides(state,incident);
}
