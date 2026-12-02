import {roleTargets} from './role-capacity.js';

// Observations are ordered fixture or week outcomes for one promise. Recompute
// from the evidence so correcting an earlier period also corrects its remedy.
export function reviewPromise(role, observations) {
  if (typeof role!=='string' || !Object.hasOwn(roleTargets,role) || !Array.isArray(observations))
    throw Error('Choose a playing role and its review periods.');
  const training=role==='development',target=roleTargets[role];
  const windows=[];
  let eligible=0,credit=0,misses=0;
  for (const {kind,minutes} of observations) {
    if (kind==='injury' || (!training && (kind==='opponent' || kind==='service'))) continue;
    if (training && kind==='trained') credit++;
    else if (!training && kind==='played') {
      if (!Number.isInteger(minutes) || minutes<0 || minutes>90) throw Error('Enter 0 to 90 minutes.');
      credit+=minutes;
    } else if (kind!==(training?'untrained':'own-forfeit')) throw Error('Choose an outcome for this role.');
    eligible++;
    if (eligible===6) {
      const met=credit>=target;
      windows.push({credit,met});
      misses=met?0:misses+1;
      eligible=0;credit=0;
    }
  }
  return {windows,eligible,credit,target,misses};
}
