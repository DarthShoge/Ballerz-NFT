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
