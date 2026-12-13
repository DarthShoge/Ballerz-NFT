import {createHash} from 'node:crypto';
import {annualWage} from './wage-observations.js';
import {requireClub as check} from './club-names.js';

export const digest=(...values)=>createHash('sha256').update(JSON.stringify(['starters-v1',...values])).digest('hex');
const first='Ari Ben Cai Dara Enzo Felix Gus Hugo Isaac Jae Kai Leon Marco Noel Otis Pavel Quinn Ravi Seth Timo Uri Vic Will Xavi Yuri Zane Anton Bruno Cesar Dario Emil Finn Gavin Harry Idris Jens Keir Lucas Milo Niko Omar Paolo Remy Sam Theo'.split(' ');
const last='Ash Beck Carter Daley Ellis Frost Green Hart Ives Jones Keane Lane Moore Nash Oak Park Quinn Rose Stone Tate Vale Wells Young Bell Cole Dunn Eden Flint Gray Hill James King Lyons Moss North Penn Ross Shaw Webb West York'.split(' ');
export const shape={GK:1,DF:4,MF:4,FW:2};
const positions='GK DF DF DF DF MF MF MF MF FW FW GK DF DF MF MF FW FW'.split(' ');
const ages=[27,24,25,22,21,24,27,25,23,26,22,19,20,21,18,19,20,21];
const levels=[400,400,300,300,300,400,300,300,300,400,300,200,300,200,200,200,200,200];
function player(index,position,ability,age,fee,id,kind,profile){
  const n=index*347%(first.length*last.length);
  const name=first[n%first.length]+' '+last[Math.floor(n/first.length)];
  const floor=kind==='prospect'?650:ability+(age<=21?150:25);
  return {id,name,position,ability,age,fee,kind,profile,range:[floor,floor+(age<=21?180:100)],
    wage:fee?annualWage([ability]).annualBB:0};
}
export function stock(){
  const squads=Array.from({length:80},(_,i)=>positions.map((pos,j)=>
    player(18*i+j,pos,levels[j],ages[j],levels[j]===400?250000:200000,
      'starter-'+(18*i+j),'starter',['pace','passing','defending'][(j+i)%3])));
  const pool=Array.from({length:32},(_,i)=>player(1440+i,Object.keys(shape)[i%4],i<16?250:300,
    i<16?18:23,i<16?1000000:200000,'option-'+i,i<16?'prospect':'starter',i%3?'pace':'passing'));
  return {squads,pool};
}
export function clubStock(club,academy=false){
  const seed=parseInt(digest(club,academy).slice(0,8),16);
  return positions.slice(0,academy?12:18).map((pos,j)=>player(seed%1800+j,pos,academy?150:200,
    academy?17:22,0,'bound-'+club+'-'+(academy?'y':'s')+j,'club-bound','passing'));
}
export function quote(players){
  check(players.length===18 && new Set(players.map(p=>p.id)).size===18);
  for(const pos of Object.keys(shape))check(players.filter(p=>p.position===pos).length===positions.filter(p=>p===pos).length);
  const fee=players.reduce((n,p)=>n+p.fee,0),wage=players.reduce((n,p)=>n+p.wage,0);
  const remaining=5000000-fee-wage;
  check([fee,wage,remaining].every(n=>Number.isSafeInteger(n)&&n>=0),'Insufficient grant for fee and payroll.');
  return {fee,wage,remaining};
}
export function replace(players,out,option){
  const original=players.find(p=>p.id===out);
  check(option && original && original.position===option.position && original.fee && option.fee,'Choose the same position.');
  const result=players.map(p=>p===original?option:p);
  quote(result);
  return result;
}
export function draw(seed,ids){
  check(typeof seed==='string' && /^[a-f0-9]{64}$/.test(seed) && ids.length<=80 &&
    ids.length>0 && new Set(ids).size===ids.length);
  const scores=new Map(ids.map(id=>[id,digest('order',seed,id)]));
  return ids.slice().sort((a,b)=>scores.get(a)<scores.get(b)?-1:scores.get(a)>scores.get(b)?1:0);
}
export function drawWinner(seed,product,ids){
  return draw(digest('prospect',seed,product),ids)[0];
}
