export function squadPanel(c,now,{el,p,button,details,date,sign}){
  const t=c.squad,r=t.draw,g=t.sheet,owner=c.role==='owner';
  const box=el('div');box.className='squad-office';
  const bb=n=>n.toLocaleString('en-GB')+' BB';
  const send=(action,params)=>sign(c,action,{version:t.version,...params});
  const label=x=>x.position+' · '+x.name;
  function row(x,extra){
    const item=el('article',el('strong',label(x)),el('span',x.age+' yrs · Ability '+x.ability+' · Potential '+x.range.join('–')));
    if(x.fee)item.append(el('span',bb(x.fee)+' fee · '+bb(x.wage)+' annual wage'));
    if(extra)item.append(extra);
    return item;
  }
  function list(title,players,action){
    return details(title,...players.map(x=>row(x,action?.(x))));
  }
  box.append(el('h3',t.active?'First team':'Choose your first squad'));
  if(!t.active && !g?.neutral){
    box.append(p('Start with 18 free players and 12 academy reserves. They stay with your club and have no wages or resale value.'));
    if(owner)box.append(button('Use free squad',()=>send('squadFree',{offer:t.free})));
    box.append(p(r?'Use your free players for scheduled fixtures while recruitment is pending.':'Enter the free opening cup against a computer team. No BB rewards. Your founder application is separate.'));
  }
  if(g){
    const fixture=el('div',el('small',g.neutral?'Neutral qualifier / Temporary squad / No rewards':g.computer?'Opening cup · Free play':'League · Two managers'),
      el('h3','vs '+g.opponent),p('Lineup closes '+date(g.deadline)+' local time'));
    fixture.className='starter-fixture';
    if(g.receipt)fixture.append(p('Sheet received '+date(g.receipt.receivedAt)+' · Receipt '+g.receipt.number.slice(0,12)));
    if(g.result)fixture.append(el('strong',g.result.score?.join(' – ')??g.result.kind),p(g.result.kind??'Full time'));
    else if(now>=g.deadline)fixture.append(p('Team sheet locked. Refresh for the result.'));
    else{
      if(g.cover.need && !g.neutral)fixture.append(p(g.cover.need+' fixture-only AI stand-ins. '+(g.computer?'No cup rewards.':
        g.cover.eligible?'Within the reward allowance.':'Points only. No BB or completion credit.')));
      const fields=g.xi.map((x,i)=>{
        const select=el('select');
        for(const y of x.kind==='stand-in'?[x]:g.fit.filter(y=>y.position===x.position)){
          const opt=el('option',y.name+' · '+y.ability);opt.value=y.id;select.append(opt);
        }
        select.value=[...select.options].some(o=>o.value===g.receipt?.xi[i])?g.receipt.xi[i]:x.id;
        return el('label',x.position+' '+(i+1),select);
      });
      const tactic=el('select');
      for(const name of g.tactics??[])tactic.append(el('option',name));
      tactic.value=g.receipt?.tactic??'balanced';
      const extra=g.neutral?[el('label','Qualifier tactics',tactic)]:[];
      const review=details('Review starting XI · 4-4-2',...extra,...fields,
        button(g.receipt?'Revise competitive sheet':'Submit competitive sheet',()=>{
          const xi=fields.map(f=>f.querySelector('select').value);
          if(new Set(xi).size<11){document.getElementById('status').textContent='Select eleven different players.';return;}
          send(g.neutral?'qualifierSheet':'squadSheet',{fixture:g.fixture,xi:xi.join(','),...(g.neutral?{tactic:tactic.value}:{})});
        }));
      review.open=!g.receipt;
      fixture.append(review);
    }
    box.append(fixture);
  }
  if(!t.projected)box.append(p('Rollover warning · Promote registered reserves to cover projected vacancies.'));
  box.append(list('Registered squad · '+t.players.length,t.players),
    list('Academy reserves · '+t.academy.length,t.academy,x=>owner && button('Promote '+x.name,()=>send('squadPromote',{player:x.id}),true)));
  const window=details(r?'Starter recruitment · '+r.tier+' tier':'Preview funded recruitment');
  window.open=!!r && !r.bought;
  if(r){
    window.append(p(r.published?'Draw published '+date(r.published)+' · '+r.outcome+'. Earliest lineup lock '+date(r.deadline):
      'One choice per control group. Recruitment closes '+date(r.closes)),
      details('Verify the draw',p('Squad seed · '+r.seed),p('Reveal commitment · '+r.commit),
        p('Club order · '+r.order.join(', ')),...(r.published?[p('Reveal · '+r.secret),
          ...r.results.map(x=>p(x.option+' · '+x.contenders.join(', ')+' · Winner '+x.winner))]:[])));
    if(r.published && !r.approved)window.append(p('Approve by '+date(r.approvalUntil)));
    if(r.choice)window.append(p('Selected '+t.pool.find(x=>x.id===r.choice).name+' · '+bb(r.hold)+' held against the grant. No charge before approval.'));
  }else window.append(p('Example pool only. Funded clubs enter the draw after qualifying. Both tiers have the same 48 hours.'));
  const cost=q=>p(bb(q.fee)+' fees + '+bb(q.wage)+' payroll · '+bb(q.remaining)+' remaining from 5M');
  window.append(cost(t.quote),list('Review all 18 starters',t.offer));
  if(r?.published){
    if(r.bought)window.append(p('All 18 titles and wage payments confirmed.'));
    else if(r.recheck && owner)window.append(p('Ownership changed. Review the reserved order and settled amounts before continuing.'),
      button('Reapprove existing order',()=>send('squadApprove',{round:r.id,order:r.orderHash,fee:String(t.quote.fee),wages:String(t.quote.wage)})));
    else if(r.approved)window.append(p('Order approved. Waiting for finalized titles and wage escrow.'));
    else if(!r.ready)window.append(p('Waiting for the league to confirm the player mints.'));
    else if(now>=r.approvalUntil)window.append(p('Purchase approval closed. Your registered players remain available.'));
    else if(owner && !(g && !g.computer && !g.result))window.append(button('Approve purchase of 18',()=>send('squadApprove',{
      round:r.id,order:r.orderHash,fee:String(t.quote.fee),wages:String(t.quote.wage)})));
  }else{
    const compare=el('div');
    function show(option){
      const choices=t.offer.filter(x=>x.position===option.position);
      const starter=el('select');
      for(const x of choices){const o=el('option',x.name);o.value=x.id;starter.append(o);}
      const terms=el('div');
      function update(){
        const out=choices.find(x=>x.id===starter.value);
        const q=option.terms?.[out.id]??{fee:t.quote.fee-out.fee+option.fee,wage:t.quote.wage-out.wage+option.wage};
        terms.replaceChildren(row(out),el('small',option.kind==='prospect'?'Prospect':'Alternative'),row(option),
          cost({...q,remaining:5000000-q.fee-q.wage}));
        if(owner && r && now<r.closes && q.fee+q.wage<=r.available)
          terms.append(button('Choose for draw',()=>send('squadBid',{round:r.id,out:out.id,option:option.id,terms:q.hash})));
      }
      starter.onchange=update;update();
      compare.replaceChildren(el('h3','Compare players'),el('label','Current starter',starter),terms);
    }
    if(t.pool.length){
      show(t.pool.find(x=>x.kind==='prospect' && x.position==='FW')??t.pool[0]);
      window.append(compare,list('Full swap pool · '+t.pool.length,t.pool,x=>button('Compare '+x.name,()=>{
        show(x);compare.scrollIntoView({block:'start'});},true)));
    }
    if(owner && r && now<r.closes)window.append(button('Keep original squad',()=>send('squadKeep',{round:r.id}),true));
  }
  if(t.history.length)box.append(details('Fixture history',...t.history.map(h=>
    p(h.fixture+' / '+(h.result.score?.join(' - ')??h.result.kind)+' / '+(h.completion?'Completion credited':'No completion credit')))));
  box.append(window);
  return box;
}
