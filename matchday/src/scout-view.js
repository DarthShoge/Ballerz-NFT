import {roleOptions} from '../public/role-capacity.js';
import {potentialEstimate} from '../public/recruitment-rules.js';

export const grades=['none','cheap','mid','good','generational'];
export function abilityReport(value){
  if(!Number.isFinite(value))return {};
  const low=Math.min(950,Math.floor(value/50)*50);
  return {abilityRange:[low,low+50]};
}
// #271, #286. Use overlapping bands on a shared ten-point scale.
// The centre changes only at five-point boundaries, so comparing grades
// cannot split the most precise ordinary report.
export function interval(value,level){
  if(!Number.isFinite(value)||value<1||value>100)throw Error('Invalid scouting input');
  if(level===4)return [value];
  const centre=Math.round(value/10)*10;
  if(level<=1){
    const base=Math.max(0,Math.min(80,centre-10));
    const extra=level===0?2:0;
    return [Math.max(1,base-extra),Math.min(100,base+20+extra)];
  }
  const width=level===2?10:5;
  const low=Math.max(0,Math.min(100-width,level===2?centre-5:Math.floor(value/5)*5));
  return [Math.max(1,low),low+width];
}
const mean=ns=>ns.reduce((a,b)=>a+b,0)/ns.length;
const stars=value=>Math.max(1,Math.min(5,Math.round(value)));
const skills={GK:['handling','reflexes','oneOnOnes'],DF:['tackling','positioning','aerial'],
  MF:['passing','firstTouch','dribbling'],FW:['finishing','firstTouch','dribbling']};
export function freePlayer(p){
  return p.kind==='club-bound'||p.cost===0||/^bound-.*-(?:\d+-0-\d+|[sy]\d+)$/.test(p.id);
}
export function assessment(p,grade='none',minutes=0,sessions=0,potential=p.range){
  const rank=grades.indexOf(grade);
  if(rank<0)throw Error('Unknown scouting grade');
  const scouted=rank>0;
  const values={...Object.fromEntries(Object.entries(p.attributes??{}).map(([k,v])=>[k,v*5])),...p.profileRatings};
  const work=Math.ceil(minutes/90)+sessions;
  const level=rank===4?4:Math.min(3,rank+(work>=1)+(work>=2)+(work>=4));
  const forecast=potentialEstimate(potential,grade,p.ability,work);
  const padding=forecast.developing && level<4?Math.max(0,2-work):0;
  const ranges=Object.fromEntries(Object.entries(values).map(([k,v])=>{
    const band=interval(v,level);
    return [k,padding?[Math.max(1,band[0]-padding),Math.min(100,band[1]+padding)]:band];
  }));
  const readings=skills[p.position].filter(k=>ranges[k]).map(k=>mean(ranges[k]));
  const technical=readings.length?stars(3+(mean(readings)-56)/10):null;
  return {technical,...forecast,scouted,grade,minutes,sessions,...(freePlayer(p)&&{ranges})};
}

// Explicitly select fields for free players. Do not forward engine fields,
// training deltas, generation inputs or the four legacy attribute aliases.
export function observedPlayer(p,report,force=false){
  if(!force&&!freePlayer(p))return {...p,assessment:report};
  const out={assessment:report,...abilityReport(p.ability)};
  for(const key of ['id','position','number','name','age','kind','role','keys','cost','band','stage','range',
    'profile','recruitmentBB','fee','wage','trainingId','unavailable','readiness','trainingAdvice',
    'cover','mint','arrival','offeredRoles']){
    if(Object.hasOwn(p,key))out[key]=p[key];
  }
  if(p.draftAttributes)out.drafted=true;
  return out;
}

export function officeView(data){
  for(const club of data.clubs){
    const team=club.squad;
    if(!team)continue;
    const roster=team.players;
    if(roster.some(freePlayer)){
      team.players=roster.map(p=>{
        const report=p.assessment??assessment(p);
        const visible=observedPlayer(p,report);
        if(report.forecastRange)visible.range=report.forecastRange;
        if(p.attributes)visible.offeredRoles=roleOptions(p,roster,p.age).roles;
        return visible;
      });
    }
    if(team.sheet)for(const k of ['xi','fit']){
      team.sheet[k]=team.sheet[k].map(p=>{
        if(!freePlayer(p))return p;
        const visible=observedPlayer(p,undefined);
        delete visible.range;
        return visible;
      });
    }
  }
  return data;
}

export function fixtureView(data,lookup){
  data.clubs=data.clubs.map(c=>({...c}));
  for(const [side,club] of data.clubs.entries()){
    const practiceOpponent=data.practice && side!==data.side;
    club.squad=club.squad.map(p=>{
      if(!practiceOpponent&&!freePlayer(p)&&!p.profileSeed)return p;
      const profiles=data.profiles?.[side];
      const profileRatings=profiles?.[p.id];
      const info=side===data.side?lookup?.get(p.id):null;
      const report=assessment({...p,profileRatings,kind:'club-bound',ability:info?.ability},
        info?.grade,info?.minutes,info?.sessions,info?.range);
      if(profiles)delete profiles[p.id];
      return observedPlayer(p,report,true);
    });
  }
  return data;
}
