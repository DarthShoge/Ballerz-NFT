import {incomingStatus} from './incoming-transfers.js';
import {randomUUID,createHash} from 'node:crypto';
import {PublicKey} from '@solana/web3.js';
import {claimTerms} from './paid-term.js';
import {appearanceOrder} from './treasury.js';
import {credit} from './founder-runway.js';
import {requireClub as check} from './club-names.js';

const day=86400000,notice=3*day,season=52*day;
const privateTag=(type,value)=>{
  check(typeof value==='string' && /^[a-f0-9]{64}$/.test(value),'Use an opaque 32-byte game credential.');
  return createHash('sha256').update('ballerz:pilot:'+type+':'+value).digest('hex');
};
const reasons={
  duplicate:'This credential or transfer authority already has a claim.',
  incomplete:'Verification was incomplete.',
  authority:'Transfer decisions appear to be under common control.',
  sale:'The new controller needs verification.'
};
const routes=['credential','manual'];
const hash=value=>new PublicKey(createHash('sha256').update(JSON.stringify(value)).digest()).toBase58();
const active=r=>r && r.state==='ranked' && !r.dispute;
// The approved allocation commits to one escrow payment per contract year.
export function wageAllocation(club,escrow,amount,{mint,year}){
  check(new PublicKey(mint).toBase58()===mint && Number.isSafeInteger(year) && year>0);
  return hash(['founder-wage',club,String(escrow),amount,mint,year]);
}
export function starterClaim(ledger,club,mint){
  const e=ledger.claims.get(hash(['founder-product',club,'founderStarter',mint]));
  const p=e && ledger.pools.get(e.id);
  if(e?.action==='pay' && p?.club===club && p.purpose==='founderStarter')
    return {club,mint,funded:e.amount,signature:e.signature};
}
export function benefit(rank){
  if(rank>100000)return null;
  return {grant:5000000,presentation:credit(rank),rewards:2700000};
}

// Only finalized, purpose-specific S06 postings count. No client-supplied balances.
export function coverage(ledger,id,rank,initial){
  const need=benefit(rank),have={grant:0,presentation:0,rewards:0};
  for(const p of ledger.pools.values()){
    if(p.club!==id || p.source==='sponsor')continue;
    const bucket=({founderStarter:'grant',founderWage:'grant',founderKit:'presentation',
      founderMedia:'presentation',appearance:'rewards',prize:'rewards'})[p.purpose];
    if(bucket)have[bucket]+=initial?p.available:p.escrow+p.paid;
  }
  return Object.keys(have).every(k=>Number.isSafeInteger(have[k]) && have[k]>=need[k]);
}

export function founders(db,clock,treasury){
  db.exec(`
    CREATE TABLE IF NOT EXISTS founder_entries(
      seq INTEGER PRIMARY KEY,club TEXT UNIQUE NOT NULL,ticket TEXT UNIQUE NOT NULL,applied INTEGER NOT NULL,
      route TEXT NOT NULL,state TEXT NOT NULL,person TEXT,controller TEXT,original TEXT,rank INTEGER UNIQUE,
      dispute TEXT,reason TEXT,untilAt INTEGER,ready INTEGER DEFAULT 1,used INTEGER DEFAULT 0,
      transferred INTEGER DEFAULT 0,started INTEGER DEFAULT 0,frozen INTEGER DEFAULT 1,nextAt INTEGER DEFAULT 0,activeUntil INTEGER DEFAULT 0,version INTEGER DEFAULT 1);
    CREATE INDEX IF NOT EXISTS founder_person ON founder_entries(person);
    CREATE INDEX IF NOT EXISTS founder_controller ON founder_entries(controller);
    CREATE INDEX IF NOT EXISTS founder_origin ON founder_entries(original);
    CREATE INDEX IF NOT EXISTS founder_state ON founder_entries(state,seq);
    CREATE TABLE IF NOT EXISTS founder_lineage(
      kind TEXT,tag TEXT,club TEXT NOT NULL,PRIMARY KEY(kind,tag));
    CREATE TABLE IF NOT EXISTS founder_offers(
      token TEXT PRIMARY KEY,club TEXT NOT NULL,round TEXT NOT NULL,seat TEXT NOT NULL,
      starts INTEGER NOT NULL,deadline INTEGER NOT NULL,status TEXT NOT NULL,number INTEGER NOT NULL,
      UNIQUE(club,round));
    CREATE UNIQUE INDEX IF NOT EXISTS founder_seat ON founder_offers(round,seat)
      WHERE status IN ('offered','accepted');
    CREATE UNIQUE INDEX IF NOT EXISTS founder_open ON founder_offers(club) WHERE status='offered';
    CREATE TABLE IF NOT EXISTS founder_events(
      club TEXT,at INTEGER,kind TEXT,detail TEXT);
    CREATE TABLE IF NOT EXISTS founder_draws(
      ref TEXT PRIMARY KEY,club TEXT,title TEXT,controller TEXT,amount INTEGER,status TEXT,untilAt INTEGER,
      opened INTEGER,provisional INTEGER,manager TEXT);
    CREATE INDEX IF NOT EXISTS founder_draw_group ON founder_draws(controller,status);
  `);
  const one=(sql,...args)=>db.prepare(sql).get(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  const all=(sql,...args)=>db.prepare(sql).all(...args);
  const get=id=>one('SELECT * FROM founder_entries WHERE club=?',id);
  const club=id=>JSON.parse(one('SELECT doc FROM office_clubs WHERE id=?',id)?.doc??'null');
  const offer=id=>one("SELECT * FROM founder_offers WHERE club=? AND status='offered'",id);
  const log=(id,kind,detail='')=>run('INSERT INTO founder_events VALUES(?,?,?,?)',id,clock(),kind,detail);
  function prior(kind,tag,id){
    return one('SELECT club FROM founder_lineage WHERE kind=? AND tag=? AND club<>?',kind,tag,id);
  }
  function remember(kind,tag,id){
    check(!prior(kind,tag,id),'Existing lifetime entitlement.');
    run('INSERT OR IGNORE INTO founder_lineage VALUES(?,?,?)',kind,tag,id);
  }
  const walletTag=wallet=>hash(['founder-wallet',wallet]);
  function duplicate(id,person,controller){
    return prior('person',person,id) || prior('controller',controller,id) ||
      prior('wallet',walletTag(club(id).owner),id) ||
      one('SELECT club FROM founder_entries WHERE club<>? AND rank IS NOT NULL AND controller=?',id,controller);
  }
  function atomic(fn){
    db.exec('BEGIN IMMEDIATE');
    try{advance();const result=fn();db.exec('COMMIT');return result;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }
  function miss(o,why){
    const r=get(o.club);
    check(run("UPDATE founder_offers SET status=? WHERE token=? AND status='offered'",why,o.token).changes);
    const count=r.started && why!=='unavailable'?1:0;
    run('UPDATE founder_entries SET ready=?,used=used+?,nextAt=?,version=version+1 WHERE club=?',
      r.started||why==='unavailable'?1:0,count,count?o.starts+season:r.nextAt,o.club);
    log(o.club,why,o.round);
  }
  function advance(){
    const now=clock();
    run("UPDATE founder_entries SET frozen=1,version=version+1 WHERE started=1 AND frozen=0 AND activeUntil<=?",now);
    for(const o of all("SELECT * FROM founder_offers WHERE status='offered' AND deadline<=?",now))
      miss(o,club(o.club).pending?.recovery?'unavailable':'expired');
    run("UPDATE founder_entries SET state='closed',version=version+1 WHERE state IN ('pending','denied') AND untilAt<=?",now);
    // A verified service delay or an appeal holds the original sequence position.
    for(;;){
      const r=one("SELECT * FROM founder_entries WHERE state IN ('pending','checking','verified','denied','appeal') ORDER BY seq LIMIT 1");
      if(!r || r.state!=='verified')break;
      if(duplicate(r.club,r.person,r.controller)){
        run("UPDATE founder_entries SET state='denied',reason='duplicate',untilAt=?,version=version+1 WHERE club=?",now+notice,r.club);
        log(r.club,'denied','duplicate');break;
      }
      const rank=one('SELECT coalesce(max(rank),0)+1 n FROM founder_entries').n;
      if(rank>100000)run("UPDATE founder_entries SET state='limit',version=version+1 WHERE club=?",r.club);
      else{
        remember('wallet',walletTag(club(r.club).owner),r.club);
        remember('person',r.person,r.club);
        remember('controller',r.controller,r.club);
        run("UPDATE founder_entries SET state='ranked',rank=?,original=controller,version=version+1 WHERE club=?",rank,r.club);
      }
    }
  }
  function release(id){
    const o=offer(id);
    if(o)miss(o,'unavailable');
  }
  function apply(id,route){
    check(routes.includes(route) && !get(id),'One application per club.');
    const time=clock();
    run("INSERT INTO founder_entries(club,ticket,applied,route,state,untilAt) VALUES(?,?,?,?,'pending',?)",
      id,randomUUID(),time,route,time+notice);
    log(id,'applied',route);
  }
  function signed(c,action,p){
    advance();
    const id=c.id;
    if(action==='founderApply')return apply(id,p.route);
    const r=get(id);
    check(r && String(r.version)===p.version,'Refresh founder status first.');
    if(action==='founderAppeal'){
      check(r.state==='denied' || r.dispute==='held');
      run("UPDATE founder_entries SET state=CASE WHEN state='denied' THEN 'appeal' ELSE state END,dispute=CASE WHEN dispute='held' THEN 'appeal' ELSE dispute END,version=version+1 WHERE club=?",id);
      log(id,'appealed');return;
    }
    if(action==='founderReady'){
      check(active(r) && !r.ready && !r.started);
      run('UPDATE founder_entries SET ready=1,version=version+1 WHERE club=?',id);return;
    }
    if(action==='founderExit'){
      check(active(r) && r.started && !r.frozen && !offer(id));
      run('UPDATE founder_entries SET frozen=1,version=version+1 WHERE club=?',id);
      log(id,'exit');return;
    }
    const o=offer(id);
    check(active(r) && o && o.token===p.token && clock()<o.deadline && r.used<15,'Invitation expired or changed.');
    if(action==='founderSkip')return miss(o,'skipped');
    check(action==='founderAccept' && coverage(treasury.ledger('test'),id,r.rank,!r.started),'Funded allocation needs review.');
    run("UPDATE founder_offers SET status='accepted' WHERE token=?",o.token);
    run('UPDATE founder_entries SET used=used+1,started=1,frozen=0,nextAt=?,activeUntil=?,version=version+1 WHERE club=?',o.starts+season,o.starts+season,id);
    log(id,'accepted',o.round);
  }
  function invite({round,seat,starts,returning=false}){
    const deadline=clock()+notice;
    check(typeof returning==='boolean' && [round,seat].every(s=>typeof s==='string' && /^[a-z0-9-]{1,48}$/.test(s)) &&
      Number.isSafeInteger(starts) && starts>=deadline && starts+season<8640000000000000,'Publish a schedule at least 72 hours ahead.');
    check(!one('SELECT 1 FROM founder_offers WHERE round=? AND starts<>?',round,starts));
    const r=one(`SELECT e.* FROM founder_entries e JOIN office_clubs c ON c.id=e.club
      WHERE state='ranked' AND ready=1 AND dispute IS NULL AND started=? AND used<15 AND nextAt<=?
      AND json_extract(c.doc,'$.pending') IS NULL
      AND NOT EXISTS(SELECT 1 FROM founder_offers o WHERE o.club=e.club AND (round=? OR status='offered'))
      ORDER BY rank LIMIT 1`,returning?1:0,starts,round);
    check(r,'No eligible founder waiting.');
    check(coverage(treasury.ledger('test'),r.club,r.rank,!r.started),'Fund the first eligible founder before offering a place.');

    const token=hash([r.club,r.rank,round,seat,starts,deadline,r.used+1,randomUUID()]);
    run("INSERT INTO founder_offers VALUES(?,?,?,?,?,?,'offered',?)",token,r.club,round,seat,starts,deadline,r.used+1);
    run('UPDATE founder_entries SET version=version+1 WHERE club=?',r.club);
    log(r.club,'offered',round);return offer(r.club);
  }

  // The reviewer supplies high-entropy game-scoped nullifiers, never a name, document or household ID.
  function review(cmd){
    const r=one('SELECT * FROM founder_entries WHERE ticket=?',cmd.ticket);
    check(r && cmd.version===r.version && !club(r.club).pending,'Review request changed.');
    const id=r.club;
    if(cmd.action==='checking'){
      check(r.state==='pending');
      run("UPDATE founder_entries SET state='checking',version=version+1 WHERE club=?",id);
    }else if(cmd.action==='link'){
      check(r.state==='ranked' && !r.dispute && cmd.basis==='transfer-authority','A household alone is insufficient.');
      const other=get(cmd.related);
      check(active(other) && !club(other.club).pending && other.controller!==r.controller);
      release(id);
      run("UPDATE founder_entries SET controller=?,dispute='held',reason='authority',version=version+1 WHERE club=?",other.controller,id);
      rebalance(other.controller);
      rebalance(r.controller);
    }else if(cmd.action==='decide'){
      check(r.dispute==='appeal' || r.dispute==='held');
      const controller=privateTag('controller',cmd.controller);
      const sale=r.reason==='sale';
      const person=sale?privateTag('person',cmd.person):r.person;
      const overlap=duplicate(id,person,controller);
      check(!overlap || controller===r.controller,'Review the other active entitlement.');
      const corrected=!overlap;
      check(corrected || r.reason!=='sale','Common control requires further review.');
      if(corrected){
        remember('controller',controller,id);
        remember('person',person,id);
        remember('wallet',walletTag(club(id).owner),id);
        if(controller!==r.controller){
          for(const d of all("SELECT ref FROM founder_draws WHERE club=? AND controller<>? AND status='open'",id,controller))
            settle({...d,won:false});
        }
      }else releaseHolds(id);
      run('UPDATE founder_entries SET person=?,controller=?,dispute=?,reason=?,version=version+1 WHERE club=?',
        person,controller,corrected?null:'confirmed',corrected?null:'authority',id);
      if(r.dispute==='appeal')log(id,corrected?'overturned':'upheld');
      rebalance(controller);
      if(controller!==r.controller)rebalance(r.controller);
    }else{
      check(['checking','pending','appeal'].includes(r.state));
      const appeal=r.state==='appeal';
      if(cmd.action==='deny'){
        check(['incomplete','duplicate'].includes(cmd.reason));
        run('UPDATE founder_entries SET state=?,reason=?,untilAt=?,version=version+1 WHERE club=?',
          appeal?'closed':'denied',cmd.reason,clock()+notice,id);
        if(appeal)log(id,'upheld');
      }else{
        check(cmd.action==='verify');
        const person=privateTag('person',cmd.person),controller=privateTag('controller',cmd.controller);
        const known=one('SELECT controller FROM founder_entries WHERE person=? AND rank IS NOT NULL',person);
        if(appeal)check(!duplicate(id,person,controller));
        run("UPDATE founder_entries SET state='verified',person=?,controller=?,reason=NULL,version=version+1 WHERE club=?",
          person,known?.controller??controller,id);
        if(appeal)log(id,'overturned');
      }
    }
    log(id,cmd.action);advance();
  }
  function releaseHolds(id){
    for(const d of all("SELECT ref FROM founder_draws WHERE club=? AND status='open'",id))settle({...d,won:false});
  }
  function rotation(id,recovery,wallet){
    const r=get(id);
    if(!r)return;
    releaseHolds(id);
    if(recovery && r.rank)remember('wallet',walletTag(wallet),id);
    if(!recovery){
      const o=offer(id);
      if(o)miss(o,'skipped');
      run('UPDATE founder_entries SET transferred=(SELECT coalesce(max(rowid),0) FROM founder_draws) WHERE club=?',id);
      if(r.rank){
        run("UPDATE founder_entries SET reason='sale',dispute='held',version=version+1 WHERE club=?",id);
        rebalance(r.controller);
      }else run("UPDATE founder_entries SET state='closed',version=version+1 WHERE club=?",id);
    }else run("UPDATE founder_entries SET version=version+1 WHERE club=?",id);
    log(id,recovery?'recovered':'sold');
  }
  function history(group){
    return all(`SELECT d.* FROM founder_draws d JOIN founder_entries e USING(club)
      WHERE ((d.status='won' AND d.untilAt>? AND d.controller=?) OR
      (e.controller=? AND d.rowid>e.transferred AND (d.status='open' OR (d.status='won' AND d.untilAt>?))))
      ORDER BY d.opened,d.rowid`,clock(),group,group,clock());
  }
  function rebalance(group){
    const rows=history(group);
    const titles=new Set();
    let slots=2-rows.filter(x=>x.status==='won').length;
    const provisional=!!one("SELECT 1 FROM founder_entries WHERE controller=? AND dispute IN ('held','appeal')",group);
    if(provisional)slots=Math.min(1,slots);
    for(const d of rows.filter(x=>x.status==='open')){
      if(slots<=0 || titles.has(d.title)){
        run("UPDATE founder_draws SET status='released' WHERE ref=?",d.ref);
        log(d.club,'release',d.ref);
      }else{
        slots--;titles.add(d.title);
        run('UPDATE founder_draws SET provisional=? WHERE ref=?',Number(provisional),d.ref);
      }
    }
  }
  function draw({club:id,title,ref,amount}){
    const r=get(id);
    check(r?.rank && r.controller && !club(id).pending && r.reason!=='sale' && r.dispute!=='confirmed');
    check([ref,title].every(k=>typeof k==='string' && /^[a-zA-Z0-9-]{1,80}$/.test(k)) && Number.isSafeInteger(amount) && amount>0);
    check(incomingStatus(db,id,clock()).status==='eligible');
    check(slots(id)>0);
    run("INSERT INTO founder_draws VALUES(?,?,?,?,?,'open',NULL,?,0,?)",ref,id,title,r.controller,amount,clock(),club(id).owner);
    rebalance(r.controller);
    const d=one('SELECT status,provisional FROM founder_draws WHERE ref=?',ref);
    check(d.status==='open','Control group claim limit reached.');
    return {...d,group:hash(['draw',r.controller])};
  }
  function settle({ref,won}){
    const d=one("SELECT * FROM founder_draws WHERE ref=? AND status='open'",ref);
    check(d && typeof won==='boolean');
    if(won)check(incomingStatus(db,d.club,clock()).status==='eligible' && !d.provisional && active(get(d.club)) && d.controller===get(d.club).controller && !club(d.club).pending,'Resolve the disputed claim first.');
    // Released bids retain the group originally signed, even after a disputed link.
    run("UPDATE founder_draws SET status=?,untilAt=? WHERE ref=?",won?'won':'released',
      won?clock()+7*day:null,ref);
    if(!won)log(d.club,'release',ref);
  }
  // A release may only unwind the exact bid from the reviewed mint and club.
  function withdrawal(api,state,ref){
    const d=one("SELECT * FROM founder_draws WHERE ref=? AND status='released'",ref);
    check(d && state.mode==='open' && state.mint===d.title &&
      claimTerms(state.end,state.start,state.price).amount===d.amount);
    const bid=state.bids.find(b=>b?.club===d.club && b.manager===d.manager && b.group===hash(['draw',d.controller]));
    check(bid && !one("SELECT 1 FROM founder_draws WHERE club=? AND title=? AND rowid>(SELECT rowid FROM founder_draws WHERE ref=?)",d.club,d.title,ref));
    return api.instruction('withdraw',state,{manager:d.manager});
  }
  function fixture(ids,kickoff){
    check(Array.isArray(ids) && ids.length===2);
    const entries=ids.map(get);
    check(entries.every(r=>active(r) && r.started && !r.frozen && !club(r.club).pending)
      && entries[0].controller!==entries[1].controller,'Funded fixture unavailable. Ordinary play remains open.');
    const at=kickoff??one("SELECT max(starts) t FROM founder_offers WHERE club=? AND status='accepted'",ids[0]).t;
    check(Number.isSafeInteger(at));
    const offers=ids.map(id=>one("SELECT round FROM founder_offers WHERE club=? AND status='accepted' AND starts<=? AND starts>?",id,at,at-season));
    check(offers[0] && offers[0].round===offers[1]?.round && entries.every(r=>at<r.activeUntil && clock()<r.activeUntil),'No shared funded season.');
    return entries.map(e=>({club:e.club,group:hash(['draw',e.controller])}));
  }
  function admin(cmd){
    return atomic(()=>{
      switch(cmd.action){
        case 'queue':return all('SELECT ticket,club,route,applied,version,state,dispute,reason,rank FROM founder_entries ORDER BY seq');
        case 'invite':return invite(cmd);
        case 'unavailable':{
          const o=offer(cmd.club);check(o && o.token===cmd.token);return miss(o,'unavailable');
        }
        case 'draw':return draw(cmd);
        case 'settle':return settle(cmd);
        case 'fixture':return fixture(cmd.clubs,cmd.kickoff);
        case 'holds':return all('SELECT club,ref,title,status,amount,provisional,untilAt FROM founder_draws ORDER BY rowid');
        case 'audit':return all('SELECT at,kind,detail FROM founder_events WHERE club=? ORDER BY rowid',cmd.club);
        default:return review(cmd);
      }
    });
  }
  function summary(){
    const count=k=>one('SELECT count(*) n FROM founder_events WHERE kind=?',k).n;
    return {appeals:count('appealed'),overturned:count('overturned'),upheld:count('upheld')};
  }
  function slots(id){
    const n=one("SELECT count(*) n FROM founder_draws WHERE club=? AND (status='open' OR (status='won' AND untilAt>?))",id,clock()).n;
    return Math.max(0,2-n);
  }
  function view(id){
    const r=get(id);
    if(!r)return null;
    const history=all('SELECT round,starts,number,status FROM founder_offers WHERE club=? ORDER BY rowid DESC',id);
    const claims=all('SELECT ref,status,provisional,amount FROM founder_draws WHERE club=? ORDER BY rowid DESC LIMIT 10',id);
    return {slots:slots(id),applied:r.applied,state:r.state,rank:r.rank,version:String(r.version),route:r.route,
      credit:r.rank?credit(r.rank):0,offer:offer(id),started:!!r.started,frozen:!!r.frozen||!!r.dispute,
      used:r.used,remaining:15-r.used,ready:!!r.ready,reason:reasons[r.reason],history,claims,dispute:r.dispute};
  }
  function authority(bank,current){
    const id=current.id,c=club(id),r=get(id);
    check(r?.rank && c && !c.pending && !current.due && current.owner===c.owner && current.bb===String(bank.bb)
      && current.league===String(bank.worker) && bank.network==='test','Reconcile controller first.');
    const ledger=treasury.ledger('test'),s=ledger.seats.get(id);
    check(!ledger.pools.size || ledger.pools.values().next().value.book===String(bank.book));
    const group=hash(['founder-claim',r.original]);
    if(s)check(s.book===String(bank.book) && s.rank===r.rank && s.group===group);
    const enabled=active(r) && r.started && r.activeUntil>clock() && !r.frozen && coverage(ledger,id,r.rank,false);
    const terms={club:id,owner:c.owner,rank:r.rank,group,version:s?.version??0,revision:current.rev};
    return {ledger,s,terms,enabled};
  }
  function membership(bank,current){
    const {s,terms,enabled}=authority(bank,current);
    check(enabled?!s?.active:s?.active,'No admission transition due.');
    return {action:enabled?(s?'resume':'activate'):'freeze',id:current.id,terms};
  }
  // The operator supplies a published product ID, starter mint or wage obligation.
  // Only the configured provider gets paid, and every stage needs the current owner.
  function payment(bank,current,id,product){
    const {ledger,s,terms,enabled}=authority(bank,current);
    const pool=ledger.pools.get(id);
    check(enabled && s?.active && pool?.club===current.id && pool.purpose.startsWith('founder'));
    if(pool.purpose==='founderStarter')check(!current.arrears && incomingStatus(db,current.id,clock()).status==='eligible');
    if(pool.purpose==='founderWage'){
      check(pool.unit===pool.opening && id===wageAllocation(current.id,pool.recipient,pool.unit,product));
      product=product.mint+'-'+product.year;
    }
    check(typeof product==='string' && /^[a-zA-Z0-9-]{1,90}$/.test(product));
    if(pool.purpose==='founderKit')check(/^kit(-[a-z0-9]+)?$/.test(product));
    if(pool.purpose==='founderMedia')check(/^media(-[a-z0-9]+)?$/.test(product));
    if(pool.purpose==='founderStarter')check(new PublicKey(product).toBase58()===product && product!==String(bank.bb));
    const reference=hash(['founder-product',current.id,pool.purpose,product]);
    const previous=ledger.claims.get(reference);
    check(!previous || (previous.id===id && previous.action!=='pay'),'Already settled or changed.');
    if(!previous){
      const balance=['founderKit','founderMedia'].includes(pool.purpose)?s.credit:s.left;
      check(pool.available>=pool.unit && balance>=pool.unit,'Insufficient restricted budget.');
    }
    const action=previous?(previous.action==='reserve'?'accrue':'pay'):'reserve';
    const delivery=action==='pay' && pool.purpose==='founderStarter'?{delivery:product}:{};
    return {action,id,terms:{founder:terms,amount:pool.unit,recipient:pool.recipient,reference,...delivery}};
  }
  function appearance(state,fixtureId,side){
    const a=state.budgetApproval;
    check(Number.isSafeInteger(state.schedule.kickoffAt) && state.schedule.kickoffAt<=clock());
    const sides=fixture(a.sides.map(s=>s.club),state.schedule.kickoffAt);
    check(sides.every((s,i)=>s.group===a.sides[i].group),'Control changed.');
    const pool=treasury.ledger('test').pools.get(a.sides[side].pool);
    return appearanceOrder(state,fixtureId,pool,side);
  }
  function recruitment(id){
    const r=get(id);
    if(!active(r) || !r.started || r.frozen || r.activeUntil<=clock() || club(id).pending)return null;
    const ledger=treasury.ledger('test'),s=ledger.seats.get(id);
    if(!coverage(ledger,id,r.rank,false) || (s && !s.active))return null;
    return {group:hash(['draw',r.controller]),left:s?.left??5000000};
  }
  function tradeSeat(bank,current,seat){
    const {s,terms,enabled}=authority(bank,current);
    check(enabled && s?.active && seat.active && seat.club===current.id && seat.book===String(bank.book) &&
      seat.group===terms.group && seat.rank===terms.rank && seat.version===terms.version,
      'Reconcile active founder membership before settlement.');
  }
  return {tradeSeat,control:id=>hash(['draw',get(id).controller]),admin,signed,slots,recruitment,fixture,rotation,advance,summary,view,membership,payment,appearance,withdrawal};
}
