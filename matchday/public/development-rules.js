// Local coaching staff prepare plans. Weekly training retains all booking authority.
export const specialists=[
  {name:'Passing coach',positions:['DF','MF','FW','GK'],goal:'Passing'},
  {name:'Goalkeeping coach',positions:['GK'],goal:'Reflexes'},
  {name:'Defensive coach',positions:['DF','MF'],goal:'Tackling'},
  {name:'Attacking coach',positions:['MF','FW'],goal:'Finishing'},
  {name:'Technique coach',positions:['DF','MF','FW'],goal:'First touch'}
];
export const drills={
  Handling:'Collect a low cross and secure the rebound.',
  Reflexes:'React to a deflected shot from close range.',
  Passing:'Find the free teammate with a two-touch pass.',
  'First touch':'Receive on the half-turn away from pressure.',
  Finishing:'Finish a cutback first time across the keeper.',
  Dribbling:'Beat a defender before entering the box.',
  Crossing:'Deliver an early ball behind the back line.',
  Tackling:'Delay the attacker and tackle after a heavy touch.'
};
export const skillFor=goal=>goal==='First touch'?'firstTouch':goal.toLowerCase();
export const scoutHours=6,reviewHours=24;
export const scoutCapacity=[1,2,4,6,9,12];
export function eligible(player,specialist){
  return player.trainingId && !player.unavailable && specialist.positions.includes(player.position);
}
