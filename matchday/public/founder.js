export function founderPanel(c,stats,{el,p,button,details,date,sign}){
  const box=details('Founder admission');
  const f=c.founder,bb=n=>n.toLocaleString('en-GB')+' test BB';
  const act=(title,action,params={})=>button(title,()=>sign(c,action,{version:f.version,...params}));
  if(!f){
    box.append(p('Apply once per person and transfer decision-maker. You can keep playing while we review your application.'),
      p('Choose how to verify. The playtest reviewer uses an anonymous game reference. Never send personal documents or wallet secrets.'),
      button('Use game credential',()=>sign(c,'founderApply',{route:'credential'})),
      button('Request human verification',()=>sign(c,'founderApply',{route:'manual'}),true));
  }else{
    const status={pending:'Awaiting verification',checking:'Reviewer checking evidence',verified:'Waiting for earlier decisions',
      denied:'Verification declined',appeal:'Appeal in review',closed:'Application closed',limit:'Founder places filled',
      ranked:'Founder #'+f.rank?.toLocaleString('en-GB')};
    box.open=['pending','checking','appeal','denied'].includes(f.state) || !!f.dispute;
    box.append(el('h3',status[f.state]),p('Application received '+date(f.applied)));
    box.append(p('Club free-agent slots available over seven days · '+f.slots+' of 2. Group limits also apply.'));
    if(f.reason)box.append(p(f.reason));
    if(f.state==='denied'||f.dispute==='held')box.append(act('Request an appeal','founderAppeal'));
    if(f.dispute==='appeal')box.append(p('Control appeal in review. One provisional draw entry is allowed for the group.'));
    if(f.rank){
      box.append(p('Starter and wage allowance · '+bb(5000000)),
        p('Kit and media credit · '+bb(f.credit)),p('Funded seasons remaining · '+f.remaining+' of 15'));
      if(!f.remaining)box.append(p('Free play continues. No further funded seasons are promised.'));
      if(f.started)box.append(p(f.frozen?'Unused benefits are frozen.':'Benefits pay approved providers directly.'));
      else if(!f.offer)box.append(p(f.ready?'Waiting for a funded invitation. No grant has been issued.':'Waiting for you to rejoin the invitation queue.'));
      if(f.offer){
        box.open=true;
        const {token,round,seat,deadline,starts,number}=f.offer;
        box.append(el('h3','Season '+number+' · '+round+' / '+seat),p('Kickoff '+date(starts)),p('Respond by '+date(deadline)),
          p(f.started?'Skipping or missing this offer uses one season.':'Accepting starts your first season. Skipping preserves your rank and all 15 seasons.'),
          act('Accept funded place','founderAccept',{token}),act('Skip this offer','founderSkip',{token}));
      }else if(!f.dispute && !f.ready)box.append(act('Rejoin next intake','founderReady'));
      else if(f.started && !f.frozen)box.append(details('Leave funded play',p('Unused benefits will freeze until a later funded admission.'),
        act('Leave and freeze benefits','founderExit')));
      for(const h of f.history)box.append(p('Season '+h.number+' · '+h.round+' · '+h.status));
    }
    for(const d of f.claims)box.append(p('Draw '+d.ref+' · '+d.status+(d.status==='open' && d.provisional?' (provisional)':'')+' · '+bb(d.amount)));
  }
  box.append(details('Ranking and appeals',
    p('The first 100,000 qualifying applications are ordered by receipt time. Earlier applications under review keep their place. Respond within 72 hours to contest a rejection. A shared household alone cannot exclude you.'),
    p('Appeals received · '+stats.appeals+' / Overturned · '+stats.overturned+' / Upheld · '+stats.upheld)));
  return box;
}
