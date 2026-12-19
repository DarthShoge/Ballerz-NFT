// Match reports identify players by ID. A name is presentation only. Use
// the authenticated club's current roster and the completed league fixture.
export function namedPlayer(club,id){
  if(!id)return;
  const matches=club.squad.players.filter(p=>p.id===id&&!p.cover);
  if(matches.length===1&&matches[0].name)return matches[0];
}

export function selectionStory(club,record,calendar,completed){
  const last=calendar[completed-1],next=calendar[completed];
  if(!last?.fixture||last.round!==completed||!next||next.fixture||!club.squad.active||club.frozen||club.squad.planStale||
    record?.through!==completed||!Array.isArray(record.players)||!Array.isArray(record.missing)||record.missing.includes(completed)||
    !last.final?.score||last.final.kind)return null;
  const rows=club.form?.filter(r=>r.fixture===last.fixture&&r.kind==='division')??[];
  const r=rows[0],score=last.home?last.final.score:last.final.score.slice().reverse();
  if(rows.length!==1||r.ruling||r.away!==!last.home||score.length!==2||
    !score.every((n,i)=>Number.isSafeInteger(n)&&n>=0&&n===r.score?.[i])||
    !Array.isArray(r.players)||new Set(r.players.map(p=>p.id)).size!==r.players.length)return null;

  const players=r.players.flatMap(p=>{
    const current=namedPlayer(club,p.id);
    const total=record.players.find(q=>q.id===p.id);
    if(!current||current.unavailable||!total||typeof p.started!=='boolean'||
      ![p.goals,p.assists,p.minutes].every(n=>Number.isSafeInteger(n)&&n>=0)||
      p.goals>score[0]||p.assists>score[0]||p.goals>total.goals||p.assists>total.assists)return [];
    return [{...p,name:current.name,total}];
  });
  const first=players.filter(p=>!p.started&&p.goals).sort((a,b)=>b.goals-a.goals)[0];
  const scorer=players.filter(p=>p.goals).sort((a,b)=>b.goals-a.goals)[0];
  const creator=players.filter(p=>p.assists).sort((a,b)=>b.assists-a.assists)[0];
  const award=players.find(p=>p.playerOfTheMatch);
  const choice=(player,headline,summary)=>({player:player?.id,headline,summary});
  const rival=next.opponent;
  if(first)return choice(first,'A start for '+first.name+'?',
    'Off the bench against '+last.opponent+', '+first.name+' scored '+(first.goals===1?'once':first.goals+' goals')+
    (first.minutes?' in '+first.minutes+(first.minutes===1?' minute':' minutes'):'')+'. Who would make way against '+rival+'?');
  if(scorer?.goals>=2)return choice(scorer,'Build around '+scorer.name+'?',
    scorer.name+' put '+scorer.goals+' past '+last.opponent+'. Choose who will support the attack against '+rival+'.');
  if(creator?.assists>=2)return choice(creator,'Who gets the final pass?',
    creator.name+' set up '+creator.assists+' goals against '+last.opponent+'. Choose a runner to link up with '+creator.name+' against '+rival+'.');
  if(scorer&&scorer.total.firstGoal===completed&&!record.missing.length)return choice(scorer,'Another chance for '+scorer.name+'?',
    scorer.name+' scored a first Coast League goal against '+last.opponent+'. Decide whether to keep the same attack against '+rival+'.');
  const run=calendar.slice(Math.max(0,completed-3),completed);
  const scoreless=ours=>run.every(g=>!g.final?.kind&&g.final?.score?.[ours===g.home?0:1]===0);
  if(run.length>=2&&scoreless(true))return choice(null,'Who can break the drought?',
    'No goals in your last '+run.length+' league games. Compare the forwards and their supply before facing '+rival+'.');
  if(run.length>=2&&scoreless(false))return choice(null,'Keep the back line together?',
    'Your side have kept '+run.length+' clean sheets in a row. Check how the defence matches up against '+rival+'.');
  if(award)return choice(award,'Keep faith with '+award.name+'?',
    'The match engine named '+award.name+' Player of the Match against '+last.opponent+'. Check the role and the alternatives for '+rival+'.');
  return null;
}
