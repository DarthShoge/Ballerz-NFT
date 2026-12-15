import {capacityPlan,roleOptions} from './role-capacity.js';

export function formationPlayers(players,shape,preferred=[]){
  const fit=players.filter(p=>!p.unavailable);
  const byId=new Map(fit.map(p=>[p.id,p]));
  const ordered=[...new Set([...preferred.map(id=>byId.get(id)).filter(Boolean),
    ...fit.sort((a,b)=>b.ability-a.ability)])];
  return Object.entries(shape).flatMap(([pos,count])=>ordered.filter(p=>p.position===pos).slice(0,count));
}

// Rebuild positions and role eligibility from the current squad. Signed draft
// rows never supply ratings, age, training results or contract evidence.
export function validPlan(players,plan,formations,tactics){
  const {formation,tactic,xi,promises}=plan;
  if(!Object.hasOwn(formations,formation) || !Object.hasOwn(tactics,tactic) ||
      !Array.isArray(xi) || xi.length!==11 || new Set(xi).size!==11 ||
      !Array.isArray(promises) || promises.length>48)return false;
  const starters=formationPlayers(players,formations[formation],xi);
  if(starters.length!==11 || starters.some((p,i)=>xi[i]!==p.id))return false;
  const rows=[];
  for(const row of promises){
    if(!row || Object.getPrototypeOf(row)!==Object.prototype || Object.keys(row).length!==3 ||
      !['id','role','start'].every(k=>Object.hasOwn(row,k)))return false;
    const p=players.find(x=>x.id===row.id);
    if(!p || p.unavailable || !roleOptions(p,players,p.age).roles.includes(row.role))return false;
    rows.push({...row,positions:[p.position]});
  }
  try{
    const result=capacityPlan(rows,formations[formation]);
    return Object.values(result).every(r=>r.required===r.assigned);
  }catch{return false;}
}
