import {costs} from './recruitment-rules.js';

// Join the original signing cost to the player's league record by identity.
// Display only. The receipt and available reports remain the source of truth.
export function seasonUse(m){
  const {record}=m.league;
  if(!m.ready || !m.completed || record?.through!==m.completed || m.receipt.season!==m.league.season)return null;
  const forms=new Map(record.players.map(p=>[p.id,p]));
  const claims=new Map(m.receipt.claims.map(c=>[c.player,c.fundedBB]));
  const roster=m.club.squad.players;
  const feesMatch=claims.size===m.receipt.claims.length && new Set(roster.map(p=>p.id)).size===roster.length &&
    roster.every(p=>costs.includes(p.recruitmentBB) && (p.recruitmentBB===0?!claims.has(p.id):claims.get(p.id)===p.recruitmentBB)) &&
    roster.filter(p=>p.recruitmentBB>0).length===claims.size &&
    roster.reduce((s,p)=>s+p.recruitmentBB,0)===m.receipt.spentBB;
  const complete=record.missing.length===0;
  const rows=roster.map(player=>({player,form:forms.get(player.id),fee:feesMatch?player.recruitmentBB:null}));
  const filters=new Map([['all',['All players',rows]]]);
  if(complete){
    filters.set('unused',['No appearances',rows.filter(r=>!r.form)]);
    filters.set('bench',['No starts',rows.filter(r=>!r.form?.starts)]);
  }
  if(feesMatch){
    filters.set('paid',['Grant funded',rows.filter(r=>r.fee>0)]);
    filters.set('free',['Free signings',rows.filter(r=>r.fee===0)]);
  }
  return {rows,filters,complete,feesMatch};
}

export function orderUse(key,ascending=false,complete=true){
  function value(row){
    if(key==='fee')return row.fee;
    return row.form?.[key]??(complete && key!=='rating'?0:null);
  }
  return (a,b)=>{
    const left=value(a),right=value(b);
    if((left===null)!==(right===null))return left===null?1:-1;
    return (left-right)*(ascending?1:-1) || (b.form?.minutes??0)-(a.form?.minutes??0) ||
      a.player.name.localeCompare(b.player.name);
  };
}
