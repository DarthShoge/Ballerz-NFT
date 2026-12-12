import {randomInt,randomUUID} from 'node:crypto';
import {ed25519} from '@noble/curves/ed25519';
import {PublicKey} from '@solana/web3.js';
import {termsMessage} from '../public/role-terms.js';
import {clubs} from './football.js';
import {clubWallets} from './club-wallets.js';
import {incomingStatus,requireIncoming} from './incoming-transfers.js';
import {GAME_WEEK_MS as day,GAME_YEAR_MS as year} from './world-clock.js';
import {registeredTitle,verifiedLoanTitle} from './loan-review.js';
import {assessment,players,skillsFor,loanOpportunity,canClaim,renewalOutcome} from './role-policy.js';
import {paid,openPool,pending,rights} from './paid-records.js';
import {retirementView} from './retirement.js';
import {summary,inherited,activate,capacity,contract,digest,group,held,promiseById} from './role-register.js';

function manager(db,cfg,club) {
  const g=group(db,club);
  if (!g || cfg.wallets?.[g.wallet]!==club || cfg.loanManagers?.[club]!==g.wallet ||
      g.wallet===cfg.sponsor || cfg.roleGroups?.[club]!==g.control)
    throw Error('Reconcile the designated manager and control group.');
  return g;
}
function check(db,cfg,c) {
  const title=registeredTitle(db,c.player);
  if (!title || title.reference!==c.reference || title.parent!==c.club || title.mint!==c.mint ||
      title.genesis!==cfg.genesis || title.sponsor!==cfg.sponsor || title.bb!==cfg.bbMint ||
      cfg.players?.[c.mint]!==c.player || manager(db,cfg,c.club).wallet!==title.wallet)
    throw Error('Reconcile the sporting title and club.');
  return title;
}
export function loanPlan(db,promises,terms,now) {
  const c=contract(db,terms.mint);
  if (!c) return;
  if (!c.root || c.state!=='active' || c.expires<terms.endAt || c.reference!==terms.ownershipReference)
    throw Error('Loan must fit the signed term.');
  const progress=promises.progress(promiseById(db,c.root),now),work=loanOpportunity(progress);
  if (progress.misses) {
    if (progress.role && progress.remainingMs>work.periods*90*60000)
      throw Error('The remaining fixtures cannot cover the missed target.');
    if (!progress.role) {
      const available=Math.max(0,Math.ceil((Math.min(terms.endAt,progress.current.endWeek)-Math.max(terms.startAt,now,
        progress.current.startWeek))/day));
      if (work.remainingWeeks>Math.min(available,work.periods)) throw Error('The loan misses the training remedy deadline.');
    }
  }
  const room=capacity(db,terms.borrower,c.mint,c.player,work.role,now);
  if (!room) throw Error('No borrower capacity for the promised role.');
  return {...work,...room};
}

function choices(db,c,g,action,now,progress,cfg) {
  const notice=c.notice && JSON.parse(c.notice);
  const carry=action==='purchase'?inherited(db,c,g,now):null;
  const prior=carry && JSON.parse(promiseById(db,carry).terms);
  const bound=paid(db,c.mint),pool=openPool(bound,now);
  const evidence=action==='renew'?notice.assessment:assessment(db,c.player,g.club,
    action!=='claim' || pool?.waiting?now:bound?bound.s.start*1000:c.round);
  const roleList=prior?[prior.role??'development']:evidence.roles;
  const invitation=action==='purchase'?db.prepare('SELECT nonce FROM role_invitations WHERE reference=? AND club=?').get(c.reference,g.club).nonce:null;
  const result=[];
  for (const role of roleList) {
    const room=capacity(db,g.club,c.mint,c.player,role,now);
    if (!room) continue;
    const skills=role==='development'?(prior?[prior.skill]:skillsFor(evidence.position)):[null];
    for (const skill of skills) result.push({action,wallet:g.wallet,club:g.club,player:c.player,mint:c.mint,
      reference:c.reference,genesis:cfg.genesis,bbMint:cfg.bbMint,sponsor:cfg.sponsor,role,skill,carry,assessment:evidence,
      expires:c.expires,round:action==='claim'?c.round:null,room,invitation,
      ...(action==='claim' && (pool?{annualBB:pool.amount,closes:pool.closes,waiting:pool.waiting,revision:bound.s.rev}:
        {annualBB:claimWage(db,c),closes:c.round+day})),
      ...(action==='renew' && bound && {annualBB:bound.s.price}),
      notice:action==='renew'?digest(notice):null,history:action==='purchase'?summary(progress):null});
  }
  return result;
}

export function roleReport(db,promises,cfg,club,now) {
  if (!club || !group(db,club)) return [];
  const g=manager(db,cfg,club),rows=[];
  for (const c of db.prepare('SELECT * FROM role_contracts ORDER BY mint').all()) {
    const owner=c.club===club,notice=c.notice && JSON.parse(c.notice);
    const claim=['expired','refused'].includes(c.state);
    const ownHistory=db.prepare('SELECT ended,history FROM role_spells WHERE club=? AND mint=? AND ended IS NOT NULL ORDER BY ended')
      .all(club,c.mint).map(r=>({ended:r.ended,...JSON.parse(r.history)}));
    if (!owner && !claim && (c.state!=='active' || !c.root || c.notice || now>=c.expires ||
        !db.prepare('SELECT 1 FROM role_invitations WHERE reference=? AND club=?').get(c.reference,club))) {
      if (ownHistory.length) rows.push({name:players.get(c.player).name,state:'past promises',ownHistory,offers:[]});
      continue;
    }
    check(db,cfg,c);
    const progress=c.root && promises.progress(promiseById(db,c.root),Math.min(now,c.expires));
    let action;
    const bound=paid(db,c.mint),pool=openPool(bound,now);
    if(pool && retirementView(db,c.mint,now)?.status!=='active')continue;
    if (claim && now>=c.round && (pool?pool.waiting || now<pool.closes:now<c.round+day) && canClaim(c.state,group(db,c.club).control===g.control,c.expires,now))
      action='claim';
    if (c.state==='active' && now<c.expires) {
      if (!owner && c.root && !c.notice && !progress.pending) action='purchase';
      if (owner && !c.root) action='initial';
      if (owner && notice) action='renew';
    }
    const accepted=action && held(db,c.mint,club,action);
    const offers=action && !accepted?choices(db,c,g,action,now,progress,cfg):[];
    rows.push({name:players.get(c.player).name,mint:c.mint,expires:c.expires,offers,ownHistory,
      state:owner?c.state:claim?'claim window':'purchase',action,accepted:accepted && JSON.parse(accepted.terms).role,
      ...(claim && {closes:pool?.closes??c.round+day,waiting:pool?.waiting}),
      ...(bound && owner && {paid:{annualBB:bound.s.price,held:bound.s.held,lockedUntil:bound.s.lockedUntil*1000}}),
      ...(owner && {notice,decision:c.decision && JSON.parse(c.decision)})});
  }
  return rows;
}

export function roleDesk(db,load,clock,rpc,promises,write,bindSale) {
  const wallets=clubWallets(db);
  function pin(title) {
    bindSale({mint:title.mint,bbMint:title.bb,sponsor:title.sponsor,genesis:title.genesis,
      ownerWallet:title.wallet,ownershipReference:title.reference});
  }
  function enrol(mint,expires,cfg,now) {
    if (contract(db,mint) || !Number.isSafeInteger(expires) || expires<now+3*day || expires>now+year)
      throw Error('Use one active term ending in 3–52 real days.');
    for (const {id} of clubs) {
      const control=cfg.roleGroups?.[id],wallet=cfg.loanManagers?.[id];
      if (typeof control!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(control) ||
          new PublicKey(wallet).toBase58()!==wallet || !PublicKey.isOnCurve(new PublicKey(wallet).toBytes()))
        throw Error('Check manager and control assignments.');
      db.prepare('INSERT OR IGNORE INTO role_groups VALUES(?,?,?)').run(id,control,wallet);
      manager(db,cfg,id);wallets.bind(wallet,id);
    }
    const player=cfg.players[mint],title=registeredTitle(db,player);
    if (!title) throw Error('Register the title before opening a role term.');
    const c={mint,player,reference:title.reference,club:title.parent};
    check(db,cfg,c);pin(title);
    if (!db.prepare("SELECT 1 FROM sporting_sales WHERE reference=? AND json_type(terms,'$.listing.grant')='object'").get(c.reference))
      throw Error('A governed title needs a grant ledger for atomic sporting review.');
    if (db.prepare("SELECT 1 FROM loan_agreements WHERE mint=? AND superseded=0 AND endAt>?").get(mint,now))
      throw Error('Reconcile existing loan agreements first.');
    if (promises.find(mint,c.reference)) throw Error('Legacy pilot promises cannot authorize renewal consequences.');
    assessment(db,player,c.club,now);
    db.prepare("INSERT INTO role_contracts(mint,player,reference,club,expires,root,state) VALUES(?,?,?,?,?,?,'active')")
      .run(mint,player,c.reference,c.club,expires,null);
    return {enrolled:true};
  }
  async function sign({offer,signature},origin) {
    const text=termsMessage(origin,offer),bytes=Buffer.from(signature,'base64');
    if (bytes.length!==64 || bytes.toString('base64')!==signature ||
        !ed25519.verify(bytes,Buffer.from(text),new PublicKey(offer.wallet).toBytes(),{zip215:false})) throw Error('Invalid role signature.');
    const id=digest([origin,signature]),existing=()=>db.prepare('SELECT 1 FROM role_acceptances WHERE id=?').get(id);
    if (existing()) return {id};
    const cfg=load(),c=contract(db,offer.mint);
    if (!c || manager(db,cfg,offer.club).wallet!==offer.wallet) throw Error('Unknown manager.');
    const proof=await verifiedLoanTitle(db,rpc,cfg,c.player);
    return write(()=>{
      if (existing()) return {id};
      const now=clock(),current=contract(db,offer.mint),pilot=load();
      if(pending(db,offer.mint))throw Error('Finish the pending payment before changing roles.');
      const title=check(db,pilot,current);
      if (proof.reference!==title.reference) throw Error('Stale title.');
      pin(title);
      const options=roleReport(db,promises,pilot,offer.club,now).find(row=>row.mint===offer.mint)?.offers;
      if (!options?.some(o=>termsMessage(origin,o)===text)) throw Error('Stale role terms or insufficient capacity.');
      if (offer.action==='claim') {
        requireIncoming(incomingStatus(db,offer.club,now,Boolean(pilot.wageSettlement)));
        const g=group(db,offer.club);
        if (db.prepare(`SELECT 1 FROM role_holds h JOIN role_groups g USING(club)
          WHERE mint=? AND action='claim' AND control=?`).get(offer.mint,g.control)) throw Error('One claim per group.');
        if (!paid(db,offer.mint) && !db.prepare(`SELECT 1 FROM role_reserves WHERE mint=? AND club=? AND round=? AND status='held'`)
          .get(offer.mint,offer.club,current.round)) throw Error('Reserve wages before claiming.');
      }
      db.prepare('INSERT INTO role_acceptances VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(id,offer.mint,offer.reference,offer.club,offer.action,JSON.stringify(offer),origin,signature,now,proof.checkedSlot);
      db.prepare('INSERT INTO role_holds VALUES(?,?,?,?)').run(offer.mint,offer.club,offer.action,id);
      if (offer.action==='initial') activate(db,current,held(db,offer.mint,offer.club,'initial'),current.reference,now);
      return {id};
    });
  }
  return {sign,operate:input=>write(()=>{
    const cfg=load(),now=clock(),{action,mint}=input;
    if (action==='enrol') return enrol(mint,input.expires,cfg,now);
    const c=contract(db,mint);
    if (!c) throw Error('Unknown role term.');
    const title=check(db,cfg,c);pin(title);
    const bound=paid(db,mint);
    if(pending(db,mint) || (bound && (!['invite','release'].includes(action) || !rights(bound.s,now).move)))
      throw Error('Use the paid desk for financial settlement or await the transfer unlock.');
    if (action==='invite' && c.state==='active' && c.root && !c.notice && now<c.expires && input.club!==c.club) {
      manager(db,cfg,input.club);
      db.prepare('INSERT OR IGNORE INTO role_invitations VALUES(?,?,?)').run(c.reference,input.club,randomUUID());
      return {invited:true};
    }
    if (action==='release' && c.state==='active') {
      db.prepare("DELETE FROM role_holds WHERE mint=? AND action='purchase'").run(mint);
      db.prepare('DELETE FROM role_invitations WHERE reference=?').run(c.reference);
      return {released:true};
    }
    if (!c.root) throw Error('Awaiting the initial role.');
    const progress=promises.progress(promiseById(db,c.root),Math.min(c.expires,now));
    if (action==='notice' && c.state==='active') {
      if (c.notice) return JSON.parse(c.notice);
      if (progress.pending) throw Error('Resolve the pending review before issuing notice.');
      const assessmentAtNotice=assessment(db,c.player,c.club,now,true);
      const notice={at:now,assessment:assessmentAtNotice,...summary(progress),review:digest(progress.windows)};
      db.prepare('UPDATE role_contracts SET notice=?,expires=max(expires,?) WHERE mint=?').run(JSON.stringify(notice),now+3*day,mint);
      db.prepare("DELETE FROM role_holds WHERE mint=? AND action='purchase'").run(mint);
      return notice;
    }
    if (action==='decide') {
      if (c.decision) return JSON.parse(c.decision);
      const notice=JSON.parse(c.notice);
      const outcome=renewalOutcome(progress,notice,c.expires,now);
      const unchanged=notice.review===digest(progress.windows.slice(0,notice.completed));
      const offer=held(db,mint,c.club,'renew');
      const state=outcome==='refused' && unchanged?outcome:offer?'renewed':'expired';
      if (state==='renewed') {
        const o=JSON.parse(offer.terms);
        if (!capacity(db,c.club,mint,c.player,o.role,now)) throw Error('Reconcile renewal capacity.');
      }
      const decision={state,at:now,...summary(progress)};
      db.prepare('UPDATE role_contracts SET state=?,decision=?,round=? WHERE mint=?')
        .run(state,JSON.stringify(decision),state==='renewed'?null:now,mint);
      db.prepare("DELETE FROM role_holds WHERE mint=? AND (action!='renew' OR ?!='renewed')").run(mint,state);
      return decision;
    }
    return claimRound(db,c,cfg,input,now);
  })};
}

function claimWage(db,c) {
  const row=db.prepare('SELECT annualBB FROM player_wage_rates WHERE mint=? AND startAt<=? AND startAt>? ORDER BY startAt DESC LIMIT 1')
    .get(c.mint,c.round,c.round-year);
  if (!row?.annualBB) throw Error('Publish the wage before opening claims.');
  return row.annualBB;
}

function claimRound(db,c,cfg,input,now) {
  const {mint,round}=c;
  if (input.action==='draw' && c.draw && input.round===round) return JSON.parse(c.draw);
  if (!['expired','refused'].includes(c.state) || input.round!==round) throw Error('No matching open round.');
  const wage=claimWage(db,c);
  if (input.action==='reserve') {
    const {club,amount,receipt}=input,g=manager(db,cfg,club);
    requireIncoming(incomingStatus(db,club,now,Boolean(cfg.wageSettlement)));
    if (now<round || now>=round+day || !canClaim(c.state,g.control===group(db,c.club).control,c.expires,now) ||
        amount!==wage || typeof receipt!=='string' || !/^[a-zA-Z0-9_-]{8,96}$/.test(receipt))
      throw Error('Verify the wage reservation and eligibility.');
    db.prepare("INSERT INTO role_reserves VALUES(?,?,?,?,?,'held') ON CONFLICT DO NOTHING").run(receipt,mint,club,round,wage);
    if (!db.prepare('SELECT 1 FROM role_reserves WHERE mint=? AND club=? AND receipt=? AND round=?').get(mint,club,receipt,round))
      throw Error('Conflicting reserve.');
    return {reserved:wage};
  }
  if (now<round+day) throw Error('Allow 24 hours for claims.');
  if (input.action==='reopen' && c.draw && !JSON.parse(c.draw).winner) {
    db.prepare('UPDATE role_contracts SET round=?,draw=NULL WHERE mint=?').run(now,mint);
    return {round:now};
  }
  if (input.action!=='draw') throw Error('Unknown claim action.');
  const entries=db.prepare(`SELECT a.* FROM role_holds h JOIN role_acceptances a ON a.id=h.approval
    JOIN role_reserves r ON r.mint=h.mint AND r.club=h.club WHERE h.mint=? AND h.action='claim'
    AND r.round=? AND r.status='held' AND r.amount=? ORDER BY a.id`).all(mint,round,wage);
  const eligible=entries.filter(a=>{
    const g=manager(db,cfg,a.club),o=JSON.parse(a.terms);
    return incomingStatus(db,a.club,now,Boolean(cfg.wageSettlement)).status==='eligible' &&
      o.round===round && o.annualBB===wage && g.wallet===o.wallet && a.recordedAt>=round && a.recordedAt<round+day &&
      canClaim(c.state,g.control===group(db,c.club).control,c.expires,a.recordedAt) &&
      assessment(db,c.player,a.club,now).roles.includes(o.role) && capacity(db,a.club,mint,c.player,o.role,now);
  });
  const winner=eligible.length?eligible[randomInt(eligible.length)]:null;
  const draw={winner:winner?.club??null,approval:winner?.id??null,entries:eligible.length,round};
  db.prepare("UPDATE role_reserves SET status=CASE WHEN club=? THEN 'selected' ELSE 'released' END WHERE mint=? AND round=?")
    .run(draw.winner,mint,round);
  db.prepare("DELETE FROM role_holds WHERE mint=? AND action='claim' AND approval IS NOT ?").run(mint,draw.approval);
  db.prepare('UPDATE role_contracts SET draw=?,state=? WHERE mint=?')
    .run(JSON.stringify(draw),winner?'allocated':c.state,mint);
  return draw;
}
