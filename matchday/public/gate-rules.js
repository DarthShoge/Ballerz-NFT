export const policies=[
  ['Community',60,125,150],['Affordable',80,112,100],['Standard',100,100,55],
  ['Premium',125,79,5],['Exclusive',150,54,-60]
].map(([name,price,demand,growth])=>({name,price,demand,growth}));

export function forecast({fans,policy,condition,capacity,cap}){
  const p=policies.find(item=>item.name===policy);
  const open=condition<20?0:Math.floor(capacity*Math.min(100,condition+25)/100);
  const attendance=Math.min(open,Math.floor(fans*p.demand*(100+condition)/20000));
  const gate=Math.min(cap,Math.floor(15*Math.sqrt(attendance)*p.price/100));
  return {open,attendance,gate};
}
export function growth(policy,score,attendance){
  const change=policies.find(p=>p.name===policy).growth;
  return attendance?change+(score[0]>score[1]?140:score[0]===score[1]?45:-25):0;
}
export const wear=6;
export const repairCost=(upkeep,condition)=>Math.ceil(upkeep*(100-condition)/(9*wear));
