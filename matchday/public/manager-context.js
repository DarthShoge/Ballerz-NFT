// A navigation hint only. Never use a remembered selection as proof of a role.
export function preference(wallet){
  const key='ballerz.home.'+wallet;
  return {
    read(){try{return sessionStorage.getItem(key);}catch{return null;}},
    set(id){try{sessionStorage.setItem(key,id);}catch{/* Private storage can be disabled. */}}
  };
}
export function managed(clubs,preferred){
  const roles=['owner','manager','coach','guardian'];
  return clubs.filter(c=>roles.includes(c.role)).sort((a,b)=>
    Number(b.id===preferred)-Number(a.id===preferred) || roles.indexOf(a.role)-roles.indexOf(b.role));
}
export function trainingTeam(teams,preferred){
  return preferred && teams.find(t=>t.id==='office:'+preferred)?.id;
}
export function destination(c,section='club'){
  return '/club.html#'+section+'-'+encodeURIComponent(c.id);
}
export function inboxTasks(data){
  const entries=[];
  const registration='/club.html#registration';
  const owner=data.clubs.find(c=>c.role==='owner');
  if(data.hold){
    const h=data.hold;
    if(!h.club || h.club===owner?.id)entries.push({
      label:'@'+h.handle,body:h.ticket?(h.club?'Rename under review. Your current name stays in place.':
        'Wait for a decision or review an alternative. No club has been registered.'):
        'Ready for your signature before the reservation expires.',
      href:h.club?destination(owner,'rename'):registration});
  }else for(const appeal of data.appeals??[]){
    if(appeal.club?owner?.id!==appeal.club || owner.frozen:!!owner)continue;
    entries.push({label:'Name decision · @'+appeal.handle,body:'Review the decision and submit evidence for an appeal.',
      href:appeal.club?destination(owner,'rename'):registration});
  }
  for(const item of data.clubs){
    if(!item.frozen && ['owner','manager'].includes(item.role)){
      for(const person of item.facilities?.staff?.contracts??[]){
        const request=item.facilities.people?.[person.id]?.request;
        if(request)entries.push({label:item.name+' · '+person.name,
          body:request==='raise'?'Requested a pay review.':'Requested an early release.',
          href:'/facilities.html?staff&requests#'+encodeURIComponent(item.id)});
      }
    }
    if(item.pending?.target)entries.push({label:item.name,body:'Review the ownership proposal.',href:destination(item)});
    else if(item.invited)entries.push({label:item.name,body:'Review your invitation to be '+item.invited+'.',href:destination(item)});
    else if(item.pending && ['owner','guardian'].includes(item.role))
      entries.push({label:item.name,body:'Check the ownership change and deadline.',href:destination(item)});
  }
  return entries;
}
export function homeState(data,preferred){
  const clubs=managed(data.clubs,preferred);
  const club=clubs[0];
  const hold=data.hold;
  const invite=data.clubs.find(c=>c.pending?.target || c.invited);
  const registration='/club.html#registration';
  if(!club){
    if(hold && !hold.club)return {clubs,title:hold.name,tag:'@'+hold.handle,
      state:hold.ticket?'review':'reserved',url:registration};
    if(invite)return {clubs,title:invite.name,tag:'@'+invite.handle,state:'invitation',url:destination(invite)};
    return {clubs,title:'Start your club',state:'new',url:registration};
  }
  const info={clubs,club,title:club.name,tag:'@'+club.handle+' · '+club.role};
  const next=(state,section)=>({...info,state,url:destination(club,section)});
  if(club.frozen)return next('frozen');
  if(hold?.club===club.id)return next(hold.ticket?'reviewRename':'rename','rename');
  if(!club.squad)return next('staff');
  const sheet=club.squad.sheet;
  if(sheet && !sheet.result)return next(sheet.deadline<=data.now?'locked':sheet.receipt?'submitted':'lineup','squad');
  if(!club.squad.active)return next(club.role==='owner'?'choose':'waiting','squad');
  if(sheet?.result)return next('result','squad');
  return next('active','squad');
}
