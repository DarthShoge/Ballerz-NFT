import {withBar} from './rating-bar.js';
import {scoreFor} from './club-calendar.js';
import {comparison,recruitmentStep,progressFor} from './recruitment.js';
import {teamSheet} from './team-sheet.js';

export function squadPanel(c,now,{el,p,button,details,date,sign}){
  const t=c.squad,r=t.draw,g=t.sheet,owner=c.role==='owner';
  const box=el('div');box.className='squad-office';
  const bb=n=>n.toLocaleString('en-GB')+' BB';
  const send=(action,params)=>sign(c,action,{version:t.version,...params});
  const label=x=>x.position+' · '+x.name;
  function row(x,extra){
    const item=el('article',el('strong',label(x)),el('span',x.age+' yrs · ',
      withBar(el('span','Ability '+(x.abilityRange?.join('–')??x.ability)),x.abilityRange,1000),' · ',
      withBar(el('span','Potential '+(x.range?.join('–')??'Unscouted')),x.range,1000)));
    if(x.fee)item.append(el('span',bb(x.fee)+' fee · '+bb(x.wage)+' annual wage'));
    for(const site of [c.facilities?.coaching,c.facilities?.youth]){
      const plan=site?.plans?.find(p=>p.player===x.id);
      if(plan){
        const mentor=t.players.find(p=>p.id===plan.mentor);
        item.append(el('span','Focus · '+plan.goal+(mentor?' with '+mentor.name:'')));
      }
    }
    if(extra)item.append(extra);
    return item;
  }
  function list(title,players,action){
    return details(title,...players.map(x=>row(x,action?.(x))));
  }
  box.append(el('h3',t.active?'First team':'Choose your first squad'));
  if(t.recruitment?.pending){
    box.append(p('Spend up to 1,000,000 test BB on 18 players. The treasury has first claim on grant-funded purchases.'),
      Object.assign(el('a','Open recruitment'),{href:'/recruit.html'}));
    return box;
  }
  if(t.recruitment)box.append(p('Recruitment closed · '+bb(t.recruitment.spentBB)+' spent · '+bb(t.recruitment.expiredBB)+' expired.'));
  if(!t.active && !g?.neutral){
    box.append(p('Start with 18 free players and 12 academy reserves. They stay with your club and have no wages or resale value.'));
    if(owner)box.append(button('Use free squad',()=>send('squadFree',{offer:t.free})));
    box.append(p(r?'Use your free players for scheduled fixtures while recruitment is pending.':'Enter the free opening cup against a computer team. No BB rewards. Your founder application is separate.'));
  }
  if(g){
    const fixture=el('div',el('small',g.neutral?'Neutral qualifier / Temporary squad / No rewards':g.computer?'Opening cup · Free play':'League · Two managers'),
      el('h3','vs '+g.opponent),p('Lineup closes '+date(g.deadline)+' local time'));
    fixture.className='starter-fixture';
    if(g.receipt)fixture.append(el('strong',(g.receipt.formation??'4-4-2')+' · '+
      g.styles.find(s=>s.id===(g.receipt.tactic??'balanced')).label),p('Sheet received '+date(g.receipt.receivedAt)+' · Receipt '+g.receipt.number.slice(0,12)));
    if(g.result)fixture.append(el('strong',scoreFor(g)),p(g.result.score?'Your score first':'Match finished'));
    else if(now>=g.deadline)fixture.append(p('Team sheet locked. Refresh for the result.'));
    else fixture.append(teamSheet(c.id,g,{el,p,button,details,send},t.rolePlan));
    box.append(fixture);
  }
  if(!t.projected)box.append(p('Rollover warning · Promote registered reserves to cover projected vacancies.'));
  box.append(list('Registered squad · '+t.players.length,t.players),
    list('Academy reserves · '+t.academy.length,t.academy,x=>owner && button('Promote '+x.name,()=>send('squadPromote',{player:x.id}),true)));
  const window=details(r?'Starter recruitment · '+r.tier+' tier':'Preview funded recruitment');
  window.id='recruit-'+c.id;
  window.open=!!r && !r.bought;
  if(r){
    window.append(p(r.published?'Draw published '+date(r.published)+' · '+r.outcome+'. Earliest lineup lock '+date(r.deadline):
      'One choice per control group. Recruitment closes '+date(r.closes)),
      details('Verify the draw',p('Squad seed · '+r.seed),p('Reveal commitment · '+r.commit),
        p('Club order · '+r.order.join(', ')),...(r.published?[p('Reveal · '+r.secret),
          ...r.results.map(x=>p(x.option+' · '+x.contenders.join(', ')+' · Winner '+x.winner))]:[])));
    if(r.published && !r.approved)window.append(p('Approve by '+date(r.approvalUntil)));
    if(r.choice)window.append(p('Selected '+t.pool.find(x=>x.id===r.choice).name+' · '+bb(r.hold)+' held against the grant. No charge before approval.'));
    if(!r.published)window.append(p('Both tiers have the same 48 hours.'));
  }
  function cost(q){
    const total=q.fee+q.wage;
    const breakdown=el('div',el('strong','Total for 18 · '+bb(total)),
      p(bb(q.fee)+' fees + '+bb(q.wage)+' annual payroll'),
      p(bb(5000000-total)+' remaining from the original 5M grant'));
    breakdown.className='recruit-cost';
    return breakdown;
  }
  const params=location.hash.startsWith('#'+window.id+'&')?new URLSearchParams(location.hash.slice(window.id.length+2)):null;
  const target=params?.getAll('option');
  const requested=target?.length===1 && !r?.published && t.pool.find(x=>x.id===target[0]);
  const step=recruitmentStep(t,now,owner);
  window.append(el('h3',step.title),p(step.note));
  if(r && !r.bought && !r.approved)window.append(p('Verified grant available · '+bb(r.available)));
  window.append(cost(t.quote),list('Review all 18 starters',t.offer));
  if(params && !requested)window.append(p('This target is no longer in the current recruitment window. Open the transfer market for current options.'));
  if(r?.published){
    if(r.approved){
      const rows=progressFor(t);
      const count=key=>rows.filter(x=>x[key]).length;
      const text=key=>key?'confirmed':'pending';
      window.append(p('Player titles '+count('title')+' / 18 · Wage escrows '+count('wage')+' / 18'),
        details('Check each payment',...rows.map(x=>el('article',el('strong',x.name),
          p('Title '+text(x.title)+' · Wage escrow '+text(x.wage))))));
    }
    if(['approve','recheck'].includes(step.action))
      window.append(button(step.action==='recheck'?'Reapprove existing order':'Approve purchase of 18',()=>send('squadApprove',{
        round:r.id,order:r.orderHash,fee:String(t.quote.fee),wages:String(t.quote.wage)})));
  }else{
    const compare=el('div');
    function show(option){
      const choices=t.offer.filter(x=>x.position===option.position);
      const starter=el('select');
      for(const x of choices){const o=el('option',x.name);o.value=x.id;starter.append(o);}
      if(option.id===r?.choice && choices.some(p=>p.id===r.selectedOut))starter.value=r.selectedOut;
      const terms=el('div');
      terms.setAttribute('aria-live','polite');
      function update(){
        const out=choices.find(x=>x.id===starter.value);
        const q=comparison(t.quote,out,option);
        const players=el('div',el('div',el('small','Original'),row(out)),
          el('div',el('small',option.kind==='prospect'?'Prospect':'Alternative'),row(option)));
        players.className='recruit-pair';
        const difference=q.delta===0?'Same total cost':bb(Math.abs(q.delta))+(q.delta>0?' more':' less')+' than the original squad';
        terms.replaceChildren(players,cost(q),p(difference));
        if(step.action==='compare'){
          if(q.total>r.available || !q.hash)terms.append(p('The available grant cannot cover this choice.'));
          else if(r.choice===option.id && r.selectedOut===out.id)terms.append(el('strong','This is your saved choice.'));
          else terms.append(button('Choose for draw',()=>send('squadChoice',{round:r.id,out:out.id,option:option.id,
            terms:q.hash,incoming:option.name,outgoing:out.name,fee:String(q.fee),wages:String(q.wage),total:String(q.total)})));
        }
      }
      starter.onchange=update;update();
      compare.replaceChildren(el('h3','Compare players'),el('label','Current starter',starter),terms);
    }
    if(t.pool.length){
      if(requested)show(requested);
      else if(!params)show(t.pool.find(x=>x.id===r?.choice)??t.pool.find(x=>x.kind==='prospect' && x.position==='FW')??t.pool[0]);
      window.append(compare,list('Full swap pool · '+t.pool.length,t.pool,x=>button('Compare '+x.name,()=>{
        show(x);compare.querySelector('select').focus({preventScroll:true});compare.scrollIntoView({block:'start'});},true)));
    }
    if(owner && r?.choice && now<r.closes)window.append(button('Keep original squad',()=>send('squadKeep',{round:r.id}),true));
  }
  if(t.history.length){
    const matches=[...t.history].reverse().map(h=>{
      const style=g?.styles.find(s=>s.id===h.plan?.tactic)?.label;
      const outcome=scoreFor(h);
      const row=el('article',el('strong',outcome+' · '+(h.opponent??h.fixture)));
      if(h.kickoff)row.append(el('span',date(h.kickoff)+' · '+(h.neutral?'Neutral':h.side?'Away':'Home')));
      if(h.plan){
        const changed=h.plan.xi.filter((id,i)=>id!==h.receipt?.xi[i]).length;
        row.append(el('span',h.plan.formation+' · '+(style??h.plan.tactic)+' · '+(changed?changed+' replacements':'Signed XI unchanged')));
      }
      row.append(el('span',h.completion?'Completion credited':'No completion credit'));
      return row;
    });
    box.append(details('Fixture history',...matches));
  }
  box.append(window);
  return box;
}
