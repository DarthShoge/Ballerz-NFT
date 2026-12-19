// One response per authorized manager. The engine and settlement retain
// their original data. Share observable play, not the opposing instructions.
const names=['home','away'];
const changed='Tactical change.';
const visiblePlayer=['id','name','number','position','slot','active','rating','shots','assists','saves',
  'regains','onTarget','xg','challengesWon','fouls','condition','goals','cautions','dismissed'];
const pick=(object,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(object,k)).map(k=>[k,object[k]]));
const neutral=event=>({...event,text:changed});

export function releaseLive(live,side,checkpoint){
  if(!live)return null;
  const other=1-side,team=live.teams[other],ours=names[side];
  live.teams[other]={...pick(team,['formation','substitutions','windows']),pendingSubstitution:null,
    bench:team.bench.map(p=>pick(p,['id','name','number','position'])),
    players:team.players.map(player=>pick(player,visiblePlayer))};
  live.incidents=live.incidents.map(event=>event.type==='tactics'&&event.side!==ours?neutral(event):event);
  // Stored frames (including those from older saves) have only commentary
  // text, side and clock. Never infer ownership from a player's name.
  const privateText=new Set(checkpoint.timeline.filter(e=>e.type==='tactics'&&e.side!==ours).map(e=>e.text));
  live.frames=live.frames.map(frame=>frame.commentary && frame.commentary.side!==ours && privateText.has(frame.commentary.text)?
    {...frame,commentary:neutral(frame.commentary)}:frame);
  return live;
}
export function releaseResult(result,side){
  if(!Array.isArray(result?.timeline))return {result};
  const tacticalNotes=[];
  const timeline=result.timeline.map((event,index)=>{
    if(event.type!=='tactics')return event;
    if(event.side===names[side])tacticalNotes.push({index,text:event.text});
    return neutral(event);
  });
  return {result:{...result,timeline},...(tacticalNotes.length && {tacticalNotes})};
}
export function releasedPlans(state,side){
  return state.plans.map((plan,i)=>{
    if(i===side)return plan;
    if(!state.result||!plan)return null;
    const sheet=pick(plan,['xi','formation']);
    // The computer's starting style is part of the generated scouting guide.
    if(state.computerAway && i===1 && plan.tactic)sheet.tactic=plan.tactic;
    return sheet;
  });
}
