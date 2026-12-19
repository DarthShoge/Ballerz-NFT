// Read-only observations from a manager's released match view. No preview of
// the simulation, automatic orders or use of a rival's private instructions.
export function touchlineBrief(model){
  const {side,live}=model;
  if(!model.division||model.result||!live||![0,1].includes(side))return null;
  const team=live.teams[side],other=1-side;
  const half=live.phase==='half-time';
  const shots=live.stats.shots[side],target=live.stats.onTarget[side],against=live.stats.onTarget[other];
  const xg=live.stats.xg[side],theirXg=live.stats.xg[other];
  const enough=half||live.period===2||live.elapsed>=15*60;
  const idea=!enough?'Watch which players get into shooting positions.':
    against>=target+3?'Check the space in front of your defence. Who can cover it?':
    !shots?'No shots yet. Check whether the striker has a passing option nearby.':
    !target?'Nothing on target yet. Review where the shots are coming from.':
    shots>=5&&Math.round(Number(xg.toFixed(2))*100)<shots*9?'Your shots average under 0.09 xG. Look at the shot map before changing the front line.':
    xg>=theirXg+.6?'You are creating the higher total xG. Check who is getting the chances.':
    'Check the shot map and the match-ups before your next change.';
  const tired=enough&&!team.pendingSubstitution&&team.windows<3&&team.substitutions<5?
    team.players.filter(p=>p.active&&p.position!=='GK'&&p.condition<85&&team.bench.some(q=>q.position===p.position))
      .sort((a,b)=>a.condition-b.condition)[0]:null;
  return {title:half?'Half-time report':'From the touchline',
    metrics:[['Shots',shots,live.stats.shots[other]],['On target',target,against],['xG',xg.toFixed(2),theirXg.toFixed(2)]],
    idea,tired:tired?{id:tired.id,name:tired.name,condition:tired.condition}:null};
}

export function showTouchline(box,model,busy){
  const data=touchlineBrief(model);
  if(!data){box.hidden=true;return;}
  const [heading,stats,idea,option]=box.children;
  heading.textContent=data.title;
  stats.textContent=data.metrics.map(([label,a,b])=>label+' '+a+'–'+b).join(' · ')+ ' (us first)';
  idea.textContent=data.idea;
  option.hidden=!data.tired;
  option.disabled=busy;
  if(data.tired){
    option.dataset.player=data.tired.id;
    option.textContent='Review cover for '+data.tired.name+' · '+data.tired.condition+'%';
  }else delete option.dataset.player;
  box.hidden=false;
}
