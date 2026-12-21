import {ratingsFor,simulationUnits} from './player-development.js';
import {formationSlots,formations} from './match-formations.js';
import {friendlyAttributes} from './friendly-ratings.js';

export const modes=['off','scout','selection','training','both'];
export function appointment(team,owner,epoch){
  const a=team.assistant;
  return a && a.owner===owner && a.epoch===epoch && team.recruitment?.season===a.season ? a : null;
}
const essentials={
  GK:['handling','reflexes','oneOnOnes'],DF:['positioning','tackling','aerial'],
  MF:['passing','firstTouch','vision'],FW:['offBall','finishing','composure']
};
const wide=new Set(['LB','RB','LWB','RWB','LW','RW','LM','RM']);
export function assistantXI(roster,absence,plan,contexts={},reasons=[]){
  const {formation,tactic}=plan;
  const positions=Object.entries(formations[formation]).flatMap(([pos,n])=>Array(n).fill(pos));
  const xi=[];
  const players=roster.filter(p=>!absence[p.id] && !p.unavailable)
    .map(p=>{
      const attributes=friendlyAttributes(p);
      const full=simulationUnits(ratingsFor({...p,attributes},p.skillGains));
      return {...p,ratings:{...attributes,...full},recent:contexts[p.id]?.recent};
    });
  // Assign the most specialised jobs first, leaving the saved shape intact.
  const slots=formationSlots[formation].map((name,i)=>({name,i})).sort((a,b)=>Number(wide.has(b.name))-Number(wide.has(a.name)));
  for(const {name,i} of slots){
    const pos=positions[i],skills=[...essentials[pos]];
    if(wide.has(name))skills.push('pace','crossing','dribbling');
    if(tactic==='press' && pos!=='GK')skills.push('workRate','stamina');
    if(tactic==='possession')skills.push('passing','decisions');
    if(tactic==='counter' && pos==='FW')skills.push('pace');
    if(pos==='GK')skills.push('commandOfArea','rushingOut');
    else if(pos==='DF')skills.push('marking','concentration');
    else if(pos==='MF')skills.push('teamwork','technique');
    else skills.push('anticipation','acceleration');
    if(['press','gegenpress','chase'].includes(tactic))skills.push('tenacity','determination');
    if(tactic==='wing' && pos==='FW')skills.push('heading','jumpingReach');
    const score=p=>skills.reduce((s,k)=>s+p.ratings[k],0)/skills.length+
      (p.recent?((p.recent.sharpness-65)*0.015-p.recent.fatigue*0.06):0);
    const best=players.filter(p=>p.position===pos&&!xi.includes(p.id)).sort((a,b)=>score(b)-score(a))[0];
    if(!best)return null;
    xi[i]=best.id;
    const strengths=[...new Set(skills)].sort((a,b)=>best.ratings[b]-best.ratings[a]).slice(0,2);
    reasons[i]={slot:name,strengths};
  }
  return {formation,tactic,xi,promises:[]};
}

// Only office players signed in the demo draft. Keep a slot per player,
// starting with development promises, then working on the biggest role gap.
export function trainingChoices(team){
  return [...team.players.values()].filter(p=>p.starter?.draftAttributes && !p.absence && !p.inTransit).map(p=>{
    const keys={GK:['handling','reflexes'],DF:['tackling','passing'],MF:['passing','firstTouch'],FW:['finishing','dribbling']}[p.position];
    const attr=p.attributes;
    const values=simulationUnits(ratingsFor({...p.starter,attributes:attr}));
    const skill=keys.sort((a,b)=>attr[a]-attr[b])[0];
    const development=p.roleDraft?.role==='development';
    return {p,skill,focus:{other:keys[1],equal:attr[skill]===attr[keys[1]],development},
      priority:(development?30:0)-attr[skill]+(values.professionalism+values.coachability)/40};
  }).sort((a,b)=>b.priority-a.priority);
}
