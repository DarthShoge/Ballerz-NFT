// The match service attests eligibility. The settlement operator reads this durable
// state from SQLite, never a score or recipient list supplied by a browser.
export const APPEARANCE_BB = 8_000;

export function appearanceSides(state) {
  if (!state.schedule || state.computerAway) throw new Error('Only scheduled two-manager fixtures qualify.');
  const allowed=side=>{
    if(!state.schedule.starter && state.kickoffCover===undefined)return true;
    const cover=state.kickoffCover?.[side];
    return cover?.eligible===true && Number.isInteger(cover.need) && cover.need>=0 && cover.need<=2 &&
      (cover.need===0?cover.charge===null:['normal','injury'].includes(cover.charge));
  };
  const result = state.result;
  if (!result) throw new Error('Fixture is not final.');
  if (!Array.isArray(state.plans) || state.plans.length !== 2 || !Number.isSafeInteger(state.schedule.deadlineAt))
    throw new Error('Missing two-club kickoff evidence.');
  const ready = [0, 1].map(side => Boolean(state.plans[side])
    && Number.isSafeInteger(state.receivedAt?.[side])
    && state.receivedAt[side] < state.schedule.deadlineAt);
  if (result.kind === 'double-forfeit' && ready.every(value => !value)) return [];
  if (result.kind === 'forfeit' && ready.filter(Boolean).length === 1) return [ready.indexOf(true)].filter(allowed);
  if (!ready.every(Boolean)) throw new Error('Inconsistent kickoff evidence.');
  if (!result.kind && result.engineVersion && Array.isArray(result.score) && result.score.length === 2
      && [0, 1].every(i => Number.isSafeInteger(result.score[i]) && result.score[i] >= 0)) return [0, 1].filter(allowed);
  if (['abandoned', 'double-abandonment'].includes(result.kind)
      && result.abandonmentEligible?.length === 2 && result.abandonmentEligible.every(x => typeof x === 'boolean')) {
    return [0, 1].filter(side => allowed(side) && result.abandonmentEligible[side]);
  }
  throw new Error('Unrecognized result or missing abandonment evidence.');
}
