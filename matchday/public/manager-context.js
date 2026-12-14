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
