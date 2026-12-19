// The private season book only reads immutable records from this exact draw.
// Keep it separate from awards, promises, ranking and development accounting.
const count=n=>Number.isSafeInteger(n)&&n>=0;
export function seasonRecord(world,club,reports){
  if(!world.recruitment || !club?.active || club.frozen || world.club!==club.id)return;
  const rows=new Map(),used=new Set(),missing=[],abandoned=[];
  for(let round=1;round<=world.completed;round++){
    const games=world.games.filter(g=>g.sides.includes('manager')&&g.round===round);
    const game=games[0],fixture=game?.fixture;
    if(games.length!==1 || !game.final || !fixture || used.has(fixture) || !reports.has(club.id,'division',fixture)){
      missing.push(round);continue;
    }
    used.add(fixture);
    const r=reports.get(club.id,'division',fixture);
    const away=game.sides[1]==='manager';
    const score=away?game.final.score?.slice().reverse():game.final.score;
    const players=r.players.filter(p=>!p.cover);
    if(r.club!==club.id || r.fixture!==fixture || r.kind!=='division' || r.away!==away ||
      (r.ruling??null)!==(game.final.kind??null) || (r.score?.join('-')??null)!==(score?.join('-')??null) ||
      players.length!==new Set(players.map(p=>p.id)).size ||
      !players.every(p=>typeof p.id==='string' && typeof p.started==='boolean' &&
        Number.isFinite(p.rating) && p.rating>=0 && p.rating<=10 && [p.minutes,p.goals,p.assists,p.saves].every(count))){
      missing.push(round);continue;
    }
    if(r.ruling)abandoned.push(round);
    for(const p of players){
      const row=rows.get(p.id)??{id:p.id,apps:0,starts:0,minutes:0,goals:0,assists:0,saves:0,awards:0,
        total:0,best:0,bestRound:round,debut:round};
      row.apps++;
      row.starts+=Number(p.started);
      row.total+=p.rating;
      for(const key of ['goals','assists','minutes','saves'])row[key]+=p[key];
      if(p.rating>row.best){row.best=p.rating;row.bestRound=round;}
      if(!row.firstGoal && p.goals)row.firstGoal=round;
      if(r.playerOfTheMatch?.ours && r.playerOfTheMatch.id===p.id)row.awards++;
      rows.set(p.id,row);
    }
  }
  return {through:world.completed,missing,abandoned,players:Array.from(rows.values(),({total,...r})=>({...r,rating:total/r.apps}))};
}
