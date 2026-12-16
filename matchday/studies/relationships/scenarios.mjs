// Isolated #245 design examples. No game writes or client-supplied evidence.
// "verified" denotes a fictional adjudication in a controlled scenario, never a trust check.
import {reviewPromise} from '../../public/promise-review.js';
import {renewalOutcome,canClaim} from '../../src/role-policy.js';

const fixed=['temperament','adaptability','naturalLoyalty'];
export const evolving=Object.freeze(['ambition','professionalism','leadership','pressureHandling','consistency']);
const validId=s=>typeof s==='string' && /^[a-z][a-z0-9-]{0,31}$/.test(s);
const positive=n=>Number.isSafeInteger(n) && n>0;
function requireStudy(ok) {
  if (!ok) throw Error('Invalid study evidence');
}

// Compare illustrative thresholds. A career has one season key across changes of club.
// Each fixture can supply at most one signal per trait. An evidence conflict stops the run.
export function assessSeason(previous,season,evidence,minimum=3) {
  requireStudy(validId(previous.player) && positive(season) &&
    Number.isSafeInteger(previous.season) && previous.season>=0 && Array.isArray(evidence) &&
    [2,3,4].includes(minimum));
  const traits={};
  for (const k of [...fixed,...evolving]) {
    const value=previous.traits[k];
    requireStudy(positive(value) && value<=100);
    traits[k]=value;
  }
  requireStudy(season===previous.season || season===previous.season+1);
  const next={player:previous.player,season,traits};
  if (season===previous.season) return next;
  const signals=new Map(evolving.map(k=>[k,new Map()]));
  for (const event of evidence) {
    if (event.verified!==true || event.season!==season || event.player!==previous.player) continue;
    const items=signals.get(event.trait);
    requireStudy(items && validId(event.fixture) && [1,-1].includes(event.direction));
    requireStudy(!items.has(event.fixture)||items.get(event.fixture)===event.direction);
    items.set(event.fixture,event.direction);
  }
  for (const [k,items] of signals) {
    const net=[...items.values()].reduce((sum,v)=>sum+v,0);
    const change=Math.sign(net)*Math.min(2,Math.floor(Math.abs(net)/minimum));
    traits[k]=Math.min(100,Math.max(1,traits[k]+change));
  }
  return next;
}

// Replay the ordered club fixture history. A continuous episode opens a single
// meeting when the threshold is crossed, even if a captain changes during it.
export function meetings(club,topic,through,reports) {
  requireStudy(validId(club) && ['minutes','workload'].includes(topic) &&
    positive(through) && through<=1000 && Array.isArray(reports));
  const byFixture=new Map();
  for (const r of reports) {
    if (r.verified!==true || r.club!==club || r.topic!==topic || r.at>through) continue;
    requireStudy(validId(r.player) && positive(r.at));
    if (!byFixture.has(r.at)) byFixture.set(r.at,new Set());
    byFixture.get(r.at).add(r.player);
  }
  const opened=[];
  let above=false;
  for (let at=1;at<=through;at++) {
    const seen=new Set();
    for (let n=Math.max(1,at-5);n<=at;n++) {
      for (const player of byFixture.get(n)??[]) seen.add(player);
    }
    if (seen.size>=2 && !above) opened.push({topic,at});
    above=seen.size>=2;
  }
  return opened;
}

// Use the existing sporting and expiry functions. Only fixture evidence feeds
// this calculation. Neither a meeting nor a conversation creates an observation.
const hour=3_600_000;
export function promiseStudy(role,records,{noticeHours=72,connected=false}={}) {
  requireStudy(['regular','rotation'].includes(role) && Array.isArray(records) &&
    Number.isSafeInteger(noticeHours) && noticeHours>=0 && noticeHours<=96 && typeof connected==='boolean');
  const progress=reviewPromise(role,records);
  const result={target:progress.target,windows:progress.windows,misses:progress.misses};
  if (progress.misses<2) return {...result,stage:progress.misses?'Remedy window':'Monitoring'};
  const expiry=100*hour;
  const notice={at:expiry-noticeHours*hour,completed:progress.windows.length,misses:progress.misses};
  // This scenario asks what could happen at expiry with the same final evidence.
  if (noticeHours<72) return {...result,stage:'Insufficient notice'};
  const outcome=renewalOutcome(progress,notice,expiry,expiry);
  return {...result,stage:outcome==='refused'?'Refusal possible at expiry':'Eligible',
    immediateClaim:canClaim(outcome,connected,expiry,expiry)};
}

const memories=[
  {person:'leo',manager:'kim',event:'Debut',date:'Season 1 · Week 8',privateNote:'Former club confidential'},
  {person:'sol',manager:'kim',event:'Fulfilled promise',date:'Season 2 · Week 17',privateNote:'Confidential follow-up'}
];
// Project only a recognised shared milestone. A new manager does not inherit trust.
export function pairStudy(person,manager) {
  const memory=memories.find(m=>m.person===person && m.manager===manager);
  return memory ? {trust:'Positive',reason:memory.event+' · '+memory.date} : {trust:'Neutral',reason:'No shared history'};
}

const talks={
  encourage:['Asks about a route into the XI','Will support the younger players','Wants clarity about cup starts','Welcomes familiar advice'],
  challenge:['Asks for a quieter follow-up','Wants a specific target','Prefers a private training review','Responds to the challenge'],
  skip:['No talk','No talk','No talk','No talk']
};
// A talk receipt belongs to a club, fixture and phase. Replay cannot replace it.
// One disposable session models a single club and fixture, without a live match clock.
export function talkStudy() {
  let assistant=false,manager='kim';
  const receipts=new Map();
  return {
    delegate(value) {requireStudy(typeof value==='boolean');assistant=value},
    handover() {manager='sam';assistant=false},
    speak(actor,phase,choice) {
      requireStudy(actor===manager || (actor==='assistant' && assistant));
      requireStudy(['before','interval','after'].includes(phase) && typeof choice==='string' && Object.hasOwn(talks,choice));
      const earlier=receipts.get(phase);
      if (earlier) {
        requireStudy(earlier.choice===choice && earlier.actor===actor);
        return earlier;
      }
      const receipt=Object.freeze({actor,phase,choice,reactions:Object.freeze([...talks[choice]])});
      receipts.set(phase,receipt);
      return receipt;
    },
    count(){return receipts.size}
  };
}
