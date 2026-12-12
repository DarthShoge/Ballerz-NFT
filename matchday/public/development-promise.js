// Freeze the v1 signed terms independently of subsequent planner tuning.
export const playingTargetsV1=Object.freeze({rotation:180,regular:360});

export function rolePromiseMessage(origin,p) {
  if (!Object.hasOwn(p,'role')) return developmentPromiseMessage(origin,p);
  if (p.role!=='regular' && p.role!=='rotation') throw Error('Unknown playing role.');
  return ['Ballerz playing role promise v1',origin,'Manager: '+p.wallet,'Parent club: '+p.club,
    'Solana genesis: '+p.genesis,'Pilot operator: '+p.sponsor,'BB mint: '+p.bbMint,
    'Player: '+p.player,'Player mint: '+p.mint,'Finalized purchase: '+p.reference,
    'Role: '+p.role,'Target: '+playingTargetsV1[p.role]+' league minutes over 6 eligible fixtures.',
    'Accept before (UTC): '+new Date(p.validUntil).toISOString(),
    'Start with the first eligible team-sheet lock after acceptance. Count up to 90 minutes per fixture.',
    'Verified injury and opponent forfeits pause the review. A fit player earns zero for an own forfeit or unused bench place.',
    'Missing evidence or an unresolved fixture holds the review open.',
    'After a shortfall the same target applies over the next 6 eligible fixtures. A loan or return never resets progress.',
    'Pilot promise. No transfer, wage payment or automatic renewal decision.'].join('\n');
}

// The same bytes are displayed by the wallet and verified by the loan desk.
export function developmentPromiseMessage(origin,p) {
  return ['Ballerz development role promise v1',origin,'Manager: '+p.wallet,'Parent club: '+p.club,
    'Solana genesis: '+p.genesis,'Pilot operator: '+p.sponsor,'BB mint: '+p.bbMint,
    'Player: '+p.player,'Player mint: '+p.mint,'Finalized purchase: '+p.reference,
    'Qualifying focused skill: '+p.skill,'Target: completed training in 4 distinct eligible game weeks out of 6.',
    'First week (UTC): '+new Date(p.startWeek).toISOString(),
    'Six-week boundary (UTC, exclusive, before any verified pauses): '+new Date(p.endWeek).toISOString(),
    'If the first review is missed, the remedy target is 4 of the next 6 eligible weeks with the same skill.',
    'Verified full-week training absences pause the review. A loan or return does not restart either window.',
    'Qualifying work follows the player into a linked loan. One credit per game week across clubs.',
    'Pilot promise. No transfer, wage payment or automatic renewal decision.'].join('\n');
}
