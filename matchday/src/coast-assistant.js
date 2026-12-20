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
export function assistantXI(roster,absence,plan){
  const {formation,tactic}=plan;
  const positions=Object.entries(formations[formation]).flatMap(([pos,n])=>Array(n).fill(pos));
  const xi=[];
  const players=roster.filter(p=>!absence[p.id] && !p.unavailable)
    .map(p=>({...p,ratings:friendlyAttributes(p)}));
  // Assign the most specialised jobs first, leaving the saved shape intact.
  const slots=formationSlots[formation].map((name,i)=>({name,i})).sort((a,b)=>Number(wide.has(b.name))-Number(wide.has(a.name)));
  for(const {name,i} of slots){
    const pos=positions[i],skills=[...essentials[pos]];
    if(wide.has(name))skills.push('pace','crossing','dribbling');
    if(tactic==='press' && pos!=='GK')skills.push('workRate','stamina');
    if(tactic==='possession')skills.push('passing','decisions');
    if(tactic==='counter' && pos==='FW')skills.push('pace');
    const score=p=>skills.reduce((s,k)=>s+p.ratings[k],0);
    const best=players.filter(p=>p.position===pos&&!xi.includes(p.id)).sort((a,b)=>score(b)-score(a))[0];
    if(!best)return null;
    xi[i]=best.id;
  }
  return {formation,tactic,xi,promises:[]};
}

// Only office players signed in the demo draft. Keep a slot per player,
// starting with development promises, then working on the biggest role gap.
export function trainingChoices(team){
  return [...team.players.values()].filter(p=>p.starter?.draftAttributes && !p.absence && !p.inTransit).map(p=>{
    const keys={GK:['handling','reflexes'],DF:['tackling','passing'],MF:['passing','firstTouch'],FW:['finishing','dribbling']}[p.position];
    const attr=p.attributes;
    const skill=keys.sort((a,b)=>attr[a]-attr[b])[0];
    return {p,skill,priority:(p.roleDraft?.role==='development'?30:0)-attr[skill]};
  }).sort((a,b)=>b.priority-a.priority);
}
