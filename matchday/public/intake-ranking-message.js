export function rankingMessage(pool,request,wallet) {
  const terms=request.choices.map(mint=>{
    const player=pool.prospects.find(p=>p.mint===mint);
    return [mint,player.fee,player.afterCredit,player.wages];
  });
  return ['Ballerz youth intake ranking playtest v1','Approve the order below for this allocation rehearsal.',
    'Network '+pool.genesis,'Treasury '+pool.treasury,'Draw '+pool.seed,'Opens '+pool.opensAt,'Closes '+pool.closesAt,
    'Club '+request.club,'Manager '+wallet,'Retirement claim '+request.claim,'Revision '+request.revision,
    'Choices in order [prospect mint, published fee BB, fee after credit BB, full wages BB]',
    ...terms.map(row=>JSON.stringify(row))].join('\n');
}
