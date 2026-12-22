export function clubMessage(order){
  const {action,params}=order;
  const message=action==='staffResponse'?'Staff decision for '+params.name+' · '+params.choice+
    '. Weekly test BB '+params.oldWage+' to '+params.newWage+'. No tokens move.':
    action==='negotiateStaff'?
    (params.starts==='0'?'Hire ':'Submit or replace a binding offer for ')+params.name+' at '+params.wage+
    ' test BB per week for '+params.weeks+' weeks. Total '+params.total+' test BB. '+
    (params.starts==='0'?'Starts immediately.':'Post and wages reserved. Staff decide at '+new Date(Number(params.starts)).toUTCString()+'.')+
    ' No token transfer.':
    action==='hireStaff'?'Hire '+params.name+' for '+params.weeks+' game weeks at '+params.wage+
    ' test BB per week. Total commitment '+params.total+' test BB. Fixed term, no renewal or token transfer.':
    action==='staffScout'?params.scout+' will observe one reserve for '+params.hours+' hours. No additional payment.':
    action==='staffClinic'?params.coach+' will replace selected plans with '+params.goal+'. No sessions booked or extra payment.':
    action==='specialistClinic'?'Replace selected plans with a '+params.coach+' clinic. No sessions booked or payment.':
    action==='academyScout'?'Observe one registered reserve for '+params.hours+' hours. No signing or payment.':
    action==='facilityUpgrade'?
    'Build '+params.kind+' level '+params.level+' in '+params.hours+' hours. Spend '+params.costBB+' of '+params.remainingBB+' facilities test BB now. No tokens move.':
    action==='facilityPlan'?'Update private '+params.kind+' plan. No training session or payment.':
    action==='ticketPolicy'?'Set '+params.policy+' prices for future home league fixtures. No tokens move.':
    action==='repairGround'?'Restore stadium to 100% using '+params.reserveBB+' reserve, '+params.gateBB+' gate credit and '+params.budgetBB+' construction test BB. No tokens move.':
    action==='groundVisit'?'Ground interaction · '+params.choice+' @'+params.handle+'. Local participation only. No tokens move.':
    (action==='buildStands'||action==='buildGround')?
    'Work at '+params.name+'. Closure hours (North, East, South, West) '+params.hours+'. Build '+params.buildBB+' and reserve '+params.reserveBB+' local test BB for year one. No token transfer or recurring payment.':
    action==='chooseGround'?'Switch home matches to the '+params.use+' ground. No payment or refund.':
    action==='styleClub'||action==='foundClub'?
    (action==='foundClub'?'Register club and publish':'Publish')+' club identity to other managers. No tokens will move.':
    action==='coachMarket'?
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
    'Lock 18 players. Draft badge preset · '+params.badge+'. Spend '+params.spendBB+' test BB. Treasury first claim equals each listed cost. Free players stay club-bound. Unused BB expire. No tokens will move.':
    action==='replaceReservation'?
    'Withdraw the name review for @'+params.previousHandle+' and reserve @'+params.handle+' instead. Registration requires a separate signature. No tokens will move.':
    'Approve this change. No tokens will move.';
  return ['Ballerz club office · local playtest',message,
    JSON.stringify(order,null,2)].join('\n');
}
