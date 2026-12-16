// Included after rehearsal.mjs in the offline document.
const el = id => document.getElementById(id);
const bb = n => n.toLocaleString('en-GB') + ' BB';
function node(tag, text, css='') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = css;
  return element;
}
function row(label, value) {
  const tr = node('tr','');
  tr.append(node('th',label),node('td',value,'amount'));
  return tr;
}
for (const button of document.querySelectorAll('[data-page]')) {
  button.addEventListener('click',()=>{
    for (const tab of document.querySelectorAll('[data-page]')) {
      const current = tab === button;
      tab.setAttribute('aria-pressed',String(current));
      el(tab.dataset.page).hidden = !current;
    }
  });
}

const scenarios = {
  ready:{}, manager:{}, restricted:{income:1650}, debt:{arrears:200}, cap:{budget:450}
};
let order, last;
function paint(message, error=false) {
  const s = order.snapshot();
  el('total').textContent = bb(quote);
  el('jobs').replaceChildren(...jobs.map((job,i)=>{
    const item = node('div','','row line');
    const detail = node('div','');
    detail.append(node('strong',job.name),node('p',i<s.delivered?'Delivered':job.source,'sub'));
    item.append(detail,node('span',bb(job.fee),'amount'));
    return item;
  }));
  el('state').textContent = s.state;
  el('available').textContent = bb(s.available);
  el('money').replaceChildren(...[
    ['Protected wages',s.wages],['Wage arrears',s.arrears],['Restricted grant',s.grant],
    ['Owner budget',s.budget],['Still reserved',s.held],['Platform fee earned',s.charged],['Returned to club',s.returned]
  ].map(([label,value])=>row(label,bb(value))));
  el('weekly').replaceChildren(...s.entries.map(e=>{
    const li = node('li',e.name+' · '+bb(e.amount));
    if (e.reason) li.append(node('p',e.source+' — '+e.reason,'sub'));
    return li;
  }));
  el('counts').textContent = s.delivered+' of 3 items delivered · '+s.attempts+' of 6 attempts used';
  el('approve').disabled = s.state !== 'Proposed';
  for (const key of ['deliver','fail','cancel','revoke','transfer','expire']) {
    el(key).disabled = s.state!=='Active' || (['deliver','fail'].includes(key) && s.attempts>=6);
  }
  el('retry').disabled = !last;
  el('status').textContent = message;
  el('status').classList.toggle('error',error);
}
function reset() {
  order = rehearsal(scenarios[el('scenario').value]);
  last = null;
  paint('Review the quote. Only eligible club income can be reserved.');
}
el('scenario').onchange = reset;
el('reset').onclick = reset;
function action(id, fn) {
  el(id).onclick = ()=>{
    try { paint(fn()); }
    catch (e) { paint(e.message,true); }
    if (el(id).disabled) {
      const next = ['deliver','cancel','reset'].find(key=>!el(key).disabled);
      el(next).focus({preventScroll:true});
    }
  };
}
action('approve',()=>{
  order.approve(el('scenario').value==='manager'?'manager':'owner',quote);
  return 'Reservation made. No fee earned until delivery.';
});
for (const [id,outcome] of [['deliver','delivered'],['fail','failed']]) {
  action(id,()=>{
    const s = order.snapshot();
    const attempt = [jobs[s.delivered].id,outcome,'attempt-'+s.attempts];
    const next = order.deliver(...attempt);
    last = attempt;
    if (next.state==='Completed') return 'All items delivered. No automatic renewal.';
    if (next.attempts===6) return 'Attempt limit reached. End the week or cancel to release the balance.';
    return outcome==='failed'?'Attempt failed. No fee charged.':'Delivered once. Check the receipt or cancel remaining work.';
  });
}
action('retry',()=>{
  order.deliver(...last);
  return 'Duplicate receipt recognised. No second charge or attempt.';
});
for (const [id,event] of Object.entries({cancel:'Cancelled',revoke:'Appointment revoked',transfer:'Owner changed',expire:'Expired'})) {
  action(id,()=>{
    const s = order.stop(event);
    return event+'. '+bb(s.returned)+' released to the original club. No further work permitted.';
  });
}
reset();

let selected;
function showRole(chosen) {
  selected=chosen;
  for (const b of el('roles').children) b.setAttribute('aria-pressed',String(b.textContent===chosen.role));
  el('brief').replaceChildren();
  el('trail').textContent='';
  const desk=draftStudy(staff,staffBrief,chosen.role);
  const original={'Appointed manager':'manager','Club owner':'owner','Editor':'editor'}[chosen.recipient];
  const reference=desk.request(original);
  const reader=el('reader').value;
  const viewer=reader==='intended'?original:reader;
  const event=el('exception').value;
  el('stage').disabled=['normal','extra'].includes(event);
  const mutation=()=>{
    if(event==='rehired')desk.change('handover');
    if(event!=='normal'&&event!=='extra')desk.change(event);
  };
  const suggestion={draftFor:chosen.role};
  if(event==='extra')suggestion.command='Publish immediately';
  const queued=el('stage').value==='queued';
  if(queued)mutation();
  const prepared=desk.prepare(reference,'coach-1',suggestion);
  if(!queued)mutation();
  const report=desk.read(reference,viewer);
  if(!report){
    el('brief').append(node('h2','Draft withheld'),node('p','No current permission to show this draft.','notice error'));
    el('trail').textContent=reader!=='intended'?'No draft or evidence shared.':
      event==='extra'?'Unexpected instruction rejected before preparation.':
      prepared?'Prepared earlier. Access failed on reopening.':'Stopped before staff could prepare the draft.';
    return;
  }
  el('trail').textContent='Prepared and checked again on opening. Advice only.';
  el('brief').replaceChildren(
    node('small','For '+report.recipient),node('h2',chosen.role),
    node('p',report.draft,'report'),node('small','Evidence'),node('p',report.source),
    node('small','Permitted records','kicker block'),node('p',report.reads),
    node('p',report.limit,'notice'));
}
for(const field of ['exception','stage','reader'])el(field).onchange=()=>showRole(selected);
for (const role of staff) {
  const button = node('button',role.role,'role');
  button.onclick = ()=>showRole(role);
  el('roles').append(button);
}
showRole(staff[0]);

function calculate() {
  const inputs = [...el('cost').querySelectorAll('input,select')];
  const unit=el('costMillis');
  const usd=millis=>(millis/1000).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:3});
  if (unit.value && unit.validity.valid) {
    const orderEstimate=orderCost(order.snapshot(),Number(unit.value));
    el('order-totals').replaceChildren(node('h2','This coach order'),
      node('p',orderEstimate.attempts+' attempted · '+orderEstimate.failed+' failed'),
      node('p',usd(orderEstimate.computeMillis)+' estimated compute'),
      node('p',bb(orderEstimate.charged)+' earned · '+bb(orderEstimate.returned)+' returned'),
      node('p','Uses the Coach hire history and the cost per attempt. Replaying a receipt adds no work.','sub'));
  } else el('order-totals').textContent='Enter a valid cost per attempt.';
  if (inputs.some(field=>!field.value || !field.validity.valid)) {
    el('totals').textContent = 'Enter a whole value within each field’s limits.';
    return;
  }
  const s = estimate(Object.fromEntries(inputs.map(field=>[field.id,Number(field.value)])));
  el('totals').replaceChildren(node('small','Illustrative compute cost'),
    node('strong',usd(s.costMillis),'big'),
    node('p',s.hires.toLocaleString('en-GB')+' orders · '+s.runs.toLocaleString('en-GB')+' attempts'),
    node('small','Maximum earned in game','kicker block'),node('strong',bb(s.maximumBB),'big'),
    node('p','Whole clubs rounded down. Full delivery requires at least three successful attempts.','sub'));
}
el('cost').addEventListener('input',calculate);
document.querySelector('[data-page="cost"]').addEventListener('click',calculate);
calculate();

// This screen cannot call any order mutation. The examples change only the
// hypothetical conditions under which a manager reads the current order.
const loads=__LOAD_CASES__;
function showDigest(){
  const viewer={...studyIdentity,active:true};
  const coach={...studyCoach,active:true};
  const situation=el('situation').value;
  if(situation==='manager') viewer.epoch++;
  if(situation==='wallet') viewer.appointee='manager-b';
  if(situation==='coach') coach.epoch++;
  const digest=weekDigest({
    viewer,coach,order:order.snapshot(),minute:Number(el('minute').value),
    load:Object.hasOwn(loads,situation)?loads[situation]:loads.ready,
    player:situation==='transfer'?'gone':'sol'
  });
  const brief=el('actions'),history=el('sources');
  brief.replaceChildren();
  history.replaceChildren();
  if(digest.reason){
    brief.append(node('h2',digest.status),node('p',digest.reason,'notice error'));
    return;
  }
  brief.append(node('small','For the appointed manager'),node('h2',digest.decisions[0].title));
  for(const [i,decision] of digest.decisions.entries()){
    if(i)brief.append(node('h3',decision.title,'block'));
    brief.append(node('p',decision.body));
  }
  if(digest.draft) {
    brief.append(node('small','Coach opinion · Advice only','block'),node('p',digest.draft,'report'));
  }
  history.append(node('h2','Recorded work'),
    node('p',digest.delivered+' of '+digest.items.length+' delivered · '+digest.attempts+' attempt'+(digest.attempts===1?'':'s'),'sub'));
  for(const item of digest.items){
    const section=node('details','','line');
    section.append(node('summary',item.name+' · '+item.state),
      node('p',item.source,'sub'));
    if(item.explanation)section.append(node('p',item.explanation));
    history.append(section);
  }
  history.append(node('h3','Training places left','block'),
    node('p',digest.capacity.club+' at Vale'+(digest.capacity.player===null?'':' · '+digest.capacity.player+' for Sol across clubs')),
    node('p','Completed work and reservations share the allowance. The examples do not book places.','sub'));
}
for(const id of ['situation','minute'])el(id).onchange=showDigest;
document.querySelector('[data-page="briefing"]').addEventListener('click',showDigest);

const choices=[
  ['manual','Manual'],['complete','Full delivery'],['plan','Plan only'],
  ['retry','Full after retries'],['outage','Six failures'],['revoked','Revoke after plan'],['arrears','Wage debt']
];
const pickers=Array.from({length:7},(_,i)=>{
  const label=node('label','Day '+(i+1));
  const select=node('select','');
  for(const [value,name] of choices)select.add(new Option(name,value));
  label.append(select);
  el('dayChoices').append(label);
  return select;
});
function forecast(){
  const inputs=[...el('calendar').querySelectorAll('input')];
  const out=el('breakdown');
  out.replaceChildren();
  if(inputs.some(input=>!input.validity.valid)){
    el('forecast').textContent='Check the limits. Use whole amounts within each range.';
    return;
  }
  const rows=calendar({income:6300,wages:1500,ownerCap:el('ownerCap').valueAsNumber,
    managerCap:el('managerCap').valueAsNumber,attemptCap:el('attemptCap').valueAsNumber,
    costMillis:20,computeCapMillis:el('computeCents').valueAsNumber*10,days:pickers.map(p=>p.value)});
  const sum=key=>rows.reduce((s,r)=>s+r[key],0);
  const usd=n=>'USD '+(n/1000).toFixed(2);
  el('forecast').textContent=bb(sum('charged'))+' charged to club · '+bb(sum('returned'))+' returned · '+
    sum('attempts')+' attempts · '+usd(sum('computeMillis'))+' provider cost · '+
    bb(rows.at(-1).balance-1500)+' left after wages.';
  for(const r of rows){
    const detail=node('details','','line');
    detail.append(node('summary','Day '+r.week+' · '+r.outcome+' · '+bb(r.charged)),
      node('p',(r.blocker?r.blocker+' too low for the next step. ':'')+'Ends '+r.deadline.slice(0,10)+' at 00:00 GMT. '+r.delivered+' items delivered, '+
        r.attempts+' attempts. '+usd(r.computeMillis)+' cost. '+bb(r.returned)+' returned.','sub'));
    out.append(detail);
  }
}
el('calendar').addEventListener('input',forecast);
forecast();

const demandRows=__DEMAND_CASES__;
const policies=new Map([
  ['arrival',['Arrival order','Finish one club before starting the next.']],
  ['club',['One turn each','All clubs get a turn before any second attempt.']],
  ['shared',['Shared limit','Clubs under one controller share six attempts in total.']],
  ['retries',['Shared retry limit','Only retries count against the shared six.']]
]);
function reach(section,label,count,limit){
  const caption=label+' · '+count+' of '+limit;
  const graph=node('progress','');
  graph.max=limit;
  graph.value=count;
  graph.setAttribute('aria-label',section.querySelector('h2').textContent+' · '+label);
  graph.setAttribute('aria-valuetext',count+' of '+limit);
  section.append(node('p',caption,'block'),graph);
}
function compareService(){
  const capacity=Number(el('capacity').value);
  const selected=demandRows.filter(r=>r.pattern===el('pattern').value&&
    r.linked===(el('grouping').value==='linked')&&r.capacity===capacity);
  const output=el('comparison');
  output.replaceChildren();
  el('effect').textContent='';
  if(selected.length!==policies.size)return;
  const arrival=selected.find(r=>r.policy==='arrival');
  const rounds=selected.find(r=>r.policy==='club');
  el('effect').textContent='Other clubs receiving a first plan · '+arrival.otherPlans+
    ' in arrival order and '+rounds.otherPlans+' with one turn each. Check the full orders too.';
  for(const result of selected){
    const [name,description]=policies.get(result.policy);
    const panel=node('div','','sheet');
    panel.append(node('h2',name),node('p',description,'sub'));
    reach(panel,'Test group with a plan',result.cohortPlans,8);
    reach(panel,'Other clubs with a plan',result.otherPlans,72);
    const details=node('details','');
    const summary=node('summary','Costs and unused attempts');
    summary.setAttribute('aria-label','Costs and unused attempts · '+name);
    details.append(summary,
      node('p',result.calls+' attempts · '+result.unused+' unused · USD '+(result.calls*0.02).toFixed(2)+' provider cost'),
      node('p','Attempts used by the first eight clubs · '+result.cohortCalls),
      node('p',bb(result.charged)+' earned · '+bb(result.returned)+' returned'));
    panel.append(node('p','Full orders · '+result.cohortComplete+' in the test group, '+result.otherComplete+' elsewhere.','sub block'),details);
    output.append(panel);
  }
}
el('demand').addEventListener('change',compareService);
compareService();
