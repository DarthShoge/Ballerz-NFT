import {roleTargets} from './role-capacity.js';

export function compareLoanMinutes(fixtures,role,owed,cutoff) {
  if (!['rotation','regular'].includes(role) || !Number.isInteger(owed) || owed<1 || owed>roleTargets[role])
    throw Error('Enter the minutes still owed at the start of the loan, up to the role target.');
  if (!Number.isSafeInteger(cutoff)) throw Error('Enter the original review cutoff in UTC.');
  let playedMs=0;
  for (const fixture of fixtures) {
    if (!Number.isSafeInteger(fixture.kickoffAt) || !Number.isSafeInteger(fixture.playedMs) || fixture.playedMs<=0)
      throw Error('A fixture is missing verified timing. The comparison is unavailable.');
    if (fixture.kickoffAt<=cutoff) playedMs+=fixture.playedMs;
  }
  return {playedMs,remainingMs:Math.max(0,owed*60000-playedMs)};
}
