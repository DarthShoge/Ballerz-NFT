// One fictional club, one game year at most. A day represents a complete
// game week. This study cannot place orders, schedule sessions or fetch data.
import {GAME_WEEK_MS} from '../../src/world-clock.js';
import {jobs,quote,rehearsal,orderCost} from './rehearsal.mjs';

const start=Date.UTC(2026,0,1);
const cases=new Map([
  ['manual',[]], ['complete',[1,1,1]], ['plan',[1]], ['outage',[0,0,0,0,0,0]],
  ['retry',[0,1,0,1,0,1]], ['revoked',[0,1]], ['arrears',[]]
]);
function requireValue(ok){
  if(!ok)throw Error('Invalid calendar example.');
}
function bounded(value){
  requireValue(Number.isSafeInteger(value) && value>=0 && value<=1_000_000_000);
}

// Each position in days is a fresh, explicit sample choice. Omitted days,
// unknown scenarios and extra terms fail closed. Only earned fees use up
// the rolling club budget. Failed work still uses the compute allowance.
export function calendar(options){
  const keys=['days','income','wages','ownerCap','managerCap','attemptCap','costMillis','computeCapMillis'];
  requireValue(options && Object.getPrototypeOf(options)===Object.prototype &&
    Reflect.ownKeys(options).length===keys.length && keys.every(key=>Object.hasOwn(options,key)));
  const {days,income,wages,ownerCap,managerCap,attemptCap,costMillis,computeCapMillis}=options;
  for(const key of keys.slice(1))bounded(options[key]);
  requireValue(Array.isArray(days) && days.length>=1 && days.length<=52);
  requireValue(Object.getPrototypeOf(days)===Array.prototype && Reflect.ownKeys(days).length===days.length+1);
  const rows=[];
  let balance=income;
  for(let i=0;i<days.length;i++){
    requireValue(Object.hasOwn(days,i) && cases.has(days[i]));
    const choice=days[i];
    const recent=rows.slice(-6);
    const spent=key=>recent.reduce((sum,r)=>sum+r[key],0);
    const budget=Math.min(ownerCap,managerCap)-spent('charged');
    let room=attemptCap-spent('attempts');
    let compute=computeCapMillis-spent('computeMillis');
    const order=rehearsal({income:balance,wages,budget});
    let outcome;
    if(choice==='manual') outcome='Manual';
    else if(choice==='arrears') outcome='Debt';
    else if(balance-wages<quote) outcome='Protect wages';
    else if(budget<quote) outcome='BB limit';
    else if(!room || compute<costMillis) outcome='Compute limit';
    else{
      order.approve('owner',quote);
      for(const succeeded of cases.get(choice)){
        if(!room || compute<costMillis){
          outcome='Stopped at compute limit';
          break;
        }
        const {attempts,delivered}=order.snapshot();
        order.deliver(jobs[delivered].id,succeeded?'delivered':'failed','run-'+(attempts+1));
        room--;
        compute-=costMillis;
      }
      const state=order.stop(choice==='revoked'?'Appointment revoked':'Expired');
      outcome??=state.state;
    }
    const snapshot=order.snapshot();
    const receipt=orderCost(snapshot,costMillis);
    balance-=receipt.charged;
    const deadline=new Date(start+(i+1)*GAME_WEEK_MS).toISOString();
    const blocker=outcome==='BB limit'
      ? ownerCap===managerCap?'Both budgets':ownerCap<managerCap?'Owner budget':'Manager budget'
      : ['Compute limit','Stopped at compute limit'].includes(outcome)
        ? !room?'Attempt allowance':'Provider budget'
        : '';
    rows.push({week:i+1,deadline,choice,outcome,blocker,balance,delivered:snapshot.delivered,...receipt});
  }
  return rows;
}
