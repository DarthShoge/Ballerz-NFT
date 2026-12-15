// All monetary amounts are whole test BB. This view never authorizes a spend.
export function comparison(quote,out,option){
  const bound=option.terms?.[out.id];
  const fee=bound?.fee??quote.fee-out.fee+option.fee;
  const wage=bound?.wage??quote.wage-out.wage+option.wage;
  return {fee,wage,total:fee+wage,delta:fee+wage-quote.fee-quote.wage,hash:bound?.hash};
}

export function recruitmentStep(team,now,owner){
  const r=team.draw;
  if(!r)return {title:'Preview only',note:'Funded clubs enter the draw after qualifying.'};
  if(r.bought)return {title:'Squad registered',note:'All 18 titles and wage payments confirmed.'};
  const due=team.quote.fee+team.quote.wage;
  const blocked=r.eligibility==='banned'?'Settle overdue wages to lift the incoming transfer ban.':
    r.eligibility!=='eligible'?'Wait for the wage ledger to be reconciled.':null;
  if(r.approved && !r.recheck){
    const ready=r.settlement?.length===18 && r.settlement.every(x=>x.title && x.wage);
    return {title:ready?'Awaiting squad registration':'Approval received',
      note:blocked??(ready?'The operator can register your squad once the fixture window allows it.':
        'Waiting for finalized titles and wage escrow. Refresh for progress. No further signature needed.')};
  }
  if(!r.published && now>=r.closes)return {title:'Draw closed',note:'Waiting for the draw to be published.'};
  if(r.published && !r.recheck && now>=r.approvalUntil)
    return {title:'Approval closed',note:'Your registered players remain available.'};
  if(blocked)return {title:'Paused',note:blocked};
  if(!owner)return {title:'View only',note:'Only the owner can sign a choice or approve the purchase.'};
  if(r.recheck)return {title:'Owner review required',note:'Check the reserved order and settled amounts before continuing.',action:'recheck'};
  if(!r.published)return {title:r.choice?'Choice saved':'Choose a player',
    note:'Keep your original player until a replacement is confirmed. No charge for entering the draw.',action:'compare'};
  if(!r.ready)return {title:'Waiting for player titles',note:'The league must confirm all 18 mints before approval.'};
  if(r.fundedFixture)return {title:'Fixture in progress',note:'Finish the funded fixture before purchase approval.'};
  if(due>r.available)return {title:'Funding check needed',note:'Check the remaining grant and current club control.'};
  return {title:'Review your final squad',note:'Check all 18 players, fees and payroll. Only the owner can approve.',action:'approve'};
}

export function progressFor(team){
  const receipts=team.draw?.settlement??[];
  return team.offer.map(player=>{
    const entry=receipts.find(row=>row.player===player.id);
    return {name:player.name,title:!!entry?.title,wage:!!entry?.wage};
  });
}
