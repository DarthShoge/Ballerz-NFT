import {PublicKey} from '@solana/web3.js';
import {incomingStatus,requireIncoming} from './incoming-transfers.js';
import {annualWage} from './wage-observations.js';
import {assessment,players,renewalOutcome} from './role-policy.js';
import {capacity,contract,digest,held,group,promiseById,purchaseDigest,summary} from './role-register.js';
import {disclosure} from './buyer-review.js';
import {buyerMessage} from '../public/buyer-message.js';
import {grantSettlement} from './player-transfer.js';
import {DAY,identity,hash,verifyDraw} from './paid-term.js';
import {paid,rights,openPool,slotStatus} from './paid-records.js';

const address=b=>new PublicKey(b).toBase58();
export function party(db,cfg,club){
  const g=group(db,club);
  if(!g || cfg.loanManagers?.[club]!==g.wallet || cfg.wallets?.[g.wallet]!==club || cfg.roleGroups?.[club]!==g.control ||
      !/^[0-9a-f]{64}$/.test(cfg.controlSalt) || [cfg.sponsor,cfg.paidPayroll].includes(g.wallet))
    throw Error('Verify the manager and control group.');
  return {manager:g.wallet,club:address(identity('club',club)),group:address(identity('group',[cfg.controlSalt,g.control]))};
}

export function bindingWage(db,mint,at){
  const start=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
  const week=1+Math.floor((at-start)/(DAY*1000));
  const readings=db.prepare('SELECT week,ability FROM wage_weekly_ability WHERE mint=? AND week<=? AND recordedAt<=? ORDER BY week DESC LIMIT 8')
    .all(mint,week,at);
  if(readings.length!==8 || readings.some((r,i)=>r.week!==week-i))throw Error('Eight current weekly readings required.');
  return {week,readings,...annualWage(readings.map(r=>r.ability))};
}

export function financialPlan(db,cfg,roles,bind,request,now){
  const {mint,action,club,seed}=request,c=contract(db,mint),row=paid(db,mint),s=row?.s;
  if(!c?.root || !cfg.paidProgram || cfg.players[mint]!==c.player ||
     (action==='enrol'?row:!s || row.program!==cfg.paidProgram)) throw Error('Check enrolment, signed role and program.');
  const seller=party(db,cfg,c.club),view=disclosure(db,mint,now);
  if(view?.owner!==seller.manager || view.reference!==c.reference || view.genesis!==cfg.genesis ||
    view.bbMint!==cfg.bbMint || view.sponsor!==cfg.sponsor)throw Error('Verify the registration and network.');
  bind({...view,ownerWallet:view.owner,ownershipReference:c.reference});
  const grant=db.prepare('SELECT g.claim,m.treasury FROM resale.purchase_grants g,resale.grant_market m WHERE g.mint=? AND g.owner=?')
    .get(mint,seller.manager);
  if(!grant || !Number.isSafeInteger(grant.claim)) throw Error('Reconcile the grant claim.');
  const market={mint,bb:cfg.bbMint,program:cfg.paidProgram,league:cfg.sponsor,payroll:cfg.paidPayroll,recovery:grant.treasury};
  if(new Set([market.league,market.payroll,market.recovery,...Object.values(cfg.loanManagers)]).size!==3+Object.keys(cfg.loanManagers).length ||
      !PublicKey.isOnCurve(new PublicKey(market.payroll).toBytes())) throw Error('Separate manager, treasury and payroll addresses required.');
  if(s && (['mint','bb','league','payroll','recovery'].some(k=>s[k]!==market[k]) ||
     Object.keys(seller).some(k=>seller[k]!==s[k]) || grant.claim!==s.grant || s.end*1000!==c.expires))
    throw Error('Reconcile paid custody before signing.');
  const at=Math.floor(now/1000),pool=openPool(row,now);
  const review={action,player:players.get(c.player).name,mint,program:market.program,
    currency:market.bb,league:market.league,payroll:market.payroll,treasury:market.recovery,end:c.expires};
  const plan={market,review,managers:[],params:{},evidence:{}};
  const p=plan.params;
  const requireActive=()=>{
    if(c.state!=='active' || !rights(s,now).play || view.career?.status!=='active')throw Error('The player needs a live paid term.');
  };
  const progress=()=>roles.progress(promiseById(db,c.root),Math.min(now,c.expires));
  const room=(id,kind)=>{
    const g=party(db,cfg,id),a=held(db,mint,id,kind),o=a && JSON.parse(a.terms);
    if(!o || o.wallet!==g.manager || o.reference!==c.reference || o.mint!==mint || !capacity(db,id,mint,c.player,o.role,now))
      throw Error('Sign a deliverable role first.');
    return {a,o,g};
  };
  const claim=id=>{
    requireIncoming(incomingStatus(db,id,now,Boolean(cfg.wageSettlement)));
    const {a,o,g}=room(id,'claim');
    if(!pool || o.round!==c.round || o.annualBB!==pool.amount || !assessment(db,c.player,id,now).roles.includes(o.role) ||
        (at<s.excludedUntil && g.group===seller.group))throw Error('Ineligible claim.');
    return {...g,role:address(Buffer.from(a.id,'hex'))};
  };
  const commit=()=>address(hash(Buffer.from(seed,'hex')));
  if(action==='enrol'){
    requireActive();
    if(c.notice || c.expires%1000 || c.expires<now+3*DAY*1000 || view.loans.length ||
        db.prepare('SELECT 1 FROM role_holds WHERE mint=?').get(mint))throw Error('Enrol before notice or other commitments, on a whole second.');
    Object.assign(p,seller,{end:c.expires/1000,grant:grant.claim});
    review.grant=grant.claim;plan.managers=[seller.manager];
  }else if(action==='quote'){
    if(c.state!=='active' || (s.price && at>=s.end))throw Error('The published decision is due.');
    const wage=bindingWage(db,mint,now),work=progress();
    if(work.pending || s.price===wage.annualBB)throw Error('Resolve evidence or retain the current quote.');
    const notice={assessment:assessment(db,c.player,c.club,now,true),...summary(work),review:digest(work.windows)};
    plan.evidence={wage,notice};
    Object.assign(p,{price:wage.annualBB,proof:address(hash(JSON.stringify([seed,plan.evidence]))),commit:commit()});
  }else if(action==='approve'){
    requireActive();
    if(!s.price || s.held || !Number.isSafeInteger(request.amount) || request.amount<s.price)throw Error('Confirm at least the full published wage.');
    const {a,o}=room(c.club,'renew');
    if(o.notice!==digest(JSON.parse(c.notice)))throw Error('Check the current notice.');
    p.amount=request.amount;plan.managers=[seller.manager];plan.evidence.approval=a.id;
    Object.assign(review,{price:s.price,amount:p.amount,role:o.role});
  }else if(action==='settle'){
    if(!s.price || s.mode!=='active' || at<s.end)throw Error('Await the final renewal deadline.');
    const work=progress(),notice=JSON.parse(c.notice);
    p.refused=renewalOutcome(work,notice,c.expires,now)==='refused' &&
      notice.review===digest(work.windows.slice(0,notice.completed));
    if(s.held && !p.refused)plan.evidence.approval=room(c.club,'renew').a.id;
    plan.evidence.history=summary(work);
  }else if(action==='claim'){
    if(!pool || !pool.waiting && now>=pool.closes)throw Error('No open claim window.');
    Object.assign(p,claim(club),{amount:pool.amount,commit:pool.waiting?commit():s.commit});
    const slots=slotStatus(db,p.club,p.group,now);
    if(!slots.club || !slots.group)throw Error('No spare signing slot for this club or group.');
    review.slots=slots;
    if(s.bids.some(b=>b && (b.group===p.group || b.club===p.club)))throw Error('One entry per group.');
    plan.managers=[p.manager];
    Object.assign(review,{amount:p.amount,fee:0,close:pool.closes,lockDays:7,role:JSON.parse(held(db,mint,club,'claim').terms).role});
  }else if(action==='withdraw'){
    p.manager=party(db,cfg,club).manager;
    if(!pool || now>=pool.closes || !s.bids.some(b=>b?.manager===p.manager))throw Error('Claim not withdrawable.');
    plan.managers=[p.manager];review.refund=pool.amount;
  }else if(action==='draw'){
    if(s.mode!=='open' || now<pool.closes)throw Error('Keep the draw open for 24 hours.');
    p.seed=address(Buffer.from(row.seed,'hex'));p.mask=0;
    for(const [i,b] of s.bids.entries()){
      if(!b)continue;
      const id=cfg.wallets[b.manager],g=party(db,cfg,id);
      if(g.club!==b.club || g.group!==b.group)throw Error('Reconcile group evidence.');
      const status=incomingStatus(db,id,now,Boolean(cfg.wageSettlement));
      if(status.status==='banned' || view.career?.status==='retired')continue;
      requireIncoming(status);
      const a=held(db,mint,id,'claim');
      if(!a || address(Buffer.from(a.id,'hex'))!==b.role)throw Error('Missing role evidence.');
      const o=JSON.parse(a.terms);
      if(assessment(db,c.player,id,now).roles.includes(o.role) && capacity(db,id,mint,c.player,o.role,now) &&
        o.round===c.round && o.annualBB===pool.amount)p.mask|=1<<i;
    }
    const winner=verifyDraw(s.commit,Buffer.from(row.seed,'hex'),s.bids,p.mask);
    plan.evidence.draw={commit:s.commit,seed:p.seed,mask:p.mask,clubs:s.bids.map(b=>b?.club??null),winner:winner?.club??null};
    if(winner)plan.evidence.approval=held(db,mint,cfg.wallets[winner.manager],'claim').id;
  }else if(action==='sale'){
    requireActive();
    if(!rights(s,now).move || s.price || view.loans.length || !view.suspension || !Number.isSafeInteger(request.sale) || request.sale<=0)
      throw Error('Check the seven-day lock, loan, suspension and fee before sale.');
    requireIncoming(incomingStatus(db,club,now,Boolean(cfg.wageSettlement)));
    const {a,g}=room(club,'purchase');
    const ack=hash(buyerMessage(view,g.manager)).toString('hex');
    if(!db.prepare('SELECT 1 FROM transfer_acknowledgements WHERE buyer=? AND digest=?').get(g.manager,ack))
      throw Error('Acknowledge the current buyer disclosure.');
    const relationship=g.group===seller.group?'connected':'independent';
    const reviewHash=purchaseDigest(db,view,g.manager,relationship,ack,now);
    const wage=db.prepare('SELECT annualBB FROM player_wage_rates WHERE mint=? AND startAt<=? ORDER BY startAt DESC LIMIT 1').get(mint,now);
    if(!wage?.annualBB)throw Error('Missing wage rate.');
    const wages=Math.ceil(Math.ceil((s.end-at)/DAY)*wage.annualBB/52);
    if(!Number.isSafeInteger(wages) || wages<1)throw Error('Reconcile the wage reserve.');
    Object.assign(p,g,{sale:request.sale,wages,review:address(Buffer.from(reviewHash,'hex'))});
    Object.assign(review,{seller:seller.manager,buyer:g.manager,sale:p.sale,wages,...grantSettlement(p.sale,grant.claim,relationship)});
    plan.managers=[seller.manager,g.manager];plan.evidence={approval:a.id,history:summary(progress())};
  }else throw Error('Unknown paid operation.');
  return plan;
}
