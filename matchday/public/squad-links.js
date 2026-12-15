export function marketPath(club,player,listing){
  return '/market.html#'+new URLSearchParams({club,...(player && {player}),...(listing && {listing})});
}
export function plannerPath(club,player){
  return '/role-planner.html#'+new URLSearchParams({club,...(player && {player})});
}
export function matchesPath(club){
  return '/matches.html#'+new URLSearchParams({club});
}
export function squadPath(club,player){
  return '/squad.html#'+new URLSearchParams({club,...(player && {player})});
}
export function trainingPath(club,player){
  return '/weekly.html#'+new URLSearchParams({club,player});
}

// Fragments select a row within fresh, wallet-authorized data. A stale link
// must not silently substitute the first club or a player with the same name.
export function linkedSquad(data,options,preferred){
  if(options.has('player') && !options.has('club'))return null;
  const choices=data.clubs.filter(c=>['owner','manager'].includes(c.role) && c.squad);
  const id=options.has('club')?options.get('club'):preferred;
  const club=choices.find(c=>c.id===id) ?? (!options.has('club') && !options.has('player')?
    choices.find(c=>c.role==='owner')??choices[0]:null);
  if(!club || club.frozen)return null;
  const players=club.squad.players;
  const player=options.has('player')?players.find(p=>p.id===options.get('player')):players[0];
  return {club,player};
}
export function linkedTraining(teams,options){
  if(!options.has('club') || !options.has('player'))return null;
  const team=teams.find(t=>t.id==='office:'+options.get('club'));
  const player=team?.players.find(p=>p.mint===options.get('player'));
  return player?{team,player}:null;
}
