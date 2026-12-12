import {termsMessage} from './role-terms.js';

const date=t=>new Date(t).toISOString();
function add(parent,tag,text) {
  const node=document.createElement(tag);
  if (text) node.textContent=text;
  parent.append(node);return node;
}
function history(h) {
  return h.role+' · '+h.completed+' completed reviews · '+h.misses+' consecutive shortfalls · '+
    (h.role==='development'?h.remaining+' weeks':h.remaining/60000+' minutes')+' remaining over '+h.periods+' periods';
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
    add(card,'h3',row.name+' · '+row.state);
    if (row.expires) add(card,'p','Term ends '+date(row.expires));
    for (const h of row.ownHistory) add(card,'p','Sold '+date(h.ended)+' · '+history(h));
    if (row.notice) {
      add(card,'h4','Renewal notice · '+date(row.notice.at));
      add(card,'p','Eight-week medians · '+evidence(row.notice.assessment));
      add(card,'p',history(row.notice));
    }
    if (row.decision) add(card,'p','Decision · '+row.decision.state+' · '+history(row.decision));
    if (row.closes) add(card,'p','Claim window closes '+date(row.closes)+'. Reserve wages before signing.');
    if (row.accepted) add(card,'p','Signed '+row.action+' role · '+row.accepted);
    if (!row.offers.length) {
      if (row.action && !row.accepted) add(card,'p','No deliverable role. Review squad commitments.');
      continue;
    }
    add(card,'p',evidence(row.offers[0].assessment));
    if (row.action==='claim') add(card,'p','Required wage reserve · '+row.offers[0].annualBB+' test BB');
    if (row.offers[0].history) add(card,'p','Current promise · '+history(row.offers[0].history));
    const label=add(card,'label','Choose a role for '+row.action+' ');
    const select=add(label,'select');
    for (const [i,o] of row.offers.entries()) select.add(new Option(o.role+(o.skill?' · '+o.skill:''),i));
    const room=add(card,'p'),details=add(card,'details');
    add(details,'summary','Check exact role terms');
    const preview=add(details,'pre');preview.className='loan-terms';
    const button=add(details,'button','Sign role terms with Solflare');
    const update=()=>{
      const o=row.offers[select.selectedIndex],r=o.room;
      room.textContent=r.formation+' · '+r.minutesLeft+' minutes and '+r.slotsLeft+' sessions left across six periods. '+
        (r.tight?'Tight, but feasible. ':'')+(o.carry?'Existing deadline and concern continue.':'Fresh review on activation.');
      preview.textContent=termsMessage(location.origin,o);
    };
    select.onchange=()=>{details.open=false;update();};update();
    button.onclick=async()=>{
      const o=row.offers[select.selectedIndex];button.disabled=select.disabled=true;
      try {await approve(o,preview.textContent);} finally {button.disabled=select.disabled=false;}
    };
  }
}
