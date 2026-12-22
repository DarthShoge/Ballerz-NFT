import {visitorBadge} from './ground-discovery.js';
import {policies,forecast,growth} from './gate-rules.js';
const fmt=n=>n.toLocaleString('en-GB');
const bb=n=>fmt(n)+' test BB';
function tag(name,...children){
  const e=document.createElement(name);
  e.append(...children);
  return e;
}
function stats(...pairs){
  const list=tag('dl');
  list.className='ground-stats';
  for(const [title,value] of pairs)list.append(tag('div',tag('dt',title),tag('dd',value)));
  return list;
}
function note(text){
  const p=tag('p',text);p.className='fine';return p;
}
function button(title,action,primary=false){
  const b=tag('button',title);
  b.className=primary?'primary':'secondary';
  b.onclick=action;
  return b;
}

export function fanPanel(c,review){
  const v=c.community;
  const panel=document.getElementById('community');
  panel.append(tag('h3','Supporters'),stats(['Simulated fans',fmt(v.fans)],['Prestige',v.prestige+' / 100'],
    ['Followers',fmt(v.followers)],['Recent visitors',fmt(v.visitors)]),
    note(fmt(v.returns)+' returning visitors in the last 7 days. Unique signed check-ins, follows and a well-kept ground help this club appear in the directory.'));
  if(v.lastCrowd!=null)panel.append(tag('p','Last home league crowd · '+fmt(v.lastCrowd)));
  if(!v.canVisit)return;
  const passport=tag('div',tag('strong',visitorBadge(v.stamps)+' · '+fmt(v.stamps)+(v.stamps===1?' visit day':' visit days')));
  passport.className='ground-pass';
  const stamps=tag('div');
  for(let i=1;i<=7;i++)stamps.append(tag('span',i<=v.stamps?'✓':String(i)));
  passport.append(stamps,note(v.stamps>=7?'All three supporter badges earned.':
    'Check in on different UTC days to earn badges at 1, 3 and 7 visits. Only you see your stamps.'));
  if(v.landmark)passport.append(tag('strong','★ Landmark visitor · '+c.ground.name));
  else if(c.ground.id)passport.append(note(v.prestige<50?'At 50 prestige this ground unlocks a special visitor stamp.':
    v.visited?'Come back tomorrow to collect the Landmark visitor stamp if prestige stays at 50 or higher.':'Check in to collect the Landmark visitor stamp.'));
  panel.append(passport);
  function visit(choice){
    const title={follow:'Follow club',unfollow:'Unfollow club',visit:'Check in'}[choice];
    return button(title,()=>review('groundVisit',{choice,week:String(v.week),handle:c.handle},[
      title+' · '+c.name,
      choice==='unfollow'?'Remove the shortcut from your club directory.':
      'One visit counts per signed-in wallet per UTC day. Only totals are public. No BB or match bonus.'
    ]),choice==='follow');
  }
  if(!v.visited)panel.append(visit('visit'),' ');
  panel.append(visit(v.following?'unfollow':'follow'),note(v.following?'Find this club in Following in your club directory.':
    'Follow to keep this ground in your club directory. Following also records your visit.'));
}
export function operations(c,review){
  const panel=document.getElementById('operations'),m=c.matchday,s=c.construction;
  const revision=String(m.revision);
  const select=tag('select');
  select.setAttribute('aria-label','Ticket policy');
  for(const p of policies)select.add(new Option(p.name+' · '+p.price+'%',p.name));
  select.value=m.policy;
  const estimate=tag('div');
  estimate.setAttribute('aria-live','polite');
  const apply=button('Save ticket policy',()=>review('ticketPolicy',{revision,policy:select.value},[
    select.value+' pricing at '+c.ground.name+'.','This applies to future home league fixtures. Already opened matches keep their prices.'
  ]),true);
  function project(){
    const policy=select.value;
    const q=forecast({...m.next,policy});
    const change=score=>Math.max(100-m.fans,growth(policy,score,q.attendance));
    estimate.replaceChildren(stats(['Expected crowd',fmt(q.attendance)+' / '+fmt(q.open)],
      ['Projected gate',bb(q.gate)]),
      note('Supporter change with a win '+fmt(change([1,0]))+', a draw '+fmt(change([0,0]))+' or a loss '+fmt(change([0,1]))+'.'));
    apply.disabled=policy===m.policy;
  }
  select.onchange=project;project();
  panel.append(tag('h2','Ticket office'),tag('p','Current policy · '+m.policy),
    tag('label','Ticket policy',select),estimate,apply,
    note('Prices are relative to Standard. Cheaper tickets grow your fan base faster. League dates lock when the fixture opens.'));
  const locked=m.history.find(g=>g.locked);
  if(locked)panel.append(tag('p','Locked · '+locked.name+' · '+locked.policy+' · '+fmt(locked.attendance)+' tickets · '+bb(locked.gate)+' held'));
  panel.append(tag('h3','Gate receipts'),stats(['Total earned',bb(m.total)],['Unused gate credit',bb(m.credit)]),
    note('The shared pool receives 20% of construction costs and 25% of paid repairs. '+bb(m.pool.free)+' unallocated. Current per-match limit '+bb(m.pool.cap)+'. Gate credit is reserved for repairs. No payout for friendlies or forfeits.'));
  const history=tag('details',tag('summary','Home league history'));
  for(const g of m.history.filter(r=>!r.locked)){
    history.append(tag('p',new Date(g.at).toLocaleDateString('en-GB')+' · '+g.name+' · '+(g.played?
      g.policy+' · '+fmt(g.attendance)+' fans · '+bb(g.paid)+' · '+(g.change>=0?'+':'')+g.change+' supporters':'No gate · '+g.kind)));
  }
  if(history.childElementCount===1)history.append(note('Your next completed home league match will appear here.'));
  panel.append(history,tag('h3','Ground maintenance'));
  if(!s.id){
    panel.append(tag('p','The municipal ground is maintained for free.'));
    return;
  }
  panel.append(tag('p',s.name+' · '+m.condition+'% condition'),stats(['Upkeep reserve',bb(m.reserve)],['Full repair',bb(m.cost)]),
    note('Playing a home league match here costs 6 condition points. Below 75% some seats close. Below 20% new fixtures move to the municipal ground until repairs.'));
  if(m.cost){
    const repair=button('Review repairs',()=>review('repairGround',{revision,venue:s.id,version:String(s.version),
      reserveBB:String(m.useReserve),gateBB:String(m.useCredit),budgetBB:String(m.useBudget)},[
      'Restore '+s.name+' to 100% condition for '+bb(m.cost)+'.',
      'From upkeep reserve '+bb(m.useReserve)+', gate credits '+bb(m.useCredit)+' and construction budget '+bb(m.useBudget)+'.',
      'Remaining construction budget '+bb(s.remaining-m.useBudget)+'. No token transfer.'
    ]));
    repair.disabled=m.useBudget>s.remaining;
    panel.append(repair);
    if(repair.disabled)panel.append(note('Insufficient repair funds. Municipal access remains free.'));
  }
  if(m.repairs.length)panel.append(tag('details',tag('summary','Recent repairs'),...m.repairs.map(r=>
    tag('p',new Date(r.at).toLocaleDateString('en-GB')+' · '+bb(r.reserve+r.credit+r.budget)))));
}
