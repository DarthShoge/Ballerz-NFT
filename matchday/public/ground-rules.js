export const groundBudget=1100000;
export const stands=['North','East','South','West'];
export const tiers=[
  ['Open end',0,0,0],['Community',5000,75000,2000],['Town',10000,200000,5000],
  ['City',20000,500000,12000],['Regional',35000,1000000,22000],
  ['National',55000,2000000,40000],['Elite',75000,4000000,70000],
  ['Grand',100000,8000000,120000]
].map(([name,seats,cost,upkeep])=>({name,seats,cost,upkeep}));
export const municipal={name:'Municipal Ground',capacity:2500,municipal:true};
// Each complete preset still costs exactly the published price.
export const sideRates=[96,98,102,104];
export function sidePrice(i,level){
  return tiers[level].cost*sideRates[i]/400;
}
export function sectionsFor(site){
  return site.sections?.map(section=>({...section}))??stands.map(side=>({
    name:side+' Stand',colour:site.colour,roof:site.roof,decks:1
  }));
}
export function totals(levels){
  const total=key=>levels.reduce((sum,i)=>sum+tiers[i][key]/4,0);
  return {capacity:total('seats'),cost:levels.reduce((cost,level,i)=>cost+sidePrice(i,level),0),upkeep:total('upkeep')};
}
// All numbers are whole local test BB. Reserve year one only, without a recurring mandate.
export function estimate(old,levels){
  const before=totals(old),after=totals(levels);
  const build=after.cost-before.cost,reserve=after.upkeep-before.upkeep;
  return {...after,build,reserve,due:build+reserve,remaining:groundBudget-after.cost-after.upkeep};
}
// Cumulative real hours on the playtest clock. Staging an expansion does not add time.
export const buildHours=[0,6,12,24,48,72,120,168];
export const hourMs=3600000;
export function durations(site,plan){
  const before=sectionsFor(site),after=sectionsFor(plan);
  return plan.levels.map((level,i)=>{
    const base=buildHours[level]-buildHours[site.levels[i]];
    if(!site.levels[i])return base;
    const roof=before[i].roof===after[i].roof?0:6;
    const decks=Math.abs(before[i].decks-after[i].decks)*6;
    return Math.max(base,roof,decks);
  });
}
export function openLevels(site){
  return site.levels.map((level,i)=>site.works?.[i]?0:level);
}
export function groundOrder(site,plan){
  const {build,reserve}=estimate(site.levels,plan.levels);
  return {...(plan.sections && {sections:plan.sections}),hours:durations(site,plan).join(','),venue:site.id,version:String(site.version),levels:plan.levels.join(','),
    name:plan.name,colour:plan.colour,roof:plan.roof,buildBB:String(build),reserveBB:String(reserve)};
}
