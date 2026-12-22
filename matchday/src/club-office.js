import {matchGates} from './match-gates.js';
import {community} from './ground-community.js';
import {facilityDesk} from './facilities.js';
import {grounds} from './grounds.js';
import {validateIdentity,matchIdentity} from './club-identity.js';
import {marketFields} from '../public/market-terms.js';
import {clubExchange} from './club-exchange.js';
import {coachMarket} from './coach-market.js';
import {clubMarket} from './club-market.js';
import {clubMatches} from './club-match-status.js';
import {clubFriendlies} from './club-friendlies.js';
import {clubFinance} from './club-finance.js';
import {scouting} from './scouting.js';
import {leagueDesk} from './league-desk.js';
import {officePlayers} from './office-players.js';
import {starterDesk} from './starter-desk.js';
import {founders} from './founder-admission.js';
import {launchIdentity} from './treasury-journal.js';
import {randomBytes,randomUUID} from 'node:crypto';
import {ed25519} from '@noble/curves/ed25519';
import bs58 from 'bs58';
import {clubMessage} from '../public/club-message.js';
import {clubMetadata} from './club-vault.js';
import {cleanName,handleFor,screening,suggestion,requireClub as check,ClubError} from './club-names.js';

const hour=3600000,day=24*hour,holdTime=600000;
const staff=['manager','coach','guardian'];
const roles=['owner',...staff];
const staffTerms=['candidate','name','kind','qualification','level','positions','speciality','wage','weeks','total','revision','available'];
const fields={
  ...marketFields,
  ticketPolicy:['revision','policy'],repairGround:['revision','version','venue','budgetBB','gateBB','reserveBB'],
  hireStaff:staffTerms,
  negotiateStaff:[...staffTerms,'starts','asking','prestige','facility','service','bid','renewal'],
  staffResponse:['contract','name','choice','request','version','ends','happiness','oldWage','newWage'],
  staffClinic:['coach','players','revision','version','contract','goal'],
  staffScout:['scout','contract','player','hours','version'],
  specialistClinic:['coach','players','revision','version'],
  academyScout:['player','hours','version'],
  facilityUpgrade:['kind','level','costBB','hours','remainingBB'],
  facilityPlan:['kind','player','mentor','goal','version','revision'],
  groundVisit:['choice','week','handle'],
  buildStands:['hours','venue','version','levels','name','colour','roof','buildBB','reserveBB','sections'],
  buildGround:['hours','venue','version','levels','name','colour','roof','buildBB','reserveBB'],
  chooseGround:['venue','version','use'],
  foundClub:['name','handle','expires','identity'],styleClub:['identity'],
  friendlyInvite:['opponent','handle','revision'],
  friendlyAccept:['opponent','handle','revision','ticket'],friendlyDismiss:['opponent','handle','revision','ticket'],
  coachMarket:['operation','coach','name','version','holder','start','end','price','commission'],
  squadPlan:['version','formation','tactic','xi','promises'],
  squadAssistant:['version','season','mode'],
  squadSpecialist:['version','season','specialist','name','job','fee','week','end','maximum','term','duty',
    'player','skill','rest','minutes','position','role','age','trait','budget'],
  squadStaffChange:['version','week','ref','operation'],
  squadStaffCap:['version','week','cap'],
  squadDraft:['version','season','badge','formation','spendBB','unusedBB','players','offer'],
  scout:['mint'],squadTactics:['version','fixture','xi','formation','tactic'],
  qualifierSheet:['version','fixture','xi','tactic'],squadFree:['version','offer'],squadSheet:['version','fixture','xi'],squadPromote:['version','player'],
  squadKeep:['version','round'],squadBid:['version','round','option','out','terms'],
  squadChoice:['version','round','option','out','terms','incoming','outgoing','fee','wages','total'],
  squadApprove:['version','round','order','fee','wages'],
  founderApply:['route'],founderAppeal:['version'],founderReady:['version'],founderExit:['version'],
  founderAccept:['token','version'],founderSkip:['token','version'],
  replaceReservation:['ticket','previousName','previousHandle','expires','name','handle'],
  reserve:['name','handle'],confirm:['name','handle','expires'],release:['handle','expires'],
  report:['evidence'],appeal:['ticket','evidence'],appoint:['wallet','role'],join:['role'],
  recover:['wallet'],handover:['wallet'],challenge:[],accept:[],recommend:['focus']
};
function commandShape(o){
  if(!Object.hasOwn(fields,o.action))return false;
  const keys=['origin','wallet','epoch','action','id','rev','params','nonce','expires'];
  if(Object.keys(o).length!==keys.length || !keys.every(k=>Object.hasOwn(o,k)))return false;
  const allowed=o.action==='squadSpecialist' && o.params.specialist==='diallo'
    ?[...fields[o.action],'coverage','qualification']:fields[o.action];
  // An optional signed selection belongs only to a competitive tactics sheet.
  // The starter desk checks its keys and IDs against the exact submitted XI.
  return Object.keys(o.params).every(k=>allowed.includes(k) || (o.action==='squadTactics' && k==='setPieces')) &&
    allowed.every(k=>k==='sections'?Array.isArray(o.params.sections):k==='identity'?Object.hasOwn(o.params,k):k==='promises'?Array.isArray(o.params[k]):k==='expires'?Number.isSafeInteger(o.params[k]):
      (k==='handle' && o.action==='reserve' && o.params[k]===undefined)||typeof o.params[k]==='string');
}
const role=(c,w)=>roles.find(k=>c[k]===w)??'spectator';
function validWallet(w){
  try{
    if(typeof w!=='string'||w.length>44)return false;
    const key=ed25519.ExtendedPoint.fromHex(bs58.decode(w),false);
    return !key.isSmallOrder() && key.isTorsionFree();
  }catch{return false;}
}
function reason(text){
  check(typeof text==='string' && text.trim().length>=6 && text.length<=400 && !/\p{C}/u.test(text),'Give 6–400 visible characters of evidence.');
  return text.trim();
}
export function clubOffice(db,clock=Date.now,treasury){
  db.exec(`
    CREATE TABLE IF NOT EXISTS office_clubs(id TEXT PRIMARY KEY,owner TEXT UNIQUE,handle TEXT UNIQUE,doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS office_holds(handle TEXT PRIMARY KEY,wallet TEXT UNIQUE,club TEXT,name TEXT,expires INTEGER,ticket TEXT);
    CREATE TABLE IF NOT EXISTS office_history(club TEXT,name TEXT,handle TEXT,untilAt INTEGER);
    CREATE TABLE IF NOT EXISTS office_cases(ticket TEXT PRIMARY KEY,kind TEXT,wallet TEXT,club TEXT,name TEXT,handle TEXT,
      evidence TEXT,status TEXT,decision TEXT,parent TEXT UNIQUE,opened INTEGER,closed INTEGER);
    CREATE TABLE IF NOT EXISTS office_notices(wallet TEXT,at INTEGER,body TEXT);
    CREATE TABLE IF NOT EXISTS office_versions(wallet TEXT PRIMARY KEY,epoch INTEGER);
    CREATE TABLE IF NOT EXISTS office_actions(wallet TEXT,nonce TEXT,at INTEGER,action TEXT,PRIMARY KEY(wallet,nonce));
    CREATE INDEX IF NOT EXISTS office_fixture ON fixtures(json_extract(state,'$.officeClub')) WHERE json_extract(state,'$.officeClub') IS NOT NULL;
  `);
  const finance=clubFinance(db,clock);
  const scouts=scouting(db,clock);
  const admission=founders(db,clock,treasury);
  const starters=starterDesk(db,clock,admission,treasury,officePlayers(db));
  const run=(q,...p)=>db.prepare(q).run(...p);
  const one=(q,...p)=>db.prepare(q).get(...p);
  const all=(q,...p)=>db.prepare(q).all(...p);
  const version=w=>one('SELECT epoch FROM office_versions WHERE wallet=?',w)?.epoch??0;
  function revoke(w){
    if(w)run('INSERT INTO office_versions VALUES(?,1) ON CONFLICT(wallet) DO UPDATE SET epoch=epoch+1',w);
  }
  function notify(w,text){
    if(w)run('INSERT INTO office_notices VALUES(?,?,?)',w,clock(),text);
  }
  function atomic(fn){
    db.exec('BEGIN IMMEDIATE');
    try{
      const now=clock();
      coaches.expire(now);
      run("UPDATE office_cases SET status='expired',closed=? WHERE status='open' AND ticket IN (SELECT ticket FROM office_holds WHERE expires<=?)",now,now);
      run(`INSERT INTO office_notices(wallet,at,body)
        SELECT wallet,expires,'Reservation for @'||handle||' expired. '||
          CASE WHEN club='' THEN 'No club was registered.' ELSE 'Your club name did not change.' END
        FROM office_holds WHERE expires<=?`,now);
      run('DELETE FROM office_holds WHERE expires<=?',now);
      run('DELETE FROM office_actions WHERE at<=?',now-hour);
      const result=fn(now);
      db.exec('COMMIT');
      return result;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  const club=id=>JSON.parse(one('SELECT doc FROM office_clubs WHERE id=?',id)?.doc??'null');
  const owned=w=>one('SELECT id FROM office_clubs WHERE owner=?',w);
  const market=clubMarket(db,club,starters,admission);
  const coaches=coachMarket(db,club,version);
  const exchange=clubExchange(db,atomic,market,admission,finance);
  const venues=grounds(db,clock);
  const gates=matchGates(db,venues,clock),social=community(db);
  const ground=id=>gates.home(club(id));
  const sites=facilityDesk(db,(id,now)=>{
    const c=club(id);
    return social.view(c,c.owner,now,gates.home(c),gates.get(id)).prestige;
  });
  const league=leagueDesk(db,clock,admission,starters,treasury,gates,ground);
  const friendlies=clubFriendlies(db,club,starters,ground);
  const matches=clubMatches(db,club);
  const hold=w=>one('SELECT * FROM office_holds WHERE wallet=?',w);
  function save(c){
    c.rev++;
    run('INSERT INTO office_clubs VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,handle=excluded.handle,doc=excluded.doc',
      c.id,c.owner,c.handle,JSON.stringify(c));
  }
  function available(h,id,now){
    return !one('SELECT 1 FROM office_clubs WHERE handle=? AND id<>?',h,id) &&
      !one('SELECT 1 FROM office_holds WHERE handle=?',h) &&
      !one('SELECT 1 FROM office_history WHERE handle=? AND untilAt>?',h,now);
  }
  function rename(c,name,handle,now){
    if(c.name)run('INSERT INTO office_history VALUES(?,?,?,?)',c.id,c.name,c.handle,c.handle===handle?now:now+7*day);
    c.name=name;c.handle=handle;
    c.metadata=clubMetadata(c).toString('hex');
    save(c);
  }
  function open(kind,w,id,name,h,evidence,parent=null){
    const ticket=randomUUID();
    run("INSERT INTO office_cases VALUES(?,?,?,?,?,?,?,'open',NULL,?,?,NULL)",ticket,kind,w,id,name,h,evidence,parent,clock());
    return ticket;
  }
  function cancelHold(w){
    const h=hold(w);
    if(h?.ticket)run("UPDATE office_cases SET status='withdrawn',closed=? WHERE ticket=? AND status='open'",clock(),h.ticket);
    run('DELETE FROM office_holds WHERE wallet=?',w);
  }
  function reserve(w,id,name,h,now,parent=null,evidence=null){
    check(!hold(w) && available(h,id,now),'Handle unavailable or already holding a name.');
    check(one('SELECT count(*) n FROM office_holds').n<128,'Reservation queue full.');
    check(!h.startsWith('club-id-'),'Reserved fallback handle.');
    const risk=screening(name,h);
    const ticket=parent||risk?open(parent?'appeal':'review',w,id,name,h,evidence??risk,parent):null;
    run('INSERT INTO office_holds VALUES(?,?,?,?,?,?)',h,w,id,name,now+(ticket?day:holdTime),ticket);
  }
  function limit(w,action,max){
    check(one('SELECT count(*) n FROM office_actions WHERE wallet=? AND action=?',w,action).n<=max,'Hourly limit reached.');
  }
  function act(w,{action,id,rev,params:p},now,proof){
    const c=id?club(id):null;
    check((id==='' && rev===0)||(c && c.rev===rev),'Club changed. Refresh before approving.');
    const owner=c?.owner===w;
    if(action==='coachMarket'){
      check(owner && !c.pending);
      return coaches.act(c,now,finance.view(c),starters.view(c.id),p);
    }
    if(Object.hasOwn(marketFields,action)){
      const shortlist=action==='marketFollow' || action==='marketForget';
      check(c && !c.pending && (owner || (shortlist && c.manager===w)));
      admission.advance();
      return market.act(c,action,p,now,proof);
    }
    if(action==='scout'){
      check(c && (owner || c.manager===w) && !c.pending);
      scouts.order(id,p.mint,now);
      save(c);
      return;
    }
    if(action.startsWith('friendly')){
      check((owner || c?.manager===w) && !c.pending);
      if(action==='friendlyInvite')limit(w,action,10);
      return friendlies.act(c,action,p,now);
    }
    if(action==='squadPlan'){
      check((owner || c?.manager===w) && !c.pending);
      return starters.sign(c,action,p,owner);
    }
    if(action==='qualifierSheet' || action==='squadSheet' || action==='squadTactics'){
      check((owner || c?.manager===w) && !c.pending && league.participating(id));
      return starters.sign(c,action,p,owner);
    }
    if(action.startsWith('squad')){
      check(owner);
      if(action==='squadPromote'){
        check(!c.pending);
        // The office transaction rolls the graduate record back if promotion fails.
        sites.promote(id,p.player,now,starters.view(id));
      }
      return starters.sign(c,action,p,owner,proof,action==='squadSpecialist'||action.startsWith('squadStaff')?finance.view(c):undefined);
    }
    if(action.startsWith('founder')){
      check(owner && !c.pending);
      if(action==='founderExit')league.exit(c.id,'withdrawn');
      return admission.signed(c,action,p);
    }
    if(action==='report'){
      check(c && !owner);
      limit(w,action,3);
      open('dispute',w,id,c.name,c.handle,reason(p.evidence));
      notify(c.owner,'A name dispute was opened for @'+c.handle+'.');
      return;
    }
    if(action==='release'){
      check(hold(w)?.club===id && hold(w).handle===p.handle && hold(w).expires===p.expires);
      cancelHold(w);return;
    }
    if(action==='facilityUpgrade'){
      check(owner && !c.pending);
      return sites.upgrade(id,p,now);
    }
    if(action==='staffResponse'){
      check(c && !c.pending && (owner || (p.choice==='meet' && c.manager===w)));
      return sites.respond(id,p,now,starters.view(id),w);
    }
    if(action==='hireStaff' || action==='negotiateStaff'){
      check(owner && !c.pending);
      return sites.hire(id,p,now,starters.view(id));
    }
    if(['specialistClinic','academyScout','staffClinic','staffScout'].includes(action)){
      check(c && !c.pending && (owner || c.manager===w));
      return sites.assign(id,action,p,now,starters.view(id),w);
    }
    if(action==='facilityPlan'){
      check(c && !c.pending && (owner || c.manager===w));
      return sites.plan(id,p,now,starters.view(id));
    }
    if(action==='groundVisit'){
      check(c);
      return social.act(c,w,p,now,gates.home(c),gates.get(c.id));
    }
    if(action==='ticketPolicy'||action==='repairGround'){
      check(owner && !c.pending);
      return gates.act(c,p,action,now);
    }
    if(action==='buildStands'||action==='buildGround'||action==='chooseGround'){
      check(owner && !c.pending);
      return venues.act(c,action,p,now);
    }
    if(action==='styleClub'){
      check(owner && !c.pending);
      c.identity=validateIdentity(p.identity);
      return save(c);
    }
    if(action==='foundClub')check(!c);
    if(['reserve','replaceReservation','confirm','foundClub','appeal'].includes(action)){
      check(c?owner && !c.pending:!owned(w));
      if(action==='reserve' || action==='replaceReservation'){
        check(one("SELECT count(*) n FROM office_actions WHERE wallet=? AND action IN ('reserve','replaceReservation')",w).n<=5,
          'Hourly limit reached.');
      }
      if(action==='replaceReservation'){
        // The manager can withdraw one specific pending application only if
        // its replacement is clear. An unavailable name rolls back both writes.
        const h=hold(w);
        check(!c && h?.ticket && h.club==='' && h.ticket===p.ticket && h.name===p.previousName &&
          h.handle===p.previousHandle && h.expires===p.expires &&
          one("SELECT 1 FROM office_cases WHERE ticket=? AND wallet=? AND club='' AND status='open' AND kind IN ('review','appeal')",h.ticket,w),
          'The name review changed. Refresh your registration.');
        const name=cleanName(p.name),handle=handleFor(name);
        check(name===p.name && handle===p.handle && handle!==h.handle && !screening(name,handle),
          'Choose a different name that does not need review.');
        cancelHold(w);
        reserve(w,'',name,handle,now);
        notify(w,'Review withdrawn for @'+h.handle+'. Reserved @'+handle+'. Sign separately to register your club.');
        return;
      }
      if(action==='reserve'){
        const name=cleanName(p.name);
        return reserve(w,id,name,handleFor(p.handle||name),now);
      }
      if(action==='appeal'){
        limit(w,action,3);
        const prev=one('SELECT * FROM office_cases WHERE ticket=? AND wallet=? AND club=?',p.ticket,w,id);
        check(prev?.status==='rejected' && prev.kind==='review' && !one('SELECT 1 FROM office_cases WHERE parent=?',p.ticket));
        return reserve(w,id,prev.name,prev.handle,now,p.ticket,reason(p.evidence));
      }
      const h=hold(w);
      check(h && !h.ticket && h.club===id && h.name===p.name && h.handle===p.handle && h.expires===p.expires,'Hold changed or expired.');
      cancelHold(w);
      rename(c??{id:bs58.encode(randomBytes(32)),owner:w,rev:0,foundedAt:now,
        ...(action==='foundClub' && {identity:validateIdentity(p.identity)})},h.name,h.handle,now);
      notify(w,(c?'Club renamed to ':'Club registered as ')+h.name+' · @'+h.handle+'.');
      return;
    }
    check(c);
    if(action==='join'){
      check(!c.pending && staff.includes(p.role) && c.invites?.[p.role]===w && !roles.some(k=>c[k]===w));
      delete c.invites[p.role];
      const old=c[p.role];
      revoke(old);notify(old,'Appointment ended at @'+c.handle);
      c[p.role]=w;
      notify(c.owner,'Appointment accepted for '+p.role+' at @'+c.handle);
    }else if(action==='challenge'){
      check(owner && c.pending);
      admission.advance();
      if(c.pending.recovery){notify(c.guardian,'Recovery challenged for @'+c.handle);revoke(c.guardian);c.guardian=null;}
      notify(c.pending.wallet,'Change cancelled for @'+c.handle);
      c.pending=null;
    }else if(action==='accept'){
      check(!exchange.locked(id),'Reconcile the pending player transfer first.');
      check(c.pending?.wallet===w && !owned(w) && now>=c.pending.due,'Check eligibility and the acceptance time.');
      admission.advance();
      for(const k of roles){
        notify(c[k],'Control changed for @'+c.handle+'. Previous appointments have ended.');
        revoke(c[k]);c[k]=null;
      }
      admission.rotation(c.id,c.pending.recovery,w);
      starters.rotate(c.id);
      coaches.rotate(c.id);
      cancelHold(w);revoke(w);
      c.owner=w;c.pending=null;
    }else if(action==='recover'||action==='handover'){
      const recovery=action==='recover';
      check(recovery || !exchange.locked(id),'Reconcile the pending player transfer first.');
      check(recovery?c.guardian===w && !c.pending?.recovery:owner && !c.pending);
      check(validWallet(p.wallet) && !owned(p.wallet) && p.wallet!==c.guardian,'Choose another eligible Solana wallet.');
      if(c.pending)notify(c.pending.wallet,'Handover cancelled for @'+c.handle);
      market.freeze(c.id);
      coaches.freeze(c.id,now);
      cancelHold(c.owner);c.invites={};
      c.pending={wallet:p.wallet,due:now+(recovery?3*day:0),recovery};
      const text=(recovery?'Recovery':'Handover')+' for @'+c.handle+' to '+p.wallet+' from '+new Date(c.pending.due).toISOString();
      for(const key of [c.owner,c.guardian,p.wallet])notify(key,text);
    }else{
      check(!c.pending,'Control change pending.');
      if(action==='appoint'){
        check(owner && staff.includes(p.role));
        check(p.wallet==='' || (validWallet(p.wallet) && !roles.some(k=>c[k]===p.wallet)),'Use a distinct Solana wallet.');
        c.invites??={};
        if(p.wallet){
          check(!Object.values(c.invites).includes(p.wallet));
          c.invites[p.role]=p.wallet;
          notify(p.wallet,'Invitation to be '+p.role+' at @'+c.handle+'. Accept in the club office.');
        }else{
          const old=c[p.role];
          revoke(old);notify(old,'Appointment ended at @'+c.handle);
          delete c.invites[p.role];
          c[p.role]=null;
        }
      }else{
        check(action==='recommend' && (owner||c.coach===w) && ['Defending','Passing','Finishing'].includes(p.focus));
        c.focus=p.focus;
      }
    }
    save(c);
  }

  function resolve(ticket,status,note){
    return atomic(now=>{
      const t=one("SELECT * FROM office_cases WHERE ticket=? AND status='open'",ticket);
      check(t,'No open case.');
      const decision=reason(note);
      if(t.kind==='dispute'){
        check(['upheld','dismissed'].includes(status));
        const c=club(t.club);
        if(status==='upheld'){
          check(c && c.name===t.name && c.handle===t.handle && !c.pending,'Club changed or frozen.');
          const h='club-id-'+randomBytes(10).toString('hex');
          check(available(h,c.id,now));
          cancelHold(c.owner);
          rename(c,'Club '+h.slice(-8),h,now);
        }
        notify(c.owner,'Dispute for @'+t.handle+' '+status+'. '+decision);
      }else{
        check(['approved','rejected'].includes(status) && hold(t.wallet)?.ticket===ticket);
        if(status==='approved')run('UPDATE office_holds SET expires=?,ticket=NULL WHERE ticket=?',now+holdTime,ticket);
        else run('DELETE FROM office_holds WHERE ticket=?',ticket);
      }
      run('UPDATE office_cases SET decision=?,status=?,closed=? WHERE ticket=?',decision,status,now,ticket);
      notify(t.wallet,'@'+t.handle+' '+status+'. '+decision);
    });
  }
  function submit(wallet,origin,{order:o,signature}={}){
    return atomic(now=>{
      check(o && typeof o==='object' && o.origin===origin && o.wallet===wallet &&
        o.epoch===version(wallet) && Number.isSafeInteger(o.expires) && o.expires>now && o.expires<=now+120000 &&
        typeof o.nonce==='string' && /^[a-f0-9]{48}$/.test(o.nonce) && typeof o.action==='string' &&
        typeof o.id==='string' && o.params && Object.getPrototypeOf(o.params)===Object.prototype &&
        typeof signature==='string' && commandShape(o),'Invalid or expired club approval.');
      const sig=Buffer.from(signature,'base64');
      check(sig.length===64 && sig.toString('base64')===signature &&
        ed25519.verify(sig,Buffer.from(clubMessage(o)),bs58.decode(wallet),{zip215:false}),'Invalid club signature.');
      check(run('INSERT OR IGNORE INTO office_actions VALUES(?,?,?,?)',wallet,o.nonce,now,o.action).changes,'Already submitted.');
      check(one('SELECT count(*) n FROM office_actions WHERE wallet=?',wallet).n<=60,'Hourly limit reached.');
      act(wallet,o,now,{order:o,signature});
    });
  }
  function view(w){
    return atomic(now=>{
      admission.advance();
      const season=league.view();
      const clubs=all('SELECT doc FROM office_clubs ORDER BY handle').map(({doc})=>{
        const c=JSON.parse(doc),r=role(c,w),target=c.pending?.wallet===w;
        const aliases=all('SELECT name,handle FROM office_history WHERE club=? ORDER BY rowid DESC',c.id);
        const out={id:c.id,rev:c.rev,name:c.name,handle:c.handle,aliases,metadata:c.metadata,role:r};
        out.ground=gates.home(c);
        const progress=venues.progress(c,now);
        if(progress)out.works=progress;
        out.community=social.view(c,w,now,out.ground,gates.get(c.id));
        if(r==='owner'){
          out.construction=venues.account(c);
          out.matchday=gates.view(c,out.construction,season?.draw.flat().includes(c.id)?80:1);
        }
        if(c.identity)out.identity=c.identity;
        if(c.foundedAt)out.foundedAt=c.foundedAt;
        out.invited=staff.find(k=>c.invites?.[k]===w);
        if(r==='owner')Object.assign(out,{founder:admission.view(c.id),invites:c.invites,manager:c.manager,coach:c.coach,guardian:c.guardian});
        if(r!=='spectator'||target){
          out.focus=c.focus;
          out.frozen=!!c.pending;
          if(c.pending && (target||r==='owner'||r==='guardian'))out.pending={...c.pending,target,slots:admission.slots(c.id)};
        }
        if(r==='owner'||r==='manager'){
          out.friendlies=friendlies.active(c,now);
          out.matches=matches(c.id,w);
          out.wallet=treasury.wallet(c.id);
          if(r==='owner')out.cash=finance.view(c);
          out.squad=starters.view(c.id);
          if(r==='owner' && !c.pending)out.coachMarket=coaches.view(c,now,out.cash,out.squad.active);
          if(r==='owner' && !c.pending)out.specialists=starters.specialists(c.id,w,version(w),now,out.squad.players,out.cash);
          if(!c.pending)out.form=starters.reports.form(c.id);
          if(out.squad.active && !c.pending)out.market=market.activity(c,now);
          out.launch=launchIdentity(out);
        }
        out.facilities=sites.view(c.id,now,r==='owner',out.squad);
        return out;
      });
      let name;
      for(let n=0;n<20;n++){
        const candidate=suggestion(),h=handleFor(candidate);
        if(available(h,'',now) && !screening(candidate,h)){name=candidate;break;}
      }
      return {now,clubs,league:season,founderStats:admission.summary(),suggestion:name,suggestedHandle:name && handleFor(name),epoch:version(w),hold:hold(w),
        notices:all('SELECT at,body FROM office_notices WHERE wallet=? ORDER BY rowid DESC LIMIT 20',w),
        appeals:all(`SELECT ticket,club,handle FROM office_cases t WHERE wallet=? AND status='rejected' AND kind='review'
          AND NOT EXISTS(SELECT 1 FROM office_cases WHERE parent=t.ticket)`,w)};
    });
  }
  function team(id,w,creating=false){
    const c=typeof id==='string' && club(id);
    if(creating && c && one(`SELECT 1 FROM starter_teams WHERE club=? AND
      json_extract(doc,'$.recruitment') IS NOT NULL AND json_extract(doc,'$.active') IS NOT 1`,id))return null;
    if(w && c && (!creating || !c.pending) && (w===c.owner || w===c.manager))return {name:c.name,...matchIdentity(c)};
    return null;
  }
  function report(w,id,kind,fixture){
    return atomic(()=>{
      check(team(id,w,true));
      return starters.reports.get(id,kind,fixture);
    });
  }
  function transfers(w,id){
    return atomic(now=>{
      const c=club(id);
      check(c && w && !c.pending && (c.owner===w || c.manager===w));
      admission.advance();
      const data=market.view(c,now);
      return {...data,settlement:exchange.activity(id,data)};
    });
  }
  return {gates,ground,exchange,transfers,report,scouts:w=>atomic(()=>({...scouts.view(w),epoch:version(w)})),
    finance,admission,starters,league,view,submit,version,team,resolve,queue:()=>atomic(()=>all("SELECT * FROM office_cases WHERE status='open' ORDER BY opened"))};
}

import {officeView} from './scout-view.js';
export async function officeApi(request,office,session){
  try{
    const url=new URL(request.url);
    if(url.pathname==='/api/office/report'){
      const params=url.searchParams;
      check(request.method==='GET' && params.size===3 && ['club','kind','fixture'].every(k=>params.getAll(k).length===1)
        && session.epoch===office.version(session.wallet));
      const report=office.report(session.wallet,params.get('club'),params.get('kind'),params.get('fixture'));
      return Response.json({report,wallet:session.wallet},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(url.pathname==='/api/office/market'){
      check(request.method==='GET' && url.searchParams.getAll('club').length===1 &&
        session.epoch===office.version(session.wallet));
      const data=office.transfers(session.wallet,url.searchParams.get('club'));
      return Response.json({...data,wallet:session.wallet},{headers:{'Cache-Control':'private, no-store'}});
    }
    if(url.pathname==='/api/office/settlement'){
      check(request.method==='POST' && !url.search && request.headers.get('origin')===session.origin &&
        request.headers.get('content-type')?.split(';')[0].trim()==='application/json');
      const body=await request.json();
      check(session.epoch===office.version(session.wallet) && body && Object.getPrototypeOf(body)===Object.prototype);
      const {club,listing,action,signed}=body;
      check(typeof club==='string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(club) &&
        typeof listing==='string' && /^[a-f0-9-]{36}$/.test(listing) &&
        ((action==='review' && Object.keys(body).length===3) ||
          (action==='sign' && Object.keys(body).length===4 && typeof signed==='string')));
      const quote=office.exchange.review(session.wallet,listing,signed,club);
      return Response.json(quote,{headers:{'Cache-Control':'private, no-store'}});
    }
    if(url.pathname==='/api/office/withdrawal'){
      check(request.method==='POST' && request.headers.get('origin')===session.origin);
      const body=await request.json();
      check(session.epoch===office.version(session.wallet));
      return Response.json(office.finance.request(session.wallet,body),{headers:{'Cache-Control':'no-store'}});
    }
    if(request.method==='POST'){
      const body=await request.json();
      check(session.epoch===office.version(session.wallet) && body);
      office.submit(session.wallet,session.origin,body);
      return Response.json({ok:true});
    }
    if(request.method==='GET')return Response.json({...officeView(office.view(session.wallet)),wallet:session.wallet},
      {headers:{'Cache-Control':'private, no-store'}});
    return new Response(null,{status:405});
  }catch(e){
    if(e instanceof ClubError)return Response.json({error:e.message},{status:403});
    if(e instanceof SyntaxError || e instanceof TypeError)return Response.json({error:'Invalid club request.'},{status:400});
    throw e;
  }
}
