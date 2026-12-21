import {groups,states,label,practiceLinks} from '../public/player-ratings.js';
import {createHash} from 'node:crypto';

const bound=(v,lo=1,hi=20)=>Math.max(lo,Math.min(hi,v));
const mean=values=>values.reduce((n,x)=>n+x,0)/values.length;
const links={
  technique:['firstTouch','dribbling'],longShots:['finishing','composure'],heading:['aerial','finishing'],
  marking:['positioning','tackling'],longPassing:['passing','vision'],weakFoot:['firstTouch','passing'],
  setPieceDelivery:['crossing','passing'],tenacity:['workRate','tackling'],concentration:['decisions','positioning'],
  anticipation:['offBall','vision'],teamwork:['workRate','decisions'],flair:['dribbling','vision'],
  acceleration:['pace'],strength:['aerial','stamina'],agility:['pace','dribbling'],balance:['firstTouch','dribbling'],
  jumpingReach:['aerial'],naturalFitness:['stamina'],kicking:['passing'],commandOfArea:['handling','positioning'],
  aerialReach:['aerial','handling'],rushingOut:['oneOnOnes','pace']
};
// Related skills share a small practice benefit. No extra sessions, credits
// or changes to signed ability, fee, ability ceiling or registration records.
function legacyRatings(player, gains={}) {
  const base=player.attributes, result={};
  const identity=createHash('sha512').update('football-profile-1/'+player.id).digest();
  let index=0;
  for(const [group,keys] of Object.entries(groups)) for(const key of keys){
    const draw=identity[index++]/255;
    if(group==='goalkeeper' && player.position!=='GK')continue;
    const linked=links[key]?.map(k=>base[k]).filter(Number.isFinite);
    const centre=linked?.length ? mean(linked) : 12;
    const spread=linked?.length ? 7 : 13;
    result[key]=player.cover==='kickoff'||player.kind==='stand-in'?1:
      bound(base[key] ?? Math.round(centre+(draw-0.5)*spread));
  }
  for(const [source,targets] of Object.entries(practiceLinks)){
    const earned=gains[source]??0;
    if(!Number.isFinite(earned)||earned<=0)continue;
    for(const key of targets) if(result[key]!==undefined)
      result[key]=bound(result[key]+earned/1000*(0.2+result.coachability/100+result.professionalism/100));
  }
  return result;
}

// The authoritative profile for new matches uses hundred-point units.
// Archive attributes and the signed training ledger stay in their original
// units. Never guess the version from a small number (e.g. 12/100).
const limit100=v=>bound(v,1,100);
const mapValues=(values,fn)=>Object.fromEntries(Object.entries(values).map(([k,v])=>[k,fn(v,k)]));
export const simulationUnits=values=>mapValues(values,v=>v/5);

export function ratingsFor(player,gains=player.skillGains??{}) {
  const identity=createHash('sha512').update('football-profile-1/'+(player.profileSeed??player.id)).digest();
  const base=mapValues(player.attributes??{},v=>v*5);
  const supplied=player.ratings100??{};
  for(const [key,value] of Object.entries(supplied)){
    if(!Number.isFinite(value)||value<1||value>100)throw Error('Invalid 100-point rating');
    base[key]=value;
  }
  const values={};
  let index=0;
  for(const [group,keys] of Object.entries(groups))for(const key of keys){
    const draw=identity[index++]/255;
    if(group==='goalkeeper' && player.position!=='GK')continue;
    if(player.cover==='kickoff'||player.kind==='stand-in'){values[key]=1;continue;}
    const linked=links[key]?.map(k=>base[k]).filter(Number.isFinite);
    const centre=linked?.length?mean(linked):60;
    const spread=linked?.length?35:65;
    values[key]=limit100(base[key]??Math.round(centre+(draw-0.5)*spread));
  }
  if(player.cover==='kickoff'||player.kind==='stand-in')return values;
  // Native inputs are pre-training. Legacy templates already include whole
  // earned points and Coast drafts include the full gain.
  for(const [key,gain] of Object.entries(gains)){
    if(!Object.hasOwn(values,key)||!Number.isFinite(gain)||gain<=0)continue;
    const pending=Object.hasOwn(supplied,key)?gain:player.draftAttributes?0:gain%1000;
    values[key]=limit100(values[key]+pending/200);
  }
  const transfer=0.2+(values.coachability+values.professionalism)/500;
  for(const [source,targets] of Object.entries(practiceLinks)){
    const earned=gains[source]??0;
    if(!Number.isFinite(earned)||earned<=0)continue;
    for(const key of targets)if(values[key]!==undefined)
      values[key]=limit100(values[key]+earned/200*transfer);
  }
  return values;
}

export function publicProfile(player,scouted=false,scale=100) {
  const values=scale===100?ratingsFor(player):mapValues(legacyRatings(player,player.skillGains),v=>v*5);
  if(!scouted){
    for(const key of groups.personality)delete values[key];
    for(const key of Object.keys(values))values[key]=Math.round(values[key]);
  }
  return values;
}

export function trainingAdvice(player,values) {
  const focuses=player.position==='GK'?['handling','reflexes','passing']:
    ['passing','crossing','firstTouch','dribbling','finishing','tackling'];
  const weakest=focuses.sort((a,b)=>values[a]-values[b])[0];
  const extra=practiceLinks[weakest].filter(k=>values[k]!==undefined);
  return 'Training suggestion · '+label(weakest)+' also develops '+extra.map(label).join(' and ')+
    '. '+(values.coachability+values.professionalism>=135?'Responds well to focused coaching.':'Allow time for related skills to develop.');
}

// Read-only reconstruction from the latest five reports. Reopening or
// refreshing a fixture never grants another appearance or advances a state.
export function recentState(id,a,history=[],at=0){
  const games=history.filter(g=>g.at<=at&&!g.ruling).slice(0,5);
  const appearances=games.map(g=>({g,p:g.players.find(p=>p.id===id)})).filter(x=>x.p);
  const minutes=appearances.reduce((n,{p})=>n+p.minutes,0);
  const starts=appearances.filter(x=>x.p.started).length;
  const form=appearances.length?mean(appearances.map(x=>x.p.rating))-6.5:0;
  const result=appearances.reduce((n,{g})=>n+Math.sign((g.score?.[0]??0)-(g.score?.[1]??0)),0);
  const missed=games.length-appearances.length;
  const fatigue=appearances.reduce((n,{g,p})=>n+Math.min(1,p.minutes/90)*12*
    Math.max(0,1-(at-g.at)/(86400000*(4.5-a.naturalFitness/8))),0);
  const state={confidence:55+form*11+result*2,morale:60+result*4+starts*1.5-missed*a.ambition/5,
    fatigue:Math.min(30,fatigue),sharpness:65+minutes/14-4*missed,
    familiarity:50,trust:50+starts*6+form*4-3*missed,chemistry:50,
    frustration:10+missed*a.ambition/2-result*2-starts*a.loyalty/10};
  return {...Object.fromEntries(states.map(k=>[k,bound(state[k],0,100)])),
    games:appearances.map(({g})=>({tactic:g.tactic,peers:g.players.filter(p=>p.id!==id).map(p=>p.id)}))};
}

export function kickoffState(context,a,tactic,lineup) {
  const {games,...state}=context??recentState('',a);
  const repeats=games.filter(g=>g.tactic===tactic).length;
  const links=games.reduce((n,g)=>n+g.peers.filter(id=>lineup.has(id)).length,0);
  state.familiarity=bound(50+repeats*8+(a.adaptability-10)*1.5,0,100);
  state.chemistry=bound(50+links*0.8,0,100);
  return state;
}

export function clubContext(players,history,at,scale=100) {
  return Object.fromEntries(players.map(p=>{
    const a=scale===100?simulationUnits(ratingsFor(p)):legacyRatings(p,p.skillGains);
    return [p.id,{recent:recentState(p.id,a,history,at),gains:p.skillGains??{},
      ...(p.draftAttributes&&{drafted:true})}];
  }));
}

export function readinessView(state) {
  return Object.fromEntries(states.map(k=>[k,Math.round(state[k])]));
}
