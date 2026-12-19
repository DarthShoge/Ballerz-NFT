import {friendlyAttributes} from './friendly-ratings.js';
import {digest} from './starter-stock.js';
import {positions,costs,forecast,squad} from '../public/recruitment-rules.js';

const types={
  GK:[['Shot stopper','reflexes handling passing pace'],['Sweeper keeper','oneOnOnes pace handling aerial'],['Distributor','passing decisions oneOnOnes reflexes']],
  DF:[['Stopper','tackling positioning passing dribbling'],['Cover defender','pace positioning aerial tackling'],['Ball player','passing vision tackling aerial']],
  FB:[['Overlapper','pace crossing tackling aerial'],['Defensive full-back','tackling positioning crossing dribbling'],['Inverted full-back','passing vision crossing aerial']],
  MF:[['Playmaker','vision passing tackling positioning'],['Ball winner','tackling positioning vision dribbling'],['Runner','stamina offBall aerial passing']],
  WM:[['Winger','crossing pace positioning tackling'],['Inside forward','finishing dribbling crossing tackling'],['Wide creator','passing vision pace finishing']],
  FW:[['Poacher','finishing offBall passing aerial'],['Target forward','aerial passing pace dribbling'],['Pressing forward','workRate pace finishing firstTouch']]
};
const first='Ari Ben Cai Dara Enzo Felix Gus Hugo Isaac Jae Kai Leon Marco Noel Otis Pavel Quinn Ravi Seth Timo Uri Vic Will Xavi Yuri Zane Anton Bruno Cesar Dario Emil Finn Gavin Harry Idris Jens Keir Lucas Milo Niko Omar Paolo Remy Sam Theo'.split(' ');
const last='Ash Beck Carter Daley Ellis Frost Green Hart Ives Jones Keane Lane Moore Nash Oak Park Quinn Rose Stone Tate Vale Wells Young Bell Cole Dunn Eden Flint Gray Hill James King Lyons Moss North Penn Ross Shaw Webb West York'.split(' ');
const family=i=>[1,4].includes(i)?'FB':[5,8].includes(i)?'WM':positions[i];
function random(seed){
  let s=seed>>>0;
  return n=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return Math.floor(s*n/4294967296);};
}
function shuffle(values,next){
  const a=[...values];
  for(let j=a.length-1;j>0;j--){const h=next(j+1);[a[j],a[h]]=[a[h],a[j]];}
  return a;
}
export function draw(club){
  const seed=parseInt(digest('coast-recruitment-v1',club).slice(0,8),16);
  const next=random(seed);
  const development=shuffle([0,0,0,0,0,1,1,1,1,1,1,1,2,2,2,2,3,3],next);
  const names=shuffle(Array.from({length:first.length*last.length},(_,i)=>i),next);
  const path=random(seed^0x273A91);
  return positions.map((position,i)=>costs.map((cost,tier)=>{
    const experience=shuffle([0,1,2],path);
    return types[family(i)].map(([role,keys],variant)=>{
    const index=names.pop(), band=development[i];
    const name=first[index%first.length]+' '+last[Math.floor(index/first.length)];
    const stage=experience[variant],age=[25,22,19,17][band]+stage*2+next(2);
    const range=forecast(band,stage);
    const attributes=friendlyAttributes({position,ability:200,profile:'passing'});
    const [a,b,c,d]=keys.split(' ');
    // Engine units. Each tier has the same net change across all archetypes.
    const tilt=next(3)*0.25;
    attributes[a]+=[1.5,3,4][tier]+tilt;
    attributes[b]+=[1,2,3][tier]-tilt;
    attributes[c]-=[1.5,2,1.5][tier];
    attributes[d]-=[1,1.5,1][tier];
    attributes[a]+=(stage-1)*0.75;
    attributes[b]+=(stage-1)*0.75;
    return {range,stage,id:'bound-'+club+'-'+i+'-'+tier+'-'+variant,name,age,position,number:i+1,band,
      role,keys:[a,b,c,d],cost,attributes,passing:attributes.passing*5,finishing:attributes.finishing*5,
      defending:(attributes.handling??attributes.tackling)*5,stamina:attributes.stamina*5};
    });
  }));
}

export function aiPlan(index){
  const next=random(81343+index*1021),p=positions.map(()=>next(3));
  const order=shuffle(Array.from({length:11},(_,i)=>i),next);
  const stars=index%3;
  order.slice(0,stars).forEach(i=>p[i]+=6);
  order.slice(stars,10-stars*2).forEach(i=>p[i]+=3);
  return p;
}

export function recruitedOpponent(id,index){
  return squad(draw(id),aiPlan(index)).map(({id,name,number,position,attributes,passing,finishing,defending,stamina})=>
    ({id,name,number,position,attributes,passing,finishing,defending,stamina}));
}
