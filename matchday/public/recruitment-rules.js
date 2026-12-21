// S08 Coast playtest. Whole, restricted test BB. No cash balance or token authority.
export const positions='GK DF DF DF DF MF MF MF MF FW FW GK DF DF MF MF FW FW'.split(' ');
// Stable draw indices. Bring on a registered forward or midfielder as needed.
const layouts={
  '4-4-2':[[0],[1,2,3,4],[5,6,7,8],[9,10]],
  '4-3-3':[[0],[1,2,3,4],[6,14,7],[16,9,10]],
  '4-2-3-1':[[0],[1,2,3,4],[6,7],[5,14,8],[9]]
};
export const shapes=Object.keys(layouts);
export function lineup(shape,formationSlots){
  if(!shapes.includes(shape))throw Error('Unknown formation');
  const lines=layouts[shape],xi=lines.flat(),slots=positions.slice();
  xi.forEach((index,i)=>slots[index]=formationSlots[shape][i]);
  return {lines,xi,slots,bench:positions.map((_,i)=>i).filter(i=>!xi.includes(i))};
}
export const advice={
  '4-4-2':'Pair a poacher with a pressing forward. Look for crossing on both flanks.',
  '4-3-3':'Give the centre forward two quick partners. A playmaker and a ball winner can supply the front three.',
  '4-2-3-1':'Build around a playmaker behind the striker. Protect the middle with a ball winner in the deeper pair.'
};

export const costs=[0,100000,300000], tiers=['Standard','Specialist','Cornerstone'];
export const budget=1000000;
// Only identifiers from this catalogue are eligible. All artwork is local.
export const badges=Object.freeze(['Gold chevrons','Red sails','Blue moon','Black crown','Violet flash','Green oak']);
export const money=n=>n.toLocaleString('en-GB')+' BB';
export const tactics={balanced:'Balanced',press:'High press',counter:'Counterattack',wing:'Wing play',possession:'Keep possession'};
export function validate(picks){
  return Array.isArray(picks)&&picks.length===18&&Array.from(picks).every(n=>Number.isInteger(n)&&n>=0&&n<9)
    &&picks.filter(n=>n>=6).length<=2&&spent(picks)<=budget;
}
export const spent=picks=>picks.reduce((s,n)=>s+costs[Math.floor(n/3)],0);
export function choose(picks,i,n){
  if(!Number.isInteger(i)||i<0||i>=18)return null;
  const next=picks.slice();next[i]=n;
  return validate(next)?next:null;
}
export function squad(pool,picks){
  if(!validate(picks))throw Error('Invalid squad selection.');
  return picks.map((n,i)=>pool[i][Math.floor(n/3)][n%3]);
}
export function preset(kind,shape='4-4-2'){
  const p=[0,0,0,1,1,0,0,1,2,0,2,2,0,2,2,1,1,0];
  const plans={finish:[[9,6],[6,6],[5,3],[8,3],[7,4],[2,4]],
    spread:[[5,3],[6,3],[9,3],[2,3],[4,4],[8,5],[7,4],[0,3],[3,4],[10,4]],
    back:[[0,6],[2,6],[3,4],[1,4],[4,4],[7,4]]};
  if(!Object.hasOwn(plans,kind)&&kind!=='free')throw Error('Invalid preset');
  if(shape==='4-3-3'){
    plans.finish=[[9,6],[16,8],[10,5],[6,3],[14,4],[7,5]];
    plans.spread=[[16,5],[6,3],[9,3],[2,3],[4,4],[14,4],[7,5],[0,3],[3,4],[10,5]];
  }else if(shape==='4-2-3-1'){
    plans.finish=[[9,6],[14,6],[5,4],[8,3],[7,4],[6,3]];
    plans.spread=[[5,4],[6,3],[9,3],[2,3],[4,4],[8,5],[7,4],[0,3],[3,4],[14,3]];
  }
  for(const [i,n] of plans[kind]??[])p[i]=n;
  return p;
}

const bands=[[250,350],[350,450],[450,550],[550,700]];
// Only the existing forecast feeds this estimate. The development limit
// remains in the server's training records.
export function potentialEstimate(range,grade,ability=200,work=0){
  if(!range)return {potential:null};
  const centre=(range[0]+range[1])/2;
  const step={none:200,cheap:100,mid:50,good:25,generational:1}[grade];
  const stars=n=>Math.max(1,Math.min(5,Math.round(n/140)));
  const potential=stars(Math.round(centre/step)*step);
  const developing=ability<centre*0.45;
  const extra=developing?Math.max(0,2-work):0;
  const margin=Math.max(0,step/2-20*work)+extra*70;
  const forecastRange=[Math.max(0,Math.floor((range[0]-margin)/10)*10),
    Math.min(1000,Math.ceil((range[1]+margin)/10)*10)];
  const potentialStars=[Math.min(potential,stars(forecastRange[0])),Math.max(potential,stars(forecastRange[1]))];
  return {potential,potentialStars,developing,...(grade!=='none' && {forecastRange})};
}
export function forecast(band,stage){
  const [lo,hi]=bands[band],step=band===3?30:20;
  return [lo+(2-stage)*step,hi-stage*step];
}

export const highSlots=pool=>pool.flatMap((tiers,i)=>tiers[0][0].band===3?[i]:[]);
export function validSwap(pool,pair){
  const high=highSlots(pool);
  return Array.isArray(pair)&&pair.length===2&&high.includes(pair[0])
    &&Number.isInteger(pair[1])&&pair[1]>=0&&pair[1]<positions.length&&!high.includes(pair[1]);
}
export function poolFor(pool,pair){
  if(pair===null)return pool;
  if(!validSwap(pool,pair))throw Error('Invalid potential swap');
  return pool.map((tiers,i)=>{
    if(!pair.includes(i))return tiers;
    const band=pool[i===pair[0]?pair[1]:pair[0]][0][0].band;
    return tiers.map(list=>list.map(p=>{
      const range=forecast(band,p.stage);
      return {...p,band,range,...(p.assessment && {assessment:{...p.assessment,
        ...potentialEstimate(range,p.assessment.grade)}})};
    }));
  });
}
