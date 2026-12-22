export function clubMessage(order){
  const {action,params}=order;
  const message=action==='coachMarket'?
    'Trial coaching rights · '+params.operation+' · '+params.name+' · '+params.price+
    ' test BB · platform share '+params.commission+' test BB. One advisory report per booked week. No token transfer or team authority.':
    action==='squadStaffChange'?
    'Specialist order '+params.ref+' · '+params.operation+'. Only delivered reports cost test BB.':
    action==='squadStaffCap'?'Set weekly specialist limit to '+params.cap+' test BB until changed.':
    action==='squadSpecialist'?
    'Hire '+params.name+' · '+params.duty+' · '+params.term+'. '+params.job+'. '+
    (params.coverage?params.qualification+' · '+params.coverage+' scouting through this game week. '+
      (params.coverage==='generational'?'Bot reveals exact current skills to club readers. Potential remains estimated. ':''):'')+
    'Maximum '+params.maximum+
    ' test BB. '+(params.duty==='delegate'?'Allow one named training session. ':'')+'No renewal or token transfer.':
    action==='squadAssistant'?
    (params.mode==='off'?'Dismiss assistant and stop pending assistant work.':
    'Appoint free Coast assistant for scouting'+(['both','selection'].includes(params.mode)?', automatic starting XI for new fixtures':'')+
    (['both','training'].includes(params.mode)?', automatic focused training each week using all remaining sessions':'')+
    ' until dismissed. No spending, signings or kickoff authority.')+' No tokens will move.':
    action==='squadDraft'?
    'Lock 18 players. Club badge · '+params.badge+'. Spend '+params.spendBB+' test BB. Treasury first claim equals each listed cost. Free players stay club-bound. Unused BB expire. No tokens will move.':
    action==='replaceReservation'?
    'Withdraw the name review for @'+params.previousHandle+' and reserve @'+params.handle+' instead. Registration requires a separate signature. No tokens will move.':
    'Approve this change. No tokens will move.';
  return ['Ballerz club office · local playtest',message,
    JSON.stringify(order,null,2)].join('\n');
}
