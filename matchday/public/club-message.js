export function clubMessage(order){
  const {action,params}=order;
  const message=action==='replaceReservation'?
    'Withdraw the name review for @'+params.previousHandle+' and reserve @'+params.handle+' instead. Registration requires a separate signature. No tokens will move.':
    'Approve this change. No tokens will move.';
  return ['Ballerz club office · local playtest',message,
    JSON.stringify(order,null,2)].join('\n');
}
