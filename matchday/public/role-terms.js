export function termsMessage(origin,offer) {
  const target=offer.role==='development'?'Train '+offer.skill+' in 4 of 6 eligible game weeks':
    (offer.role==='regular'?360:180)+' minutes per 6 eligible league fixtures (90 maximum per match)';
  return ['Ballerz role contract v1',origin,'Manager: '+offer.wallet,'Club: '+offer.club,
    'Action: '+offer.action,'Player: '+offer.player+' / '+offer.mint,'Role: '+offer.role+' · '+target,
    offer.carry?'Keep the existing deadline, credits and concerns.':'Fresh review starts at activation. Training starts the next game week.',
    'Verified absences and service losses pause the review. Fit own forfeits earn zero.',
    'A shortfall opens a six-period remedy. Two unresolved misses can mean renewal refusal after 72 hours of notice.',
    'After refusal the former group must wait seven real days from expiry to claim.',
    'Role approval only. No token or title transfer.','Exact terms: '+JSON.stringify(offer)].join('\n');
}
