// Offline #245 sensitivity examples. The probabilities are hypothetical.
// No personal records, training actions or changes to the game are used.
import {pathToFileURL} from 'node:url';
import {assessSeason} from './scenarios.mjs';

const subject={player:'example',season:0,traits:{temperament:50,naturalLoyalty:50,adaptability:50,
  ambition:50,professionalism:50,leadership:50,pressureHandling:50,consistency:50}};
const slots=['slot-1','slot-2','slot-7','slot-8','slot-13','slot-14'];
function valid(ok){
  if(!ok)throw Error('Invalid sensitivity example.');
}
function event(fixture,direction){
  return {player:subject.player,season:1,verified:true,trait:'leadership',fixture,direction};
}
function movement(events,minimum){
  return assessSeason(subject,1,events,minimum).traits.leadership-subject.traits.leadership;
}

// One illustrative pair of observations per six-fixture window. Keep
// missing opportunities separate from poor performance or a neutral review.
export function pairedReview(reports){
  valid(Array.isArray(reports)&&reports.length<=100);
  const selected=reports.filter(e=>e.player===subject.player&&e.season===1&&e.verified===true&&
    e.trait==='leadership'&&slots.includes(e.fixture));
  const count=new Set(selected.map(e=>e.fixture)).size;
  // Validate conflicting evidence even with incomplete coverage.
  const delta=movement(selected,3);
  return {count,change:count===slots.length?delta:null};
}

function totals(mass){
  const [downTwo,downOne,flat,upOne,upTwo]=mass;
  return {gain:upOne+upTwo,loss:downOne+downTwo,flat,two:upTwo+downTwo};
}

export function independentReports(count,probability,minimum){
  return distribution(count,probability,minimum,false);
}

// Deliberately biased comparator. This shows why an observer must not be
// free to discard an unfavourable report after seeing its direction.
export function selectiveReports(probability){
  return distribution(18,probability,3,true);
}

function distribution(count,probability,minimum,selective){
  valid([0,3,6,18].includes(count)&&[2,3,4].includes(minimum));
  valid(Number.isFinite(probability)&&probability>=0&&probability<=1);
  // With independent observations and this symmetric estimator only the
  // total number of positive signals matters. Accumulate their exact weights.
  let weights=[1];
  for(let i=0;i<count;i++){
    const next=Array(i+2).fill(0);
    weights.forEach((w,k)=>{
      next[k]+=w*(1-probability);
      next[k+1]+=w*probability;
    });
    weights=next;
  }
  const mass=[0,0,0,0,0];
  weights.forEach((w,n)=>{
    const reports=Array.from({length:count},(_,i)=>event('example-'+i,i<n?1:-1));
    // The representative sequence groups favourable observations first.
    const selected=selective?reports.slice(0,6):reports;
    mass[movement(selected,minimum)+2]+=w;
  });
  return totals(mass);
}

export function pairedReports(first,second,copy){
  for(const x of [first,second,copy])valid(Number.isFinite(x)&&x>=0&&x<=1);
  const mass=[0,0,0,0,0];
  for(let mask=0;mask<64;mask++){
    const reports=slots.map((slot,i)=>event(slot,(mask>>i)&1?1:-1));
    let weight=1;
    for(const i of [0,2,4]){
      const a=reports[i].direction===1,b=reports[i+1].direction===1;
      // The second observation either repeats the first or is independently drawn.
      weight*=(a?first:1-first)*((a===b?copy:0)+(1-copy)*(b?second:1-second));
    }
    mass[pairedReview(reports).change+2]+=weight;
  }
  return totals(mass);
}

// Fixed aggregate examples for the producer. Nothing here identifies a
// player or suggests an actual value for an in-game attribute.
export function comparisons(){
  const estimates=[];
  for(const probability of [0.5,0.65,0.8]){
    for(const count of [3,6,18])for(const minimum of [2,3,4]){
      estimates.push({count,minimum,probability,source:'independent',
        ...independentReports(count,probability,minimum)});
    }
    for(const [source,second,copy] of [['weaker',0.5,0],['half repeated',probability,0.5],['repeated',probability,1]]){
      estimates.push({count:6,minimum:3,probability,source,...pairedReports(probability,second,copy)});
    }
    estimates.push({count:6,minimum:3,probability,source:'best six of eighteen',...selectiveReports(probability)});
  }
  return estimates;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  process.stdout.write(JSON.stringify(comparisons(),null,2)+'\n');
}
