// Club-only, on demand. The previously submitted kick-off plan is evidence.
// No parameters in the URL can choose its source or submit a new team sheet.
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const editable=m=>m?.side===0&&m.friendlySquad==='first team'&&m.computerAway&&
  !m.live&&!m.result&&m.teamSheetLocked===false&&!m.ready?.[0]&&!!m.division;
function game(world,n){
  const games=world.games.filter(g=>g.round===n&&g.sides.includes('manager'));
  return games.length===1?games[0]:null;
}
export function previousGame(world,m){
  if(!editable(m)||!world?.recruitment||world.club?.id!==m.clubs[0].id||!world.club.active||
    world.club.frozen||world.sheetLocked!==false||world.fixture!==m.id||!Number.isInteger(world.completed)||
    world.completed<1||world.completed>17||world.completed!==m.division.round-1)return null;
  const current=game(world,m.division.round),previous=game(world,world.completed);
  if(current?.fixture!==m.id||current.final||(current.sides[1]==='manager')!==m.division.visitor||
    !previous?.final?.score||previous.final.kind||!uuid.test(previous.fixture)||previous.fixture===m.id)return null;
  return previous;
}
export function carrySheet(world,m,last){
  const g=previousGame(world,m);
  if(!g||!last?.result||last.live||!last.teamSheetLocked||last.result.kind||last.side!==0||
    last.id!==g.fixture||last.clubs[0].id!==world.club.id||last.division?.round!==g.round||
    last.division.visitor!==(g.sides[1]==='manager')||!last.clubReport||!last.computerAway)return null;
  const score=last.division.visitor?g.final.score.slice().reverse():g.final.score;
  if(score.length!==2||!score.every((n,i)=>Number.isSafeInteger(n)&&n>=0&&n===last.result.score?.[i]))return null;
  const old=last.plans[0];
  if(!old||!Array.isArray(old.xi)||old.xi.length!==11||new Set(old.xi).size!==11||
    !Object.hasOwn(m.formations,old.formation)||!Object.hasOwn(m.tactics,old.tactic))return null;
  const here=m.clubs[0].squad,then=last.clubs[0].squad;
  const players=old.xi.map(id=>here.find(p=>p.id===id));
  if(players.some(p=>!p||p.cover||p.unavailable||!then.some(q=>q.id===p.id&&q.position===p.position&&!q.cover))||
    !Object.entries(m.formations[old.formation]).every(([key,n])=>players.filter(p=>p.position===key).length===n))return null;
  const plan=structuredClone(old);
  // Even a coincidentally matching shirt or ID belongs to a different match.
  delete plan.markingTargets;
  return plan;
}

const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const button=(text,onclick)=>Object.assign(node('button',text),{type:'button',className:'secondary',onclick});
export async function reviewSheet({model,plan,get,valid,apply,style,focusLock}){
  if(!editable(model))return;
  const box=node('dialog'),list=node('div'),last=node('section'),actions=node('div');
  box.className='team-review';
  box.setAttribute('aria-labelledby','sheet-title');
  const title=node('h2','Review your XI');
  title.id='sheet-title';
  const own=model.clubs[0],name=id=>own.squad.find(p=>p.id===id).name;
  const cancel=button('Keep editing',()=>box.close());
  const next=button('Go to kickoff controls',()=>{box.close();if(valid())focusLock();});
  const summary=p=>p.formation+' in possession · '+(!p.defensiveFormation||p.defensiveFormation==='same'?p.formation:p.defensiveFormation)+' defending · '+style(p);
  const round=model.division.round;
  for(const [i,id] of plan.xi.entries()){
    const line=node('div');
    line.append(node('b',model.formationSlots[plan.formation][i]),node('span',name(id)));
    list.append(line);
  }
  list.className='review-players';
  actions.append(cancel,next);
  last.setAttribute('role','status');
  box.append(node('small','Round '+round+' · '+(model.division.visitor?'Away to ':'Home to ')+model.clubs[1].name),title,
    node('p',summary(plan)),list,last,node('p','Still a draft. Lock team sheet starts this match.'),actions);
  box.onclose=()=>box.remove();
  document.body.append(box);
  box.showModal();
  cancel.focus({preventScroll:true});
  if(round===1)return;
  last.textContent='Checking your previous league match…';
  try{
    const world=await get('/api/division');
    const previous=previousGame(world,model);
    if(!previous)throw Error();
    if(!box.open||!valid())return;
    const fixture=await get('/api/fixtures/'+previous.fixture,'club');
    if(!box.open)return;
    const old=carrySheet(world,model,fixture);
    if(!old||!valid())throw Error();
    const changes=plan.xi.filter(id=>!old.xi.includes(id));
    const outgoing=old.xi.filter(id=>!plan.xi.includes(id));
    const repeat=button('Copy last starting plan',async()=>{
      if(!box.open||!valid()||repeat.disabled)return;
      repeat.disabled=true;
      try{
        // A second tab can lock the match while this review is open.
        const fresh=await get('/api/division');
        if(!box.open)return;
        if(!valid()||fresh.season!==world.season||!carrySheet(fresh,model,fixture))throw Error();
        box.close();
        apply(old);
      }catch{last.textContent='Your sheet may have changed. Refresh the match before copying.';}
    });
    last.replaceChildren(node('h3','Round '+previous.round+' · '+own.name+' '+fixture.result.score.join('–')+' '+fixture.clubs[1].name),
      node('p',summary(old)),node('p',changes.length?'In · '+changes.map(name).join(', ')+' / Out · '+outgoing.map(name).join(', '):'Same eleven starters.'),
      node('p','Copying replaces this draft with the previous starting XI, roles, instructions and set pieces. Marking targets and in-match changes stay behind.'),repeat);
  }catch{
    last.textContent='Previous plan unavailable. Your current XI is unchanged.';
  }
}
