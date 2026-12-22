import {hireTerms} from './staff-market-rules.js';

// Stable preferences by candidate ID. Weights are relative to the asking wage.
const personalities=[
  {name:'Loyal',priority:'Continuity',pay:50,prestige:14,facilities:16,loyalty:32},
  {name:'Ambitious',priority:'Club prestige',pay:50,prestige:45,facilities:16,loyalty:9},
  {name:'Developer',priority:'Facilities',pay:50,prestige:14,facilities:42,loyalty:12},
  {name:'Pragmatic',priority:'Weekly wage',pay:90,prestige:12,facilities:14,loyalty:10}
];
export function personality(person){
  const index=Number(person.id.split('-')[1]);
  return personalities[(index+(person.kind==='youth'?2:0))%personalities.length];
}

export function evaluateOffer(person,site,wage){
  const {staff}=site,traits=personality(person);
  const level=site[person.kind].level,service=staff.service[person.id]??0;
  const prestige=Math.round(traits.prestige*staff.prestige/100);
  const facilities=Math.round(traits.facilities*level/5);
  const loyalty=service?Math.round(traits.loyalty*(0.4+0.6*Math.min(12,service)/12))+
    (site.people[person.id]?.renewal??0):0;
  const fit=prestige+facilities+loyalty;
  // A strong fit can lower the counteroffer by up to 20% of market wages.
  const minimum=Math.ceil(person.wage*Math.max(0.8,1-fit/(traits.pay*2)));
  const pay=Math.round(wage*traits.pay*100/person.wage);
  return {traits,level,service,prestige,facilities,loyalty,minimum,score:pay+fit*100};
}

export function negotiationTerms(person,site,wage){
  const {staff}=site;
  return {...hireTerms({...person,wage},staff),asking:String(person.wage),
    starts:String(staff.windows[person.id]??0),prestige:String(staff.prestige),
    facility:String(site[person.kind].level),service:String(staff.service[person.id]??0),
    renewal:String(site.people[person.id]?.renewal??0),bid:String(staff.bids.find(b=>b.id===person.id)?.version??0)};
}
