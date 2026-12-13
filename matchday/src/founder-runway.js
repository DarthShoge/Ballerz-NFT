import {APPEARANCE_BB} from './appearance-rewards.js';
import {annualWage} from './wage-observations.js';

function units(n){
  if(!Number.isSafeInteger(n)||n<0)throw Error('Expected nonnegative whole units.');
  return n;
}
const prizes=[14000,12000,10000,9000,8000,6000,5000,3000,2000,1000];
const fixtures=90,clubs=10,seasonDays=52,years=15,limit=100000,bursary=5000000;
const perFixture=APPEARANCE_BB*2+1000;
const awards=clubs*20000+prizes.reduce((a,b)=>a+b,0);
const division=fixtures*perFixture+awards;
const payroll=[[6,200],[8,300],[4,400]].reduce((total,[n,a])=>total+n*annualWage(Array(8).fill(a)).annualBB,0);
export function credit(rank){
  if(units(rank)<1 || rank>limit)throw Error('Outside lifetime cohort.');
  return Math.round((limit-rank)*250000/(limit-1));
}

// No recycled receipts, sponsors, token buyers or additional issuance in the base case.
export function runway({count=limit,supply=1e12,lockedBps=1000,seasonCashCents=2000000,
  txLamports=10000,rentLamports=2000000,feeReserve=500e9,cashReserve=30000000}={}){
  if(!units(count) || count%clubs || count>limit || units(lockedBps)>10000)throw Error('Invalid cohort.');
  for(const n of [seasonCashCents,txLamports,rentLamports,feeReserve,cashReserve,supply])units(n);
  const locked=Number((BigInt(supply)*BigInt(lockedBps)+9999n)/10000n);
  const game=supply-locked,divisions=count/clubs;
  let credits=0;
  for(let i=1;i<=count;i++)credits+=credit(i);
  const grants=count*bursary,perSeason=division*divisions,rewards=years*perSeason;
  const total=grants+credits+rewards;
  const history=[];
  // Conservative sizing assumption: separate reserve, accrual and payment for each award.
  // Allow for both sides of every draw and one completion and placement per team.
  const obligations=divisions*(fixtures*4+clubs*2);
  const feePer=units(units(3*txLamports)+rentLamports);
  const annualLamports=units(obligations*feePer);
  const network=units(years*annualLamports),cash=units(years*seasonCashCents);
  for(let season=1;season<=years;season++){
    const paid=grants+credits+season*perSeason;
    history.push({season,day:season*seasonDays,paid,outstanding:total-paid,remaining:game-paid,
      feesAndRent:season*annualLamports,cashCents:season*seasonCashCents});
  }
  return {count,locked,game,grants,credits,rewards,perSeason,total,headroom:game-total,network,cash,
    feeGap:Math.max(0,network-feeReserve),cashGap:Math.max(0,cash-cashReserve),payroll,
    tenthSurplus:18*APPEARANCE_BB+20000+prizes.at(-1)-payroll,firstSquadLeft:bursary-3800000-payroll,
    bbFunded:game>=total,operatingFunded:network<=feeReserve && cash<=cashReserve,history};
}

// Existing promises are liabilities, even when the advertised payments are still weeks away.
export function expansion({reserve,committed,divisions,firstRank,feesReady,operationsReady,seasonReconciled,ready}){
  if(!units(divisions)||units(firstRank)<1 || firstRank+divisions*clubs-1>limit || units(ready)>80)throw Error('Invalid expansion.');
  const free=units(reserve)-units(committed);
  const intake=divisions*clubs;
  let credits=0;
  for(let i=0;i<intake;i++)credits+=credit(firstRank+i);
  const entry=intake*bursary+credits,twoSeasons=entry+division*divisions*2;
  const lifetime=entry+division*divisions*years;
  const spendable=Math.max(0,free);
  return {free,twoSeasons,lifetime,bursaryCapacity:Math.floor(spendable/bursary),
    fixturesAfterEntryAndAwards:Math.floor(Math.max(0,free-entry-2*divisions*awards)/perFixture),
    expand:free>=lifetime && ready>=64 && [feesReady,operationsReady,seasonReconciled].every(v=>v===true)};
}

// Constant-product illustration. Independent inventory, no oracle, redemption or treasury backstop.
export function saleQuote(bbReserve,lamports,order,feeBps=30){
  if(!units(bbReserve)||!units(lamports)||!units(order)||units(feeBps)>=10000)throw Error('Invalid liquidity scenario.');
  const inAfter=BigInt(order)*BigInt(10000-feeBps);
  const out=BigInt(lamports)*inAfter/(BigInt(bbReserve)*10000n+inAfter);
  return {lamports:Number(out),impactBps:10000-Number(out*10000n*BigInt(bbReserve)/(BigInt(order)*BigInt(lamports)))};
}
export function stress(seed=6,academyCapacity=900000){
  let slots=units(academyCapacity);
  let state=units(seed)>>>0;
  const draw=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
  const people=new Set(Array.from({length:limit},(_,i)=>i));
  let duplicates=0;
  for(let i=0;i<limit;i++){
    const id=draw()%limit;
    if(people.has(id))duplicates++;
    else people.add(id);
  }
  // 50% shock, random without replacement across the original 18-player squads.
  const remaining=new Uint8Array(limit).fill(18);
  let retiring=9*limit;
  for(let i=0;i<18*limit;i++){
    if(draw()/4294967296<retiring/(18*limit-i)){remaining[Math.floor(i/18)]--;retiring--;}
  }
  let short=0,academy=0;
  for(const n of remaining){if(n<11)short++;academy+=18-n;}
  // Prioritize complete starting elevens, then benches, allocating each free slot once.
  let playable=0;
  for(const n of remaining){
    const needed=Math.max(0,11-n);
    if(slots>=needed){slots-=needed;playable++;}
  }
  // One common-control group attempts 60% of entries. Only one claim in the group qualifies.
  const groups=new Set();
  for(let i=0;i<limit;i++)groups.add(i<60000?0:i);
  const base=runway();
  const prices=[1,100,0.1].map(multiplier=>({
    multiplier,optionalItemUSD:100000*0.00001*multiplier,
    circulatingUSD:1000000000*0.00001*multiplier,fdvUSD:1e12*0.00001*multiplier,
    freePlayUSD:0,bbGap:Math.max(0,-base.headroom)
  }));
  const withdrawals=limit*base.tenthSurplus;
  const spike=runway({txLamports:1000000});
  const pilotSpike=runway({count:80,txLamports:1000000});
  return {seed,duplicates,extraGrants:(people.size-limit)*bursary,short,academy,clubsAfterFreeReplacements:playable,
    eligibleGroups:groups.size,claimsHeld:limit-groups.size,prices,withdrawals,
    normal:saleQuote(1e9,1000e9,1000000),run:saleQuote(1e9,1000e9,withdrawals),
    pilotSpikeLamports:pilotSpike.network,spikeLamports:spike.network,spikeGap:spike.feeGap};
}
