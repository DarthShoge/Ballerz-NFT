export function leaguePanel(c,data,{el,p,details,date}){
  const s=data.league;
  const idx=s.draw.findIndex(group=>group.includes(c.id));
  if(idx<0)return null;
  const names=new Map(data.clubs.map(x=>[x.id,x.name]));
  const name=id=>names.get(id)??id;
  const bb=n=>n.toLocaleString('en-GB')+' test BB';
  const slot=s.fields?.findIndex(ids=>ids.includes(c.id));
  const title=i=>'Pair '+(1+Math.floor(i/2))+' · '+(i%2?'Lower':'Upper');
  const box=el('section',el('small',s.closed?'Final standings':slot===undefined?'Preseason · Neutral venues':'League season'),
    el('h3',slot===undefined?'Qualifying group '+(idx+1):title(slot)));
  box.className='season';
  const table=rows=>{
    const grid=el('table',el('thead',el('tr',...['#','Club','P','GD','GF','Pts'].map(h=>el('th',h)))));
    const body=el('tbody');
    rows.forEach((r,i)=>{
      const tr=el('tr',...[i+1,name(r.club),r.played,r.gd,r.gf,r.points].map(t=>el('td',String(t))));
      if(c.id===r.club)tr.className='own';
      body.append(tr);
    });
    grid.append(body);return grid;
  };
  const match=g=>el('article',el('strong',g.sides.map(name).join(' v ')),
    p(g.final?[g.final.score?.join(' – '),g.final.kind??'Full time'].filter(Boolean).join(' · '):
      'Submit by '+date(g.deadline)+' · Kickoff '+date(g.kickoff)+(g.previous?' · Rearranged':'')));
  box.append(details('Season rules',p('Team sheets close 30 minutes before kickoff. All times are local.'),
    p('18 fixtures. Earn 8,000 BB when eligible. A completed win adds 1,000 BB and a draw adds 500 BB.'),
    p('Finish ready for at least 85% of fixtures for 20,000 BB and a place award. No-contests are excluded.'),
    p('Place awards in thousands of test BB, first to tenth are 14 / 12 / 10 / 9 / 8 / 6 / 5 / 3 / 2 / 1.'),
    p('Season ends '+date(s.ends))));
  const games=s.games??s.qualifiers;
  const own=games.filter(g=>g.sides.includes(c.id)).sort((a,b)=>a.deadline-b.deadline);
  const next=own.find(g=>!g.final);
  if(next)box.append(match(next));
  if(s.exits.some(e=>e.club===c.id))box.append(p('Departed this season. Remaining fixtures are forfeited.'));
  if(s.sorted){
    const r=s.sorted[slot].find(r=>r.club===c.id);
    box.append(p(r.ready+' ready · '+r.required+' needed for completion · '+bb(r.earned)+' earned'),
      table(s.sorted[slot]),p('Two up, two down within each pair. Completion and rank awards settle at year-end.'),
      details('League payments',p(bb(s.paid)+' finalized across eight divisions out of '+bb(s.earned)+' earned.'),
        ...s.receipts.filter(x=>x.club===c.id).map(x=>el('article',el('strong',x.kind+' · '+bb(x.amount)),
          p('Reference '+x.reference),p('Finalized '+x.signature)))));
    if(s.moves){
      const pair=s.moves.pairs[Math.floor(slot/2)];
      const list=ids=>ids.map(name).join(', ')||'None';
      box.append(details('Next season · '+pair.status,p('Promoted · '+list(pair.up)),p('Relegated · '+list(pair.down)),
        p('Upper · '+list(pair.upper)),p('Lower · '+list(pair.lower)),p('New places require funded admission.')));
    }
  }else box.append(table(s.groups[idx]),p('Top two enter the upper division. No BB or player progress in qualifying.'));
  box.append(details('My fixtures',...own.map(match),
    p('Reserve deadlines · '+(s.games?s.reserves:[s.qualifierReserve]).map(date).join(' · '))));
  const all=details('All groups and rules',p('Win 3 · Draw 1 · Then goal difference, goals scored and published draw order.'),
    p('Draw seed '+s.seed),p('Five groups per pair. Each group sends two clubs to each tier.'),
    ...s.groups.map((rows,i)=>details('Group '+(i+1)+' · Pair '+(1+Math.floor(i/5)),
      p('Draw order · '+s.draw[i].map(name).join(', ')),table(rows),...s.qualifiers.filter(g=>g.division===i).map(match))));
  box.append(all);
  if(s.sorted)box.append(details('All divisions',...s.sorted.map((rows,i)=>details(title(i),table(rows),
    ...s.games.filter(g=>g.division===i).map(match)))));
  return box;
}
