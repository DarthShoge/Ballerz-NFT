// Isolated handover study. A closed set of fictional people and registry
// events stands in for authenticated sessions and signed club records.
// The offline builder supplies the existing staff catalogue and draft filter.
export function draftStudy(staff,staffBrief,role){
  const spec=staff.find(s=>s.role===role);
  if(!spec)throw Error('Unknown sample appointment.');
  const recipients=new Map([
    ['Appointed manager','manager'],['Club owner','owner'],['Editor','editor']
  ]);
  const recipient=recipients.get(spec.recipient);
  if(!recipient)throw Error('Unknown sample audience.');
  const current={role,active:true,appointee:'coach-1',club:'Vale',epoch:1,ownerEpoch:1,
    recipient,seat:1,source:1,clock:0};
  // The original mandate and source snapshot cannot represent a new owner
  // or corrected evidence. A fresh study is needed in either case.
  const cutoff=60;
  let activeReference=null,ticket=null,record=null;
  let next=0,workerNumber=1;

  // These events are controlled by the study driver, never by draft text.
  function change(event){
    switch(event){
      case 'revoked':current.active=false;current.epoch++;break;
      case 'restored':current.active=true;current.epoch++;break;
      case 'replacement':current.appointee='coach-'+(++workerNumber);current.epoch++;break;
      case 'club':current.club='Moor End';current.epoch++;break;
      case 'sale':current.ownerEpoch++;break;
      case 'handover':current.recipient='successor';current.seat++;break;
      case 'rehired':current.recipient=recipient;current.seat++;break;
      case 'evidence':current.source++;break;
      case 'last-minute':current.clock=Math.max(current.clock,cutoff-1);break;
      case 'expired':current.clock=cutoff;break;
      default:throw Error('Unknown sample event.');
    }
    if(!valid(ticket)){
      activeReference=null;
      ticket=null;
      record=null;
    }
  }
  function valid(ticket){
    return ticket && current.club==='Vale' && current.ownerEpoch===1 && current.source===1 &&
      current.active && current.clock<cutoff &&
      ['role','appointee','club','epoch','ownerEpoch','recipient','seat','source']
        .every(field=>ticket[field]===current[field]);
  }
  function allowed(viewer){
    return typeof viewer==='string' && viewer===current.recipient;
  }
  function request(viewer){
    if(!allowed(viewer)||!valid(current))return null;
    // Keep one draft per unchanged appointment and source. A retry or a
    // second device should not create another queue entry in this study.
    if(!activeReference){
      activeReference=Object.freeze({id:++next});
      ticket={...current};
    }
    return activeReference;
  }
  function prepare(reference,worker,suggestion){
    if(reference!==activeReference||!valid(ticket)||worker!==current.appointee||!suggestion||
      Object.getPrototypeOf(suggestion)!==Object.prototype||Reflect.ownKeys(suggestion).length!==1)return false;
    const field=Object.getOwnPropertyDescriptor(suggestion,'draftFor');
    if(!field?.enumerable||field.value!==role)return false;
    // Only a known draft code can cross this boundary. No free-text, tool,
    // recipient or source supplied by the worker is retained.
    if(!record){
      const reviewed=staffBrief(ticket,current,{draftFor:role});
      record=Object.freeze({...reviewed,reads:spec.reads,role});
    }
    return true;
  }
  function read(reference,viewer){
    if(reference!==activeReference||!allowed(viewer)||!valid(ticket))return null;
    return record?{...record}:null;
  }
  return Object.freeze({change,request,prepare,read});
}
