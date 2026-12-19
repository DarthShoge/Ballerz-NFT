export function clubMessage(order){
  const {action,params}=order;
  const message=action==='squadDraft'?
    'Lock 18 players. Club badge · '+params.badge+'. Spend '+params.spendBB+' test BB. Treasury first claim equals each listed cost. Free players stay club-bound. Unused BB expire. No tokens will move.':
    action==='replaceReservation'?
    'Withdraw the name review for @'+params.previousHandle+' and reserve @'+params.handle+' instead. Registration requires a separate signature. No tokens will move.':
    'Approve this change. No tokens will move.';
  return ['Ballerz club office · local playtest',message,
    JSON.stringify(order,null,2)].join('\n');
}
