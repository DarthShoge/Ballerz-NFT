// Ring-fenced local playtest credit. No connection to gate income or treasury.
export const facilityBudget=950000;
function stages(rows){
  return rows.map(([name,cost,hours,slots],level)=>({name,cost,hours,slots,level}));
}
export const facilities={
  coaching:stages([
    ['Practice pitch',0,0,1],
    ['Coaching room',15000,6,3],
    ['Training pavilion',35000,12,6],
    ['Analysis suite',70000,24,10],
    ['Indoor centre',120000,48,14],
    ['Performance centre',180000,96,18]
  ]),
  youth:stages([
    ['Junior pitch',0,0,1],
    ['Youth clubhouse',20000,8,2],
    ['Academy pitches',45000,18,4],
    ['Skills centre',85000,36,6],
    ['Academy campus',150000,72,9],
    ['Youth institute',230000,120,12]
  ])
};
export const goals=player=>player.position==='GK'?['Handling','Reflexes','Passing']:
  ['Passing','First touch','Finishing','Dribbling','Crossing','Tackling'];

export function buildTerms(site,kind){
  const next=facilities[kind][site[kind].level+1];
  return {kind,level:String(next.level),costBB:String(next.cost),hours:String(next.hours),remainingBB:String(site.remaining)};
}
