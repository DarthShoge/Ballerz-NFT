import {shape,digest} from './starter-stock.js';
import {friendlyAttributes} from './friendly-ratings.js';
import {requireClub as check} from './club-names.js';
import {matchTeams,clubs} from './football.js';
import {simulateMatch} from './match-engine.js';

const count=(players,pos)=>players.filter(p=>p.position===pos).length;
export const legalXI=(players,required=shape)=>Object.entries(required).every(([pos,n])=>count(players,pos)>=n);
export function lineup(registered,absence,fixture,required=shape){
  check(new Set(registered.map(p=>p.id)).size===registered.length &&
    registered.every(p=>p.kind!=='stand-in' && Object.hasOwn(shape,p.position)));
  const available=registered.filter(p=>!absence[p.id]);
  const xi=[];
  for(const [pos,n] of Object.entries(required)){
    const fit=available.filter(p=>p.position===pos).sort((a,b)=>b.ability-a.ability);
    for(let j=0;j<n;j++)xi.push(fit[j]??{
      id:'ai-'+digest(fixture,pos,j),name:'AI stand-in · '+pos,position:pos,ability:0,kind:'stand-in'});
  }
  return {xi,available};
}
// Absence comes from the match operator. Restoring only verified injuries must solve every shortage.
export function allowance(registered,absence,used,required=shape){
  const {xi}=lineup(registered,absence,'review',required);
  const need=xi.filter(p=>p.kind==='stand-in').length;
  check([used.normal,used.injury].every(n=>Number.isSafeInteger(n)&&n>=0));
  if(!need)return {need,eligible:true,charge:null};
  if(need<=2 && used.normal<4)return {need,eligible:true,charge:'normal'};
  if(need<=2 && used.injury<2 && registered.length>=13 &&
    legalXI(registered.filter(p=>!absence[p.id] || absence[p.id]==='injury'),required))
    return {need,eligible:true,charge:'injury'};
  return {need,eligible:false,charge:null};
}
export function matchPlayer(p,i){
  const template=clubs[0].squad.find(x=>x.position===p.position);
  const attributes=p.draftAttributes?friendlyAttributes(p):{};
  const strength=p.kind==='stand-in'?1:Math.max(2,Math.round(p.ability/30));
  if(!p.draftAttributes)for(const [k,v] of Object.entries(template.attributes)){
    attributes[k]=p.kind==='stand-in'?1:Math.max(1,Math.min(20,Math.round(v*strength/14)+(p.profile===k?2:0)+Math.trunc((p.skillGains?.[k]??0)/1000)));
  }
  return {id:p.id,name:p.name,number:i+1,position:p.position,attributes,
    ...(p.kind==='stand-in' && {cover:'kickoff'}),
    passing:attributes.passing*5,finishing:attributes.finishing*5,stamina:attributes.stamina*5,
    defending:(attributes.handling??attributes.tackling)*5};
}
export function playSheets(sheets,seed,record){
  const teams=sheets.map(s=>({id:s.id,name:s.name,squad:s.players.map(matchPlayer)}));
  let n=parseInt(digest(seed).slice(0,8),16);
  const rng=()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296);
  const result=simulateMatch(matchTeams(sheets.map(s=>s.plan),teams),rng);
  record?.(teams,result);
  return {score:result.score,engineVersion:result.engineVersion,kind:result.kind,
    ...(result.playedScore && {playedScore:result.playedScore,stoppage:result.stoppage}),abandonmentEligible:result.abandonmentEligible};
}
