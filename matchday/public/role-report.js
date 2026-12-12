import {termsMessage} from './role-terms.js';

const date=t=>new Date(t).toLocaleString('en-GB',{timeZone:'UTC',dateStyle:'medium',timeStyle:'short'})+' UTC';
const actions={initial:'New contract',purchase:'Transfer offer',renew:'Renewal',claim:'Free-agent claim'};
const title=s=>s.charAt(0).toUpperCase()+s.slice(1);
function add(parent,tag,text) {
  const node=document.createElement(tag);
  if (text) node.textContent=text;
  parent.append(node);return node;
}
function history(h) {
  const due=h.role==='development'?h.remaining+' training weeks':(h.remaining/60000).toLocaleString('en-GB',{maximumFractionDigits:3})+' minutes';
  return title(h.role)+' · '+h.completed+' reviews · '+h.misses+' consecutive misses. '+due+' still due across '+
    h.periods+' eligible '+(h.role==='development'?'weeks':'fixtures')+'.';
}
function evidence(a) {
  return 'Age '+a.age+' · '+a.position+' · Ability '+a.ability+' · '+
    (a.peerCount?'Position median '+a.comparison+' across '+a.peerCount+' peers':'No registered peers')+
    ' · Accepted roles '+a.roles.join(', ');
}
export function showContracts(node,rows,approve) {
  node.replaceChildren();
  for (const row of rows) {
    const card=add(node,'section');
    add(card,'small',actions[row.action]??title(row.state));
    add(card,'h3',row.name);
    if (row.expires) add(card,'p','Term ends '+date(row.expires));
    if(row.paid?.annualBB)add(card,'p','Binding annual wage · '+row.paid.annualBB.toLocaleString('en-GB')+' BB. Reserved · '+row.paid.held.toLocaleString('en-GB')+' BB.');
    if(row.paid?.lockedUntil)add(card,'p','Eligible for transfer or loan from '+date(row.paid.lockedUntil)+'.');
    if(row.waiting)add(card,'p','The next funded claim opens a new 24-hour window.');
    for (const h of row.ownHistory) add(card,'p','Sold '+date(h.ended)+' · '+history(h));
    if (row.notice) {
      add(card,'h4','Notice issued '+date(row.notice.at));
      add(card,'p','Eight-week medians · '+evidence(row.notice.assessment));
      add(card,'p',history(row.notice));
      if (row.notice.misses>=2 && !row.decision)
        add(card,'strong','Renewal at risk. Meeting the next target before the decision clears this concern.');
    }
    if (row.decision) add(card,'p','Decision · '+row.decision.state+' · '+history(row.decision));
    if (row.closes) add(card,'p','Claims close '+date(row.closes)+'.');
    if (row.closes && !row.action && row.state==='refused') add(card,'p','Former group excluded until '+date(row.expires+604800000)+'.');
    if (row.accepted) add(card,'strong','Signed role · '+title(row.accepted));
    if (!row.offers.length) {
      if (row.action && !row.accepted) add(card,'p','No deliverable role. Review squad commitments.');
      continue;
    }
    if (row.action!=='renew') add(card,'p',evidence(row.offers[0].assessment));
    if (row.action==='claim') add(card,'p','Wage reserve · '+row.offers[0].annualBB.toLocaleString('en-GB')+' test BB. The role signature alone does not fund a claim.');
    if (row.offers[0].history) add(card,'p','Current promise · '+history(row.offers[0].history));
    const label=add(card,'label','Offered role');
    const select=add(label,'select');
    for (const [i,o] of row.offers.entries()) select.add(new Option(o.role+(o.skill?' · '+o.skill:''),i));
    const target=add(card,'strong'),room=add(card,'p'),details=add(card,'details');
    add(details,'summary','Check exact role terms');
    const preview=add(details,'pre');preview.className='loan-terms';
    const button=add(details,'button','Sign role terms with Solflare');
    const update=()=>{
      const o=row.offers[select.selectedIndex],r=o.room;
      target.textContent=o.role==='development'?'Train in 4 of 6 eligible weeks':(o.role==='regular'?360:180)+' minutes in 6 eligible fixtures';
      room.textContent=r.formation+' · '+r.minutesLeft.toLocaleString('en-GB')+' squad minutes and '+r.slotsLeft+' training slots left. '+
        (r.tight?'Tight, but feasible. ':'')+(o.carry?'The existing deadline and concern continue.':'A new review starts on activation.');
      preview.textContent=termsMessage(location.origin,o);
    };
    select.onchange=()=>{details.open=false;update();};update();
    button.onclick=async()=>{
      const o=row.offers[select.selectedIndex];button.disabled=select.disabled=true;
      try {await approve(o,preview.textContent);} finally {button.disabled=select.disabled=false;}
    };
  }
}
