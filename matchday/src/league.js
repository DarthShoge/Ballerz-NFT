import {digest,draw} from './starter-stock.js';
import {requireClub as check} from './club-names.js';
import {PublicKey} from '@solana/web3.js';
import {hash} from './paid-term.js';

export const day=86400000,lock=1800000;
export const prizes=[14,12,10,9,8,6,5,3,2,1].map(n=>1000*n);
export const budget=1800000;
const sum=items=>items.reduce((a,b)=>a+b,0);

// The published draw is also the last tiebreaker. Scheduling never consults rank or wallet age.
export function groups(seed,clubs){
  check(clubs.length===80);
  const order=draw(seed,clubs);
  return Array.from({length:20},(_,i)=>order.slice(4*i,4*i+4));
}
export function fixtures(season,starts,fields,neutral){
  const n=neutral?4:10;
  check(fields.length===(neutral?20:8) && fields.every(c=>c.length===n) &&
    new Set(fields.flat()).size===80 && Number.isSafeInteger(starts));
  return fields.flatMap((ids,division)=>pairings(season,starts,ids,division,neutral));
}

export function divisionDraw(season,ids){
  check(ids.length===10 && new Set(ids).size===10);
  return pairings(season,0,ids,0,false).map(({id,round,sides})=>({id,round:round+1,sides}));
}

function pairings(season,starts,ids,division,neutral){
    const n=ids.length;
    const circle=ids.slice(),games=[];
    for(let r=0;r<n-1;r++){
      for(let i=0;i<n/2;i++){
        const pair=[circle[i],circle[n-i-1]];
        if((r+i)%2)pair.reverse();
        for(let leg=0;leg<(neutral?1:2);leg++){
          const round=r+leg*(n-1);
          const deadline=starts+(neutral?1+round:8+2*round)*day;
          const id=(neutral?'qual-':'league-')+digest(season,division,round,i).slice(0,40);
          games.push({id,division,round,sides:leg?pair.slice().reverse():pair.slice(),deadline,kickoff:deadline+lock,neutral});
        }
      }
      circle.splice(1,0,circle.pop());
    }
    return games;
}

export function standings(ids,games){
  const rows=ids.map((club,lot)=>({club,lot,played:0,won:0,drawn:0,lost:0,points:0,gd:0,gf:0,ready:0,voids:0}));
  const seen=new Set();
  for(const {id,sides,final} of games){
    check(!seen.has(id) && sides.length===2 && sides[0]!==sides[1] && sides.every(x=>ids.includes(x)));
    seen.add(id);
    if(!final)continue;
    const {kind,score,eligible}=final;
    const both=['double-forfeit','double-abandonment'].includes(kind);
    check([undefined,'forfeit','abandoned','no-contest','double-forfeit','double-abandonment'].includes(kind));
    check((both || kind==='no-contest')?score===null:Array.isArray(score) && score.length===2 &&
      score.every(n=>Number.isSafeInteger(n) && n>=0 && n<=999));
    check(Array.isArray(eligible) && new Set(eligible).size===eligible.length && eligible.every(i=>i===0 || i===1));
    if(kind==='double-forfeit')check(!eligible.length);
    if(kind==='forfeit'){
      const ready=score[0]===3?0:1;
      check(score[ready]===3 && score[1-ready]===0 && eligible.every(i=>i===ready));
    }
    for(const [i,club] of sides.entries()){
      const r=rows.find(x=>x.club===club);
      if(kind==='no-contest'){r.voids++;continue;}
      r.played++;
      if(eligible.includes(i))r.ready++;
      if(both){r.lost++;continue;}
      const diff=score[i]-score[1-i];
      r.gf+=score[i];r.gd+=diff;
      if(diff>0){r.won++;r.points+=3;}
      else if(diff===0){r.drawn++;r.points++;}
      else r.lost++;
    }
  }
  return rows.sort((a,b)=>b.points-a.points || b.gd-a.gd || b.gf-a.gf || a.lot-b.lot);
}
export function tables(fields,games){
  return fields.map((ids,i)=>standings(ids,games.filter(g=>g.division===i)));
}
export function tiers(qualifiers,games){
  check(games.length===120 && games.every(g=>g.neutral && g.final));
  const sorted=tables(qualifiers,games);
  return Array.from({length:8},(_,i)=>{
    const start=Math.floor(i/2)*5,offset=(i%2)*2;
    return sorted.slice(start,start+5).flatMap(t=>t.slice(offset,offset+2).map(r=>r.club))
      .sort((a,b)=>qualifiers.flat().indexOf(a)-qualifiers.flat().indexOf(b));
  });
}

// Keep the scheduled moves visible even if a lower tier later needs restructuring.
export function rollover(sorted,departed,queue){
  const clubs=sorted.flat().map(r=>r.club);
  check(sorted.length===8 && sorted.every(t=>t.length===10) && queue.every(c=>!clubs.includes(c)) &&
    new Set([...clubs,...queue]).size===80+queue.length);
  const active=c=>!departed.includes(c);
  const waiting=queue.slice(),pairs=[];
  for(let i=0;i<8;i+=2){
    const upper=sorted[i].map(r=>r.club),lower=sorted[i+1].map(r=>r.club).filter(active);
    const down=upper.slice(8).filter(active),stay=upper.slice(0,8).filter(active);
    const up=lower.splice(0,2),vacancy=lower.splice(0,10-stay.length-up.length);
    const top=[...stay,...up,...vacancy],bottom=[...lower,...down];
    const entrants=waiting.splice(0,10-bottom.length);
    bottom.push(...entrants);
    const structural=[];
    while(bottom.length<8 && top.length>8 && stay.length){
      const c=stay.pop();top.splice(top.indexOf(c),1);bottom.push(c);structural.push(c);
    }
    const merge=top.length+bottom.length<=10 && top.length+bottom.length>=8;
    pairs.push({up,down,vacancy,structural,entrants,upper:merge?[...top,...bottom]:top,lower:merge?[]:bottom,
      status:merge?'merged':top.length===10 && bottom.length===10?'full':top.length>=8 && bottom.length>=8?'resize':'hold'});
  }
  return {pairs,waiting};
}

export function award(club,kind,event,amount){
  const domain=kind==='appearance'?'appearance:v1':'league:'+kind+':v1';
  const reference=String(new PublicKey(hash(JSON.stringify([domain,event,String(new PublicKey(club))]))));
  return {club,kind,event,amount,reference};
}
export function rewards(season,division,ids,games,departed,finish){
  check(ids.length===10 && games.length===90 && games.every(g=>!g.neutral && g.division===division));
  const rows=standings(ids,games),items=[];
  for(const {id,sides,final} of games){
    if(!final)continue;
    for(const i of final.eligible){
      items.push(award(sides[i],'appearance',id,8000));
      if(!final.kind){
        const diff=final.score[i]-final.score[1-i];
        if(diff>=0)items.push(award(sides[i],'result',id,diff?1000:500));
      }
    }
  }
  for(const [index,r] of rows.entries()){
    r.required=Math.ceil((18-r.voids)*85/100);
    if(finish){
      check(r.played+r.voids===18);
      if(!departed.includes(r.club) && r.ready>=r.required && r.required>0){
        items.push(award(r.club,'completion',season,20000),award(r.club,'rank',season,prizes[index]));
      }
    }
    r.earned=sum(items.filter(e=>e.club===r.club).map(e=>e.amount));
  }
  const earned=sum(rows.map(r=>r.earned));
  check(earned<=budget && new Set(items.map(e=>e.reference)).size===items.length);
  return {rows,items,earned,retained:budget-earned};
}

// Only immutable, verified S06 journal entries advance payments. Rebuild after any restart.
// Reserve against a specific pool before accruing and paying. Never change a prior reservation.
export function payments(items,ledger,book){
  const available=new Map(),pools=new Map(),seen=new Set();
  for(const p of ledger.pools.values()){
    if(p.book!==book || p.source==='sponsor' || !['prize','appearance'].includes(p.purpose))continue;
    const key=[p.club,p.purpose,p.unit].join('/');
    if(!pools.has(key))pools.set(key,[]);
    pools.get(key).push(p);available.set(p.id,p.available);
  }
  let paid=0;
  const jobs=[],receipts=[],missing=[];
  for(const item of items){
    const {club,amount,kind,reference}=item;
    check(!seen.has(reference));seen.add(reference);
    const purpose=kind==='appearance'?'appearance':'prize';
    const choices=pools.get([club,purpose,amount].join('/'))??[];
    const prior=ledger.claims.get(reference);
    const p=choices.find(x=>prior?x.id===prior.id:available.get(x.id)>=amount);
    if(!prior && !p){missing.push(item);continue;}
    check(p && (!prior || (prior.amount===amount && prior.book===book && prior.network==='test' &&
      ['reserve','accrue','pay'].includes(prior.action))),'Payment conflicts with the finalized journal.');
    if(prior?.action==='pay'){
      check(prior.recipient===p.recipient && prior.signature);
      paid+=amount;receipts.push({...item,signature:prior.signature});continue;
    }
    if(!prior)available.set(p.id,available.get(p.id)-amount);
    const action=!prior?'reserve':prior.action==='reserve'?'accrue':'pay';
    jobs.push({action,id:p.id,terms:{reference,amount,recipient:p.recipient},approvals:[],setup:false});
  }
  return {paid,jobs,receipts,missing};
}
