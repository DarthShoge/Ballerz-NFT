// This UTF-8 text is both the review shown to the manager and the wallet payload.
export function loanMessage(terms) {
  return [
    'Ballerz ordinary loan approval v1',
    'Agreement: ' + terms.id,
    'Solana genesis: ' + terms.genesis,
    'Pilot operator: ' + terms.sponsor,
    'BB mint: ' + terms.bbMint,
    'Player: ' + terms.player,
    'Player mint: ' + terms.mint,
    'Finalized purchase: ' + terms.ownershipReference,
    'Parent club and title holder: ' + terms.parent + ' / ' + terms.ownerWallet,
    'Borrowing club and manager: ' + terms.borrower + ' / ' + terms.borrowerWallet,
    'Starts (UTC): ' + new Date(terms.startAt).toISOString(),
    'Ends (UTC, exclusive): ' + new Date(terms.endAt).toISOString(),
    'Parent wage share: ' + (terms.parentWageBps / 100).toFixed(2) + '%',
    'Borrower wage share: ' + (terms.borrowerWageBps / 100).toFixed(2) + '%',
    'Training club during the loan: ' + terms.trainingClubDuringLoan,
    ...(terms.rolePlan?['Borrower role and capacity approval: '+terms.rolePlan,'Review the private plan in My loans before signing.']:[]),
    ...(terms.playingTimePromise ? ['Original signed playing-time promise: '+terms.playingTimePromise,
      'Check the role and target in My loans. The original six-fixture review and any remedy continue through the loan.'] : []),
    ...(terms.developmentPromise ? ['Original signed development promise: '+terms.developmentPromise,
      'Review the matching reference, skill and dates in My loans before signing. Qualifying training counts towards the original four-of-six-week window.'] : []),
    ...(terms.arrearsRecall===true ? ['Arrears recall clause: after four in-game weeks the current parent may request a recall for overdue borrower wages. Full repayment by the settlement cutoff cancels the request.'] : []),
    'Both managers must approve before the start. The parent retains the player title.'
  ].join('\n');
}

export function recallMessage(terms,parent,expiresAt) {
  return ['Ballerz loan recall request v1', 'Request an early return at a reconciled settlement cutoff.',
    'Agreement: '+terms.id, 'Solana genesis: '+terms.genesis, 'Pilot operator: '+terms.sponsor,
    'BB mint: '+terms.bbMint, 'Player mint: '+terms.mint, 'Borrowing club: '+terms.borrower,
    'Current parent: '+parent.club+' / '+parent.wallet, 'Finalized purchase: '+parent.reference,
    'Request expires (UTC): '+new Date(expiresAt).toISOString()].join('\n');
}
