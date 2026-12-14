import { createHash } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import { ed25519 } from '@noble/curves/ed25519';
import { clubs } from './football.js';
import { GAME_WEEK_MS } from './world-clock.js';
import { LoanError } from './loan-agreements.js';
import { clubWallets } from './club-wallets.js';
import { walletProof } from './loan-inbox.js';
import { trainingAccess,trainingOrder } from '../public/training-message.js';
import { developmentAbility } from './development-ability.js';
import { leagueExperience } from './league-experience.js';
import { verifiedLoanTitle } from './loan-review.js';
import { developmentPromises } from './development-promises.js';
import { rolePromiseMessage } from '../public/development-promise.js';
import {recordAvailability} from './playing-time-progress.js';
import {ruleOnEvidence} from './role-evidence.js';
import {roleReport} from './role-desk.js';
import {contract} from './role-register.js';
import {paid,paidInbox,rights} from './paid-records.js';
import {playerLimit,clubLimit,technicalSkills,trainingLoad} from './training-load.js';

export function loanTraining(db,loadConfig,clock=Date.now,rpc) {
  const promises=developmentPromises(db);
  const development=developmentAbility(db);
  const experience=leagueExperience(db);
  const load=trainingLoad(db);
  const squad=new Map(clubs.flatMap(c=>c.squad.map(player=>[player.id,player])));
  const retired=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='career_year_ends'").get() &&
    db.prepare('SELECT 1 FROM career_year_ends WHERE mint=? AND retired=1');
  const ownership=db.prepare(`SELECT s.reference,s.buyer AS club,json_extract(s.terms,'$.buyer') AS wallet,
    p.player,p.genesis,p.bb,p.sponsor FROM sporting_players p JOIN sporting_sales s USING(player)
    WHERE p.mint=? AND s.status='finalized' ORDER BY s.slot DESC,s.position DESC LIMIT 1`);
  const loan=db.prepare(`SELECT id,terms,startAt,endAt FROM loan_agreements WHERE mint=? AND confirmedAt IS NOT NULL
    AND endAt>? ORDER BY startAt LIMIT 1`);
  const wallets=clubWallets(db),proof=walletProof(trainingAccess,clock);
  const byId=db.prepare('SELECT * FROM focused_sessions WHERE id=?');
  const unusedBench=db.prepare('SELECT count(*) AS n FROM loan_unused_bench WHERE agreement=? AND mint=? AND club=?');
  const loanPlay=db.prepare(`SELECT json_extract(f.state,'$.schedule.kickoffAt') AS kickoffAt,sum(t.playedMs) AS playedMs
    FROM league_role_time t JOIN fixtures f ON f.id=t.fixture
    JOIN json_each(f.state,'$.registrations') r ON r.key=?
    WHERE t.mint=? AND t.club=? AND json_extract(r.value,'$.loan')=?
      AND json_extract(r.value,'$.club')=t.club GROUP BY t.fixture ORDER BY kickoffAt,t.fixture`);
  const loanSessions=db.prepare(`SELECT week,skill,count(*) AS sessions FROM focused_sessions
    WHERE authority=? AND mint=? AND player=? AND club=? AND status='completed' GROUP BY week,skill ORDER BY week,skill`);
  const outcome=db.prepare(`SELECT r.beforeAbility,r.ability,c.beforeMilli,c.afterMilli FROM development_results r
    LEFT JOIN development_skill_changes c ON c.session=r.session AND c.mint=r.mint AND c.skill=?
    WHERE r.session=? AND r.mint=?`);
  function reportedResult(row) {
    const reading=outcome.get(row.skill,row.id,row.mint);
    if (!reading) return null;
    const {beforeAbility,ability,beforeMilli,afterMilli}=reading;
    return {beforeAbility,ability,skillChange:beforeMilli===null ? null : {beforeMilli,afterMilli}};
  }
  function transaction(mode,fn) {
    db.exec('BEGIN '+mode);
    try { const value=fn(); db.exec('COMMIT'); return value; }
    catch (error) {db.exec('ROLLBACK');throw error;}
  }
  function snapshot(now=clock()) {
    const config=loadConfig();
    const epoch=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
    if (epoch===undefined || now<epoch) throw new LoanError('Training opens when the shared season starts.');
    const week=epoch+Math.floor((now-epoch)/GAME_WEEK_MS)*GAME_WEEK_MS;
    const titles=new Map();
    for (const [mint,player] of Object.entries(config.players ?? {})) {
      const owner=ownership.get(mint);
      if(retired?.get(mint) || !rights(paid(db,mint)?.s,now).play)continue;
      if (!owner || !squad.has(player) || owner.player!==player || owner.genesis!==config.genesis ||
          owner.bb!==config.bbMint || owner.sponsor!==config.sponsor) continue;
      const term=loan.get(mint,now), terms=term && JSON.parse(term.terms);
      const active=term && term.startAt<=now;
      const club=active?terms.borrower:owner.club, wallet=active?terms.borrowerWallet:owner.wallet;
      const authority=createHash('sha256').update(JSON.stringify(active?['loan',term.id]:['title',owner.reference])).digest('hex');
      titles.set(mint,{owner,club,wallet,authority,term,terms});
    }
    return {now,config,week,titles};
  }
  function designated(config,wallet,club) {
    return config.loanManagers?.[club]===wallet && config.wallets?.[wallet]===club &&
      wallet!==config.sponsor && wallets.matches(wallet,club);
  }
  function valid(row,world) {
    const title=world.titles.get(row.mint);
    return row.week===world.week && title?.authority===row.authority && title.wallet===row.wallet &&
      title.club===row.club && designated(world.config,row.wallet,row.club);
  }
  const openLoan=db.prepare(`SELECT 1 FROM loan_agreements WHERE mint=? AND superseded=0 AND
    ((confirmedAt IS NOT NULL AND endAt>?) OR (confirmedAt IS NULL AND startAt>?
      AND json_extract(terms,'$.ownershipReference')=?)) LIMIT 1`);
  function offer(world,wallet,mint) {
    const t=world.titles.get(mint),c=world.config;
    if (!t || contract(db,mint) || t.owner.wallet!==wallet || !designated(c,wallet,t.owner.club) || openLoan.get(mint,world.now,world.now,t.owner.reference)) return;
    return {mint,wallet,player:t.owner.player,club:t.owner.club,reference:t.owner.reference,
      genesis:c.genesis,bbMint:c.bbMint,sponsor:c.sponsor,startWeek:world.week+GAME_WEEK_MS,endWeek:world.week+7*GAME_WEEK_MS};
  }
  async function signPromise(p,signature,origin) {
    const playing=p && Object.hasOwn(p,'role');
    if (!p || typeof p!=='object' || typeof signature!=='string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature) ||
        Buffer.from(signature,'base64').toString('base64')!==signature ||
        (playing ? (Object.keys(p).length!==10 || !Number.isSafeInteger(p.validUntil) || !['regular','rotation'].includes(p.role)) :
          (Object.keys(p).length!==11 || !Number.isSafeInteger(p.startWeek) || !Number.isSafeInteger(p.endWeek))))
      throw new LoanError(playing?'Submit the exact signed playing-time promise.':'Submit the exact signed development promise.',400);
    function check(world) {
      const t=world.titles.get(p.mint);
      if (!t || t.owner.reference!==p.reference || t.owner.wallet!==p.wallet || !designated(world.config,p.wallet,t.owner.club))
        throw new LoanError('Only the current designated title holder may sign this promise.',403);
      const saved=promises.find(p.mint,p.reference);
      if (saved && saved.origin===origin && saved.signature===signature &&
          Object.entries(JSON.parse(saved.terms)).every(([k,v])=>p[k]===v)) return saved.id;
      if (saved) throw new LoanError('This title already has a signed pilot promise.');
      const expected=offer(world,p.wallet,p.mint);
      if (playing && expected) {
        expected.validUntil=expected.startWeek;
        delete expected.startWeek;delete expected.endWeek;
      }
      if (!expected || !Object.entries(expected).every(([k,v])=>p[k]===v) ||
          (!playing && !technicalSkills(squad.get(t.owner.player).position).includes(p.skill)))
        throw new LoanError('The promise terms, game week or loan status changed. Reopen the report.');
    }
    let verified=false;
    try {verified=ed25519.verify(Buffer.from(signature,'base64'),Buffer.from(rolePromiseMessage(origin,p)),
      new PublicKey(p.wallet).toBytes(),{zip215:false});} catch { /* Invalid terms or wallet. */ }
    if (!verified) throw new LoanError('Sign the exact promise with the title holder wallet.',403);
    const existing=check(snapshot());
    if (existing) return {id:existing};
    if (!rpc) throw new LoanError('Finalized title verification is unavailable.',503);
    const title=await verifiedLoanTitle(db,rpc,loadConfig(),p.player);
    if (title.reference!==p.reference || title.wallet!==p.wallet || title.mint!==p.mint) throw new LoanError('Title evidence changed.');
    return transaction('IMMEDIATE',()=>{
      const world=snapshot();
      return {id:check(world) ?? promises.save(p,origin,signature,world.now,title.checkedSlot)};
    });
  }
  function sessions(world) {
    return db.prepare('SELECT * FROM focused_sessions WHERE week=? ORDER BY createdAt,rowid').all(world.week)
      .map(row=>({...row,status:row.status==='reserved' && !row.id.startsWith('weekly:') && !valid(row,world)?'released':row.status}));
  }
  const counts=row=>row.status==='completed' || row.status==='reserved';
  function releaseInvalid(world) {
    const pending=db.prepare("SELECT * FROM focused_sessions WHERE status='reserved' AND id NOT LIKE 'weekly:%'").all();
    const release=db.prepare("UPDATE focused_sessions SET status='released' WHERE id=?");
    for (const row of pending) if (!valid(row,world)) release.run(row.id);
  }
  function report(wallet,world) {
    const rows=sessions(world),players=[];
    const mapped=world.config.wallets?.[wallet];
    const club=mapped && designated(world.config,wallet,mapped)?mapped:null;
    if (club) for (const [mint,title] of world.titles) {
      const parent=title.owner.wallet===wallet && title.owner.club===club;
      const borrower=title.terms?.borrowerWallet===wallet && title.terms.borrower===club;
      if (!parent && !borrower) continue;
      const player=title.owner.player, ownRows=rows.filter(row=>row.mint===mint);
      const controlling=title.wallet===wallet && title.club===club;
      let work;
      if (title.term && title.term.startAt<=world.now &&
          ((parent && title.terms.ownerWallet===wallet && title.terms.ownershipReference===title.owner.reference) || (borrower && controlling))) {
        const fixtures=loanPlay.all(player,mint,title.terms.borrower,title.term.id)
          .map(({kickoffAt,playedMs})=>({kickoffAt,playedMs}));
        const training=loanSessions.all(title.authority,mint,player,title.terms.borrower)
          .map(({week,skill,sessions})=>({week,skill,sessions}));
        work={fixtures,unusedBench:unusedBench.get(title.term.id,mint,title.terms.borrower).n,
          appearances:fixtures.length,playedMs:fixtures.reduce((sum,f)=>sum+f.playedMs,0),
          training,sessions:training.reduce((n,r)=>n+r.sessions,0),trainingWeeks:new Set(training.map(r=>r.week)).size};
      }
      const original=parent && promises.find(mint,title.owner.reference);
      const commitment=title.terms?.playingTimePromise ?? title.terms?.developmentPromise;
      const linked=work && commitment && promises.find(mint,title.terms.ownershipReference);
      const signed=original || (linked && linked.id===commitment && linked);
      const progress=signed && promises.progress(signed,world.now);
      const draft=parent && !signed && offer(world,wallet,mint);
      players.push({mint,player,name:squad.get(player).name,skills:technicalSkills(squad.get(player).position),
        ...(progress && (progress.role ? {playingTimePromise:progress} : {developmentPromise:progress})),...(draft && {promiseOffer:draft}),
        controller:title.club,canBook:controlling,authority:title.authority,
        ...((parent || controlling) && {experience:experience.week(mint,world.week)}),
        loan:title.term && {borrower:title.terms.borrower,startAt:title.term.startAt,endAt:title.term.endAt,...(work && {work})},
        available:playerLimit-ownRows.filter(counts).length,
        sessions:ownRows.filter(row=>row.mint===mint && (row.wallet===wallet || (row.status==='completed' && (parent || controlling))))
          .map(row=>({club:row.club,skill:row.skill,status:row.status,weight:row.weight,
            ...(row.status==='completed' && (parent || controlling) && {result:reportedResult(row)}),
            ...(row.wallet===wallet && row.status==='reserved' && !row.id.startsWith('weekly:') ? {id:row.id} : {})}))});
    }
    return {wallet,club:club ?? null,genesis:world.config.genesis,sponsor:world.config.sponsor,week:world.week,
      contracts:roleReport(db,promises,world.config,club,world.now),
      ...(club && {payments:paidInbox(db,wallet)}),
      available:club ? load.slots(club,world.week) : clubLimit,players};
  }
  function submit(order,signature,origin) {
    if (!order || !['book','cancel'].includes(order.action) || !Number.isSafeInteger(order.week) ||
        !['id','player','mint','wallet','authority','club','skill','genesis','sponsor'].every(k=>typeof order[k]==='string') ||
        Object.keys(order).length!==11 || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(order.id) ||
        !Number.isFinite(new Date(order.week).getTime())) throw new LoanError('Invalid training order.',400);
    const message=trainingOrder(origin,order);
    let verified=false;
    try { verified=typeof signature==='string' && /^[A-Za-z0-9+/]{86}==$/.test(signature) &&
      ed25519.verify(Buffer.from(signature,'base64'),Buffer.from(message),new PublicKey(order.wallet).toBytes(),{zip215:false}); }
    catch { /* Invalid key or signature. */ }
    if (!verified) throw new LoanError('Sign the exact training order with your manager wallet.',403);
    if (!designated(loadConfig(),order.wallet,order.club)) throw new LoanError('This wallet cannot manage training for this club.',403);
    return transaction('IMMEDIATE',()=>{
      const world=snapshot(),title=world.titles.get(order.mint);
      releaseInvalid(world);
      const existing=byId.get(order.id);
      if (existing?.booking===trainingOrder(origin,{...order,action:'book'})) {
        if (order.action==='cancel' && existing.status==='reserved')
          db.prepare("UPDATE focused_sessions SET status='cancelled' WHERE id=?").run(order.id);
        return {status:byId.get(order.id).status};
      }
      if (existing || order.action!=='book') throw new LoanError('Reservation reference does not match this order.');
      if (!title || !valid(order,world) || order.player!==title.owner.player ||
          world.config.genesis!==order.genesis || world.config.sponsor!==order.sponsor)
        throw new LoanError('Training control or game week changed. Reopen the report.',403);
      if (!technicalSkills(squad.get(order.player).position).includes(order.skill)) throw new LoanError('Choose an eligible technical skill.',400);
      const used=sessions(world).filter(counts);
      if (!load.slots(order.club,world.week) || used.filter(row=>row.mint===order.mint).length>=playerLimit)
        throw new LoanError('The weekly training allowance is full.');
      db.prepare(`INSERT INTO focused_sessions VALUES(?,?,?,?,?,?,?,?,?,'reserved',NULL,?)`)
        .run(order.id,order.player,order.mint,order.week,order.club,order.wallet,order.authority,order.skill,message,world.now);
      return {status:'reserved'};
    });
  }
  function finish(id,outcome,result) {
    if(typeof id!=='string'||id.startsWith('weekly:'))throw new LoanError('Scheduled work is settled by the weekly worker.');
    if (!['completed','skipped'].includes(outcome)) throw new LoanError('Choose completed or skipped.');
    if (result!==undefined && outcome!=='completed') throw new LoanError('Only completed training can settle an ability result.');
    return transaction('IMMEDIATE',()=>{
      const row=byId.get(id);
      if (!row) throw new LoanError('Unknown training reservation.',404);
      if (row.status!=='reserved') {
        if (result!==undefined) {
          if (row.status!=='completed') throw new LoanError('Only a newly completed session can settle a development result.');
          development.settle(row,result,row.weight,clock());
        }
        return {status:row.status,weight:row.weight};
      }
      const world=snapshot();
      const status=!valid(row,world)?'released':
        load.absent(row.mint,row.week) || !load.canComplete(row.club,row.week)?'skipped':outcome;
      const weight=status==='completed'?load.weight(row.mint,row.week):null;
      if (result!==undefined) {
        if (status!=='completed') throw new LoanError('Training authority changed before development was settled.');
        development.settle(row,result,weight,world.now);
      }
      db.prepare('UPDATE focused_sessions SET weight=?,status=? WHERE id=?').run(weight,status,id);
      return {status,weight};
    });
  }
  function trainingPool(now){
    const {titles,config}=snapshot(now),pool=[];
    for(const [mint,t] of titles){
      if(!designated(config,t.wallet,t.club))continue;
      const player=squad.get(t.owner.player);
      pool.push({mint,club:t.club,wallet:t.wallet,authority:t.authority,player:player.id,
        name:player.name,position:player.position,attributes:player.attributes,
        lastLoan:db.prepare('SELECT id FROM loan_agreements WHERE mint=? AND confirmedAt IS NOT NULL AND startAt<=? ORDER BY startAt DESC LIMIT 1').get(mint,now)?.id,
        network:[config.genesis,config.bbMint,config.sponsor]});
    }
    return pool;
  }
  return {trainingPool,challenge(wallet,origin) {
    const config=loadConfig(),club=config.wallets?.[wallet];
    return proof.challenge(wallet,origin,Boolean(club && designated(config,wallet,club)),
      db.prepare('SELECT 1 FROM role_contracts LIMIT 1').get()?'contracts':undefined);
  },read(input,origin) {
    const scope=proof.verify(input,origin);
    return transaction('DEFERRED',()=>{
      if (scope!=='contracts' && db.prepare('SELECT 1 FROM role_contracts LIMIT 1').get())
        throw new LoanError('Sign again to include private role terms.',403);
      return report(input.wallet,snapshot());
    });
  },submit,finish,signPromise,availability:input=>transaction('IMMEDIATE',()=>recordAvailability(db,input,clock())),
    rule:input=>transaction('IMMEDIATE',()=>ruleOnEvidence(db,input,clock()))};
}
