import {createHash} from 'node:crypto';

// Scores, shots and incidents are outputs of a single fixture. Neither club
// can supply an event sequence, a vote or a proposed winner.
export const EVENT_VERSION=1;
export const ENGINE_VERSION=14;

export function nextEvent(game){
  return game.eventVersion ? {sequence:game.events.length+game.timeline.length+1} : {};
}

// The rating already accounts for saves, goals, creation and discipline.
// For an exact tie on rating and rounded minutes, draw deterministically
// from the played match. No extra engine RNG calls or home-side preference.
export function playerOfTheMatch(performances,shots){
  const eligible=performances.flatMap((team,side)=>team
    .filter(p=>!p.cover && p.minutes>0)
    .map(({playerId,rating,minutes})=>({side,playerId,rating,minutes})));
  if(!eligible.length)return null;
  const rating=Math.max(...eligible.map(p=>p.rating));
  const best=eligible.filter(p=>p.rating===rating);
  const minutes=Math.max(...best.map(p=>p.minutes));
  const tied=best.filter(p=>p.minutes===minutes);
  if(tied.length>1){
    const salt=JSON.stringify(shots.map(s=>[s.second,s.playerId,s.type]));
    const rank=p=>createHash('sha256').update(JSON.stringify(['match-award-v1',salt,p.playerId])).digest('hex');
    const ranks=new Map(tied.map(p=>[p,rank(p)]));
    tied.sort((a,b)=>ranks.get(a)<ranks.get(b)?-1:ranks.get(a)>ranks.get(b)?1:0);
  }
  return {version:1,...tied[0]};
}
