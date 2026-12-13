export function clubMessage(order){
  return ['Ballerz club office · local playtest','Approve this change. No tokens will move.',
    JSON.stringify(order,null,2)].join('\n');
}
