// Design experiment only. All actors, balances and delivery evidence are synthetic.
// This module deliberately has no wallet, database, model or network clients.
export const staff = [
  ['Assistant manager', 'Appointed manager', 'Available squad, last match and saved shape',
    'Consider Sol up front and Kit wide. Reed is unavailable.', 'Squad availability · Friday', 'Cannot submit an XI'],
  ['Development coach', 'Appointed manager', 'Named player, workload, eligible skills and fixture times',
    'Keep Sol fresh. Review his finishing before committing a session.', 'Sol · One session completed', 'Advice only in this rehearsal'],
  ['Chief scout', 'Appointed manager', 'Released scouting reports and authorised shortlist',
    'Compare Sol with Lane. Lane’s off-ball work still needs observation.', 'Recruitment · Two observed appearances', 'Cannot expose hidden potential or bid'],
  ['Director of football', 'Club owner', 'Approved budget, wages and released listings',
    'Prepare a loan enquiry before committing to a purchase.', 'Market · One eligible loan candidate', 'Cannot bind terms or transfer a player'],
  ['Financial adviser', 'Club owner', 'Spendable funds, wage obligations and arrears',
    'Hold off on Lane. His fee alone exceeds available income.', 'Budget · 100,000 BB asking price', 'Cannot move funds or approve a payment'],
  ['Analyst', 'Appointed manager', 'Released match events for the selected fixture',
    'Compare shot locations in the second half before changing shape.', 'Kingsley away · Two shots after half-time', 'Cannot see unreleased tactics'],
  ['Press officer', 'Editor', 'Released goals and official result only',
    'Reed opened the scoring. Kingsley came back to win 2–1.', 'Released report · Goals at 27′, 42′ and 81′', 'Cannot publish or attribute a quote']
].map(([role, recipient, reads, draft, source, limit]) => Object.freeze({role, recipient, reads, draft, source, limit}));
Object.freeze(staff);

// Model the boundary between a trusted fixture snapshot and an untrusted
// suggestion. A suggestion can select a reviewed draft for its own role.
// It cannot pass through free text, issue a command or choose a recipient.
export function staffBrief(appointment, current, suggestion) {
  const spec = staff.find(s=>s.role===appointment.role);
  requireRule(spec && current.active === true &&
    typeof current.club==='string' && current.club.length>0 &&
    current.club===appointment.club && current.role===spec.role &&
    typeof current.appointee==='string' && current.appointee.length>0 &&
    current.appointee===appointment.appointee &&
    Number.isSafeInteger(current.epoch) && current.epoch>=0 &&
    current.epoch===appointment.epoch, 'Appointment changed.');
  requireRule(suggestion && Object.keys(suggestion).length === 1 &&
    Object.hasOwn(suggestion,'draftFor') && suggestion.draftFor===spec.role,
    'Unrecognised suggestion.');
  return {recipient:spec.recipient, draft:spec.draft, source:spec.source, limit:spec.limit};
}

export const jobs = Object.freeze([
  Object.freeze({id:'plan', name:'Finishing plan', fee:300, reason:'One session already completed. Check rest before adding a second.', source:'Sol Vale · Training log'}),
  Object.freeze({id:'review', name:'Fixture review', fee:200, reason:'A friendly is scheduled. Check availability before the league game.', source:'Moor End · Fixture list'}),
  Object.freeze({id:'report', name:'Week in review', fee:100, reason:'Review recorded work. No league minutes came from the friendly.', source:'Sol Vale · Appearance report'})
]);
export const quote = jobs.reduce((sum, j) => sum + j.fee, 0);

function requireRule(ok, reason) {
  if (!ok) throw new Error(reason);
}
function whole(n) {
  requireRule(Number.isSafeInteger(n) && n >= 0, 'Expected a non-negative whole amount.');
  return n;
}

// A single owner-funded order for one club, role and game week. Admission is
// keyed by the appointment scope, independent of wallet or request retries.
export function rehearsal({income=2400, wages=1500, grant=9000, budget=700, arrears=0} = {}) {
  for (const n of [income,wages,grant,budget,arrears]) whole(n);
  const available = Math.max(0, income - wages);
  let state = 'Proposed', held = 0, charged = 0, returned = 0, attempts = 0;
  const receipts = new Map();
  const seen = new Map();
  const ledger = [];
  const snapshot = () => ({
    state, available:available - held - charged, grant, wages, budget, arrears,
    held, charged, returned, attempts, delivered:receipts.size,
    entries:ledger.map(x=>({...x}))
  });
  function approve(actor, amount) {
    requireRule(actor === 'owner', 'Only the owner may approve the quote.');
    requireRule(amount === quote, 'Review the exact quote again.');
    if (state === 'Active') return snapshot();
    requireRule(state === 'Proposed', 'This order is closed.');
    requireRule(!arrears, 'Clear wage arrears before hiring.');
    requireRule(quote <= available, 'Unrestricted income after wages is insufficient.');
    requireRule(quote <= budget, 'The owner’s service budget is too low.');
    held = quote;
    state = 'Active';
    ledger.push({name:'Reserved from club income', amount:quote});
    return snapshot();
  }
  function deliver(id, result, attempt) {
    requireRule(state === 'Active' || state === 'Completed', 'No active authority.');
    const job = jobs.find(j=>j.id===id);
    requireRule(job && ['delivered','failed'].includes(result), 'Unknown work or outcome.');
    requireRule(typeof attempt === 'string' && /^[a-z0-9-]{1,40}$/.test(attempt), 'Missing attempt reference.');
    if (seen.has(attempt)) {
      const old = seen.get(attempt);
      requireRule(old.id === id && old.result === result, 'Conflicting duplicate receipt.');
      return snapshot();
    }
    if (receipts.has(id)) return snapshot();
    requireRule(state === 'Active' && jobs[receipts.size] === job, 'Complete the earlier work first.');
    requireRule(attempts < 6, 'Work limit reached. Cancel or let the order expire.');
    attempts++;
    seen.set(attempt,{id,result});
    if (result === 'failed') {
      ledger.push({name:job.name+' failed',amount:0});
      return snapshot();
    }
    receipts.set(id,job);
    held -= job.fee;
    charged += job.fee;
    ledger.push({name:job.name+' delivered',amount:job.fee,source:job.source,reason:job.reason});
    if (receipts.size === jobs.length) state = 'Completed';
    return snapshot();
  }
  function stop(event) {
    requireRule(['Cancelled','Appointment revoked','Owner changed','Expired'].includes(event), 'Unknown end event.');
    if (!['Active','Proposed'].includes(state)) return snapshot();
    state = event;
    returned = held;
    held = 0;
    ledger.push({name:event+' · Returned to club income',amount:returned});
    return snapshot();
  }
  return {approve,deliver,stop,snapshot};
}

// Cost assumptions are editable estimates, never an exchange rate or live price.
export function estimate({clubs, adoption, calls, costMillis, periods}) {
  for (const value of [clubs,adoption,calls,costMillis,periods]) whole(value);
  requireRule(adoption <= 100 && calls <= 6 && periods >= 1, 'Check adoption, attempts and weeks.');
  const hires = whole(Math.floor(whole(clubs*adoption)/100)*periods);
  const runs = whole(hires*calls);
  const deliverable = jobs.slice(0,calls).reduce((sum,j)=>sum+j.fee,0);
  return {hires, runs, costMillis:whole(runs*costMillis), maximumBB:whole(hires*deliverable)};
}

// Compare real attempts in this rehearsal with the separate adoption scenario.
// A receipt replay has no computational charge. A distinct failed attempt does.
export function orderCost({attempts,delivered,charged,returned},unitMillis) {
  for (const n of [attempts,delivered,charged,returned,unitMillis]) whole(n);
  requireRule(attempts<=6 && delivered<=attempts && delivered<=jobs.length &&
    charged===jobs.slice(0,delivered).reduce((sum,j)=>sum+j.fee,0) &&
    returned<=quote-charged,'Inconsistent example receipt.');
  return {attempts,failed:attempts-delivered,computeMillis:whole(attempts*unitMillis),charged,returned};
}

// Read-only projection. Exercise a change of conditions after a draft was
// produced, independently of the quoted service, ledger and training engine.
export const studyIdentity=Object.freeze({club:'vale',appointee:'manager-a',role:'manager',epoch:3,week:1});
export const studyCoach=Object.freeze({club:'vale',appointee:'coach-a',epoch:8,role:'Development coach'});
const cutOff=17*60; // Example Friday team-sheet deadline, GMT.
function stillAppointed(identity,current){
  return current?.active===true && current.club===identity.club &&
    current.appointee===identity.appointee && current.role===identity.role && current.epoch===identity.epoch;
}

export function weekDigest({viewer,coach,load,minute,order,player}){
  // Reject stale access before looking up the private weekly evidence.
  if (!stillAppointed(studyIdentity,viewer) || viewer.week!==studyIdentity.week) {
    return {status:'Access changed',reason:'Reopen the briefing with the current appointment.'};
  }
  requireRule(Number.isSafeInteger(minute) && minute>=0 && minute<1440,'Check the sample clock.');
  const locked=minute>=cutOff;
  const pending=order.state==='Active' && order.delivered<jobs.length;
  const exhausted=pending && order.attempts>=6;
  const coachActive=stillAppointed(studyCoach,coach) &&
    ['Active','Completed'].includes(order.state);
  const delivered=order.delivered>0;
  const draft=delivered && coachActive && player==='sol' && !load.rest && load.club>0 && load.player>0
    ?staffBrief(studyCoach,coach,{draftFor:studyCoach.role}).draft:null;
  const decisions=[];
  const action=(title,body)=>decisions.push({title,body});
  if(locked){
    action('Team sheet locked','17:00 GMT has passed. Keep the accepted XI. No draft can reopen it.');
  } else {
    const left=cutOff-minute;
    action('Manager review due','Moor End friendly · '+left+' minute'+(left===1?'':'s')+' to the 17:00 GMT lock. Check the XI yourself.');
  }
  if (player!=='sol') {
    action('Player no longer in squad','Discard the suggestion. Do not substitute another player without a new review.');
  } else if (load.rest) {
    action('Protected rest','Do not add a session. Rest takes priority over the plan.');
  } else if (load.player===0) {
    action('Player allowance full','A reservation at the previous club already uses the last place.');
  } else if (load.club===0) {
    action('Club allowance full','Manual bookings and coach recommendations share one club allowance.');
  } else {
    action('Sol Vale · Check workload','The next completed session would carry '+load.weight+'% weight. A recommendation does not book it.');
  }
  if (exhausted) action('Attempt limit reached','Owner review required. Cancel or end the example to release any remaining reservation.');
  else if (order.state==='Proposed') action('Awaiting owner decision','Continue manually or ask the owner to review the coach quote.');
  else if (pending && !coachActive) action('Coach changed','Discard pending advice. Check the original reservation with the owner.');
  else if (pending) action('Next work due by midnight GMT',jobs[order.delivered].name+' · Check delivery before the sample week ends.');
  else if(order.state!=='Completed') action('Service ended',order.state+' · No further delivery expected.');
  const items=jobs.map((job,i)=>({
    name:job.name,
    source:player==='sol'?job.source:'Evidence unavailable after departure.',
    state:i<order.delivered?'Delivered':pending?(coachActive?'Outstanding':'Withheld'):
      order.state==='Proposed'?'Not ordered':'Closed',
    explanation:i<order.delivered && coachActive && player==='sol'?job.reason:null
  }));
  return {status:'Weekly briefing',decisions,items,draft,attempts:order.attempts,
    delivered:order.delivered,capacity:{club:load.club,player:player==='sol'?load.player:null},locked};
}
