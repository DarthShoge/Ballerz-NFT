// Fictional demand for one service week. This model runs only the staff
// rehearsal. No request, provider, provider bill or sporting action leaves it.
import {jobs,quote,rehearsal} from './rehearsal.mjs';

const clubCount=80;
const cohortSize=8;
const attemptLimit=6;
const sharedLimit=6;
const allowedPolicies=['arrival','club','shared','retries'];
const patterns=['healthy','interruption','outage'];

function check(value){
  if(!value)throw Error('Invalid capacity example.');
}
function bounded(value,lo,hi){
  check(Number.isSafeInteger(value)&&value>=lo&&value<=hi);
}

export function compareDemand({policy,pattern,capacity,linked=true,first=0,requests=1}){
  check(allowedPolicies.includes(policy)&&patterns.includes(pattern)&&typeof linked==='boolean');
  bounded(capacity,0,clubCount*attemptLimit);
  bounded(first,0,clubCount-1);
  bounded(requests,1,100);
  const accepted=new Map(),usage=new Map();
  // The first eight clubs in the fixed register form the comparison group.
  // Linked status is a study assumption. No identity is inferred by this code.
  for(let club=0;club<clubCount;club++){
    const group=linked&&club<cohortSize?0:club;
    if(!usage.has(group))usage.set(group,{calls:0,retries:0});
    for(let device=0;device<requests;device++){
      if(accepted.has(club))continue;
      const order=rehearsal();
      order.approve('owner',quote);
      accepted.set(club,{club,order,group,retry:false});
    }
  }
  let calls=0;
  function run(entry){
    const {club,order,group,retry}=entry;
    const used=usage.get(group);
    if(calls>=capacity)return false;
    if(policy==='shared'&&used.calls>=sharedLimit)return false;
    if(policy==='retries'&&retry&&used.retries>=sharedLimit)return false;
    const {state,attempts,delivered}=order.snapshot();
    if(state!=='Active'||attempts>=attemptLimit)return false;
    const fails=club<cohortSize&&(pattern==='outage'||(pattern==='interruption'&&attempts===0));
    const item=jobs[delivered].id;
    const outcome=fails?'failed':'delivered';
    const receipt='run-'+(attempts+1);
    order.deliver(item,outcome,receipt);
    // A repeated reply for the same attempt must not grant work or retries.
    order.deliver(item,outcome,receipt);
    calls++;
    used.calls++;
    if(retry)used.retries++;
    entry.retry=fails;
    return true;
  }
  const turn=i=>accepted.get((first+i)%clubCount);
  if(policy==='arrival'){
    for(let i=0;i<clubCount;i++){
      const entry=turn(i);
      // This proposal exhausts one club before admitting the next.
      for(let n=0;n<attemptLimit;n++)if(!run(entry))break;
    }
  }else{
    // Rotate through the same fixed population. No order can take another
    // turn before all the others have had an opportunity in this round.
    for(let round=0;round<attemptLimit;round++){
      for(let i=0;i<clubCount;i++)run(turn(i));
    }
  }
  const rows=Array.from(accepted.values(),({club,order})=>{
    const {charged,returned,held,attempts,delivered,wages,grant}=order.stop('Expired');
    check(!held&&charged+returned===quote&&wages===1500&&grant===9000);
    return {club,attempts,delivered,charged,returned};
  });
  const cohort=rows.slice(0,cohortSize),others=rows.slice(cohortSize);
  const count=(list,n)=>list.filter(r=>r.delivered>=n).length;
  const sum=(list,key)=>list.reduce((total,row)=>total+row[key],0);
  check(calls===sum(rows,'attempts'));
  return {rows,calls,unused:capacity-calls,charged:sum(rows,'charged'),returned:sum(rows,'returned'),
    cohortCalls:sum(cohort,'attempts'),cohortPlans:count(cohort,1),cohortComplete:count(cohort,jobs.length),
    otherPlans:count(others,1),otherComplete:count(others,jobs.length)};
}

// Embed aggregate figures only. The browser never receives the per-club
// receipts or any code that allocates work.
export function demandExamples(){
  const results=[];
  for(const pattern of patterns)for(const linked of [true,false]){
    for(const capacity of [0,40,80,160,240,480])for(const policy of allowedPolicies){
      const {rows,...metrics}=compareDemand({pattern,linked,capacity,policy});
      results.push({pattern,linked,capacity,policy,...metrics});
    }
  }
  return results;
}
