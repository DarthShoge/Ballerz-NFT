export function weekMessage(order){
  return ['Ballerz weekly training v1','No tokens will move.',
    order.action==='stop'?'Stop this plan and cancel its uncompleted session.':
      order.repeat?'Reserve this week and repeat every game week until stopped or training control changes.':
        'Reserve one session this week.',
    JSON.stringify(order,null,2)].join('\n');
}
