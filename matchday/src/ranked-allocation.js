import { createHash } from 'node:crypto';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const compare=(a,b)=>a<b?-1:a>b?1:0;

// The catalogue and participating club IDs are fixed before generating the
// seed. Anyone can reproduce either order from the published inputs.
export function drawOrder(seed,category,ids) {
  const entries=ids.map(id=>({id,key:hash(['ballerz-intake-v1',seed,category,id])}));
  return entries.sort((a,b)=>compare(a.key,b.key)||compare(a.id,b.id)).map(entry=>entry.id);
}

export function rankPasses(pool,claims) {
  const available=new Set(pool.reserved);
  const awarded=new Set();
  const picks=[];
  const priority=new Map(pool.clubOrder.map((club,i)=>[club,i]));
  const ordered=[...claims].sort((a,b)=>a.earnedIntake-b.earnedIntake ||
    priority.get(a.club)-priority.get(b.club) || compare(a.claim,b.claim));
  for (let pass=1;available.size;pass++) {
    const clubsPicked=new Set();
    for (const row of ordered) {
      if (awarded.has(row.claim) || clubsPicked.has(row.club)) continue;
      const mint=row.choices.find(m=>available.has(m));
      if (!mint) continue;
      picks.push({pass,club:row.club,mint,claim:row.claim,earnedIntake:row.earnedIntake});
      clubsPicked.add(row.club);
      awarded.add(row.claim);
      available.delete(mint);
    }
    if (!clubsPicked.size) break;
  }
  return {picks,regular:[...pool.regular,...available],
    carried:ordered.filter(row=>!awarded.has(row.claim)).map(({claim,club,earnedIntake})=>({claim,club,earnedIntake}))};
}
