import {appointment,assistantXI,modes} from './coast-assistant.js';
import {assessment,grades} from './scout-view.js';
import {specialistDesk,bookSpecialist,changeStaff,retireOrders,activeScout} from './specialists.js';
import {careerEvidence} from './coach-careers.js';
import {simulationUnits,clubContext,publicProfile,trainingAdvice,readinessView,kickoffState} from './player-development.js';
import {clubReports} from './club-reports.js';
import {recruitment,signDraft,startDraft,resaleExamples} from './coast-recruitment.js';
import {playerMoves} from './player-moves.js';
import {tactics} from './football.js';
import {validPlan} from '../public/club-plan.js';
import {formationSlots,formations} from './match-formations.js';
import {randomBytes,randomInt} from 'node:crypto';
import {PublicKey} from '@solana/web3.js';
import {stock,clubStock,digest,draw,drawWinner,replace,quote} from './starter-stock.js';
import {rateSquad} from './friendly-ratings.js';
import {takerKinds,takerProblem,takers} from './set-piece-takers.js';
import {lineup,allowance,legalXI,matchPlayer,playSheets} from './squad-cover.js';
import {requireClub as check} from './club-names.js';
import {incomingStatus} from './incoming-transfers.js';
import {wageAllocation,starterClaim} from './founder-admission.js';
import {appearanceSides,leagueAppearanceSides} from './appearance-rewards.js';

const day=86400000;
const catalogue=stock();
const players=new Map([...catalogue.squads.flat(),...catalogue.pool].map(p=>[p.id,p]));
const ids=rows=>rows.map(p=>p.id);
const rows=list=>list.map(id=>players.get(id));
const token=s=>typeof s==='string' && /^[a-z0-9-]{1,60}$/.test(s);
const key=s=>typeof s==='string' && new PublicKey(s).toBase58()===s && s!==String(PublicKey.default);

// All owner commands share the signed Club office transaction. Only the operator
// can publish stock, verify absences, open a round or import a finalized delivery.
export function starterDesk(db,clock,admission,treasury,readRoster=team=>team){
  db.exec(`
    CREATE TABLE IF NOT EXISTS starter_teams(club TEXT PRIMARY KEY, doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS coast_intake(id INTEGER PRIMARY KEY CHECK(id=1), season TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS coast_development(player TEXT PRIMARY KEY, ceiling INTEGER NOT NULL CHECK(ceiling BETWEEN 0 AND 1000));
    CREATE TABLE IF NOT EXISTS starter_rounds(id TEXT PRIMARY KEY, doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS starter_games(id TEXT PRIMARY KEY, doc TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS starter_due ON starter_games(json_extract(doc,'$.deadline'))
      WHERE json_extract(doc,'$.result') IS NULL;
    CREATE TABLE IF NOT EXISTS starter_titles(player TEXT PRIMARY KEY,mint TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS starter_receipts(id TEXT PRIMARY KEY,club TEXT,doc TEXT NOT NULL);
  `);
  const one=(q,...args)=>db.prepare(q).get(...args);
  const club=id=>JSON.parse(one('SELECT doc FROM office_clubs WHERE id=?',id)?.doc??'null');
  const read=id=>JSON.parse(one('SELECT doc FROM starter_teams WHERE club=?',id)?.doc??'null');
  const round=id=>id && JSON.parse(one('SELECT doc FROM starter_rounds WHERE id=?',id).doc);
  const game=id=>id && JSON.parse(one('SELECT doc FROM starter_games WHERE id=?',id).doc);
  const title=id=>one('SELECT mint FROM starter_titles WHERE player=?',id)?.mint;
  function save(team){
    if(team.staffOrders)retireOrders(team,clock());
    team.version++;
    db.prepare('INSERT OR REPLACE INTO starter_teams VALUES(?,?)').run(team.id,JSON.stringify(team));
  }
  const reports=clubReports(db);
  const moves=playerMoves(db,{read,save,game,readRoster,clock});
  function staff(t){
    if(!t.assistant)return null;
    const c=club(t.id);
    return c.pending?null:appointment(t,c.owner,one('SELECT epoch FROM office_versions WHERE wallet=?',c.owner)?.epoch??0);
  }
  function scouting(t,assistant=staff(t)){
    const grade=assistant?(assistant.grade??'cheap'):'none';
    if(!t.staffOrders?.length || t.recruitment?.season!==one('SELECT season FROM coast_intake WHERE id=1')?.season)return {grade};
    const c=club(t.id);
    if(c.pending)return {grade};
    const epoch=one('SELECT epoch FROM office_versions WHERE wallet=?',c.owner)?.epoch??0;
    const start=one('SELECT start_at FROM world_clock WHERE id=1')?.start_at??0;
    const scout=activeScout(t,c.owner,epoch,start,clock());
    return scout && grades.indexOf(scout.grade)>=grades.indexOf(grade)?scout:{grade};
  }
  function ensure(id){
    const prior=read(id);
    if(prior)return prior;
    check(club(id));
    const t={id,version:0,roster:clubStock(id),academy:clubStock(id,true),absence:{},usage:{},history:[]};
    const intake=one('SELECT season FROM coast_intake WHERE id=1');
    if(intake){t.recruitment=startDraft(intake.season);t.forecastKey=randomBytes(32).toString('hex');}
    save(t);return t;
  }
  function putGame(g){
    db.prepare('INSERT OR REPLACE INTO starter_games VALUES(?,?)').run(g.id,JSON.stringify(g));
  }
  function used(t,year){
    return t.usage[year]??{normal:0,injury:0};
  }
  function available(t){
    const c=club(t.id);
    const status=admission.recruitment(t.id);
    return c && !c.pending && status && status.group===t.group &&
      incomingStatus(db,t.id,clock()).status==='eligible'?status.left:0;
  }
  function proposed(t,option,out){
    const result=replace(rows(t.held),out,players.get(option));
    const q=quote(result);
    check(q.fee+q.wage<=available(t),'Check funding, controller and wage status.');
    return result;
  }
  function schedule(id,sides,deadline,year,funded=false,league){
    check(token(id) && !one('SELECT 1 FROM starter_games WHERE id=?',id) &&
      Number.isSafeInteger(deadline) && deadline>=clock()+(league?0:day) && deadline<8640000000000000 &&
      Number.isSafeInteger(year) && year>0 && sides.length===2 && sides[0]!==sides[1]);
    const g={id,sides,year,deadline,funded,league,seed:randomBytes(32).toString('hex')};
    for(const side of sides){
      if(side===null)continue;
      const t=ensure(side);
      check(!t.game || game(t.game).result,'Finish the current fixture first.');
      delete t.lockedSheet;
      t.game=id;t.sheet=null;if(!league?.neutral)t.active=true;save(t);
    }
    putGame(g);
  }
  function open(cmd){
    const {id,seed,commit,entries}=cmd;
    check(token(id) && Array.isArray(entries) && entries.length>0 && typeof commit==='string' && /^[a-f0-9]{64}$/.test(commit));
    const order=draw(seed,entries.map(e=>e.club));
    const now=clock(),groups=new Set(),later=!!cmd.later;
    const r={id,seed,commit,order,opens:now,closes:now+2*day,year:cmd.year,later,
      options:ids(catalogue.pool),pairs:entries.map(e=>e.club)};
    check(Number.isSafeInteger(r.year) && r.year>0);
    if(later){
      const prev=round(cmd.later);
      check(prev?.published && prev.year===r.year && !prev.next && now>=prev.approvalUntil);
      // Expire unaccepted offers. An approved trade may already have finalized
      // legs, so keep those titles out of circulation until reconciliation.
      for(const {winner,option} of prev.results){
        const t=read(winner);
        if(!t.bought && !t.approved){
          prev.remaining.push(option);
          t.won=null;t.outcome='offer expired';save(t);
        }
      }
      r.options=prev.remaining.slice();
      check(r.options.length,'No unclaimed stock.');
      prev.next=id;db.prepare('UPDATE starter_rounds SET doc=? WHERE id=?').run(JSON.stringify(prev),prev.id);
    }else check(!one('SELECT 1 FROM starter_rounds'),'Pilot stock already allocated.');
    for(const e of entries){
      const t=ensure(e.club),s=admission.recruitment(e.club);
      check(s && !groups.has(s.group) && !club(t.id).pending && ['upper','lower'].includes(e.tier));
      groups.add(s.group);
      check(!t.bought && !t.approved && (later?t.round===cmd.later && !t.won:!t.round));
      if(!later)t.held=ids(catalogue.squads[order.indexOf(t.id)]);
      t.round=id;t.tier=e.tier;t.group=s.group;t.choice=null;t.won=null;t.outcome=null;
      // A ban affects acquisitions, never placement or use of an existing free squad.
      if(incomingStatus(db,t.id,clock()).status==='eligible')
        check(available(t)>=quote(rows(t.held)).fee+quote(rows(t.held)).wage);
      save(t);
    }
    db.prepare('INSERT INTO starter_rounds VALUES(?,?)').run(id,JSON.stringify(r));
    return r;
  }
  function publish({id,secret}){
    const r=round(id),now=clock();
    check(typeof secret==='string' && secret.length>0 && secret.length<=128 && !r.published && now>=r.closes && digest('reveal',secret)===r.commit,'Draw closed, early or wrong reveal.');
    const seed=digest('lottery',r.seed,secret);
    const teams=r.order.map(read);
    r.results=[];r.remaining??=[];
    for(const option of r.options){
      const contenders=teams.filter(t=>t.choice?.option===option && t.choice.owner===club(t.id).owner &&
        t.choice.cost<=available(t)).map(t=>t.id).sort();
      if(!contenders.length){r.remaining.push(option);continue;}
      const winner=drawWinner(seed,option,contenders);
      const t=teams.find(t=>t.id===winner);
      proposed(t,option,t.out);
      t.won=option;
      r.results.push({option,contenders,winner});
    }
    r.published=now;r.approvalUntil=now+day;r.deadline=r.approvalUntil;r.secret=secret;
    for(const t of teams){
      t.outcome=t.won?'won':t.choice?'original retained':'default';
      // Bids are soft holds only. No treasury instruction exists before purchase approval.
      t.choice=null;save(t);
    }
    db.prepare('UPDATE starter_rounds SET doc=? WHERE id=?').run(JSON.stringify(r),id);
    return r;
  }
  function pack(t){
    const list=t.won?replace(rows(t.held),t.out,players.get(t.won)):rows(t.held);
    return list.map(p=>({...p,mint:title(p.id)}));
  }
  const profiles=roster=>roster.map((p,i)=>({...p,number:i+1,attributes:matchPlayer(p,i).attributes}));
  function friendly(id,fixture){
    moves.requireClear(id);
    const t=ensure(id);
    check(!t.recruitment || t.active,'Use the draft exhibition before signing your team.');
    const {roster,absence}=readRoster(t,clock());
    const contexts=clubContext(profiles(roster),reports.form(id),clock());
    const auto=['selection','both'].includes(staff(t)?.mode);
    const saved=(auto && assistantXI(roster,absence,t.rolePlan??{formation:t.recruitment.shape,tactic:'balanced'},contexts)) || t.rolePlan;
    if(saved && validPlan(profiles(roster),saved,formations,tactics)){
      const {formation,tactic,xi}=saved;
      return {active:true,selection:{formation,tactic,xi},ratings:rateSquad(roster.filter(p=>!absence[p.id])),
        squad:roster.map(matchPlayer).filter(p=>!absence[p.id])};
    }
    const {xi,available}=lineup(roster,absence,[fixture,id]);
    const starters=new Set(ids(xi));
    const players=[...xi,...available.filter(p=>!starters.has(p.id))];
    return {active:!!t.active,squad:players.map(matchPlayer),...(t.active && {ratings:rateSquad(players)})};
  }
  function sheetData(t,g,formation='4-4-2',atKickoff=false){
    const required=formations[formation];
    const neutral=g.league?.neutral;
    const source=t.lockedSheet?.fixture===g.id?{...t,...t.lockedSheet}:t;
    // Players who joined after the signed submission cannot be selected
    // automatically as substitutes on that earlier sheet.
    const snapshot=atKickoff && t.sheet?{...source,roster:source.roster.filter(p=>
      !p.arrival || (t.sheet.arrivals??[]).includes(p.arrival))}:source;
    const {roster,absence}=neutral
      ?{roster:clubStock('qualifier').map((p,i)=>({...p,id:'temp-'+t.id+'-'+i})),absence:{}}
      :readRoster(snapshot,Math.min(g.deadline,clock()));
    const {xi,available:fit}=lineup(roster,absence,[g.id,t.id],required);
    const cover=allowance(roster,absence,used(t,g.year),required);
    const other=g.sides.find(id=>id!==t.id);
    return {fixture:g.id,side:g.sides.indexOf(t.id),neutral,kickoff:g.league?.kickoff,tactics:neutral?Object.keys(tactics):undefined,opponent:other?club(other).name:'Riverside XI (team AI)',deadline:g.deadline,
      xi,fit,cover,receipt:t.sheet?.receipt,result:g.result,computer:!other};
  }
  function editor(t,g){
    const sheet=sheetData(t,g);
    const {fit,neutral}=sheet;
    if(!neutral)sheet.takerKinds=takerKinds;
    sheet.styles=Object.entries(tactics).map(([id,{label,description}])=>({id,label,description}));
    // Only the default shape may request cover at submission. Recheck late absences at kickoff.
    sheet.formations=Object.entries(formations)
      .filter(([id,required])=>id==='4-4-2' || (!neutral && legalXI(fit,required)))
      .map(([id,required])=>({id,slots:formationSlots[id],
        positions:Object.entries(required).flatMap(([pos,n])=>Array(n).fill(pos))}));
    return sheet;
  }
  // Read immutable appearances, not the five-game form window or a saved XI.
  // A focused session counts for the player who actually completed it.
  function observations(id){
    const t=read(id);
    return t?.active?rosterObservations(t,scouting(t).grade):new Map();
  }
  function rosterObservations(t,grade){
    const id=t.id;
    const result=new Map();
    for(const p of t.roster)result.set(p.id,{minutes:0,sessions:0,grade,range:p.range,ability:p.ability});
    for(const {doc} of db.prepare('SELECT doc FROM office_reports WHERE club=?').iterate(id)){
      const match=JSON.parse(doc);
      if(match.ruling)continue;
      for(const p of match.players){
        const row=result.get(p.id);
        if(row && !p.cover && p.minutes>0)row.minutes+=p.minutes;
      }
    }
    // Older league-only stores have no weekly training service.
    if(!one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='training_runs'"))return result;
    for(const row of db.prepare(`SELECT s.mint,count(*) sessions FROM focused_sessions s
      JOIN training_runs r ON r.session=s.id JOIN training_plans p ON p.id=r.plan
      WHERE p.team=? AND s.status='completed' GROUP BY s.mint`).all('office:'+id)){
      const record=result.get(row.mint);
      if(record)record.sessions=row.sessions;
    }
    return result;
  }
  function view(id){
    const t=ensure(id),r=round(t.round),g=game(t.game);
    const proposed=r?pack(t):catalogue.squads[0];
    const {roster,absence}=readRoster(t,clock());
    const players=profiles(roster);
    const contexts=clubContext(players,reports.form(id),clock());
    const lineupIds=new Set(t.rolePlan?.xi??players.slice(0,11).map(p=>p.id));
    for (const p of players) {
      p.profileRatings=publicProfile(p,true);
      p.readiness=readinessView(kickoffState(contexts[p.id].recent,simulationUnits(p.profileRatings),t.rolePlan?.tactic??'balanced',lineupIds));
      p.trainingAdvice=trainingAdvice(p,p.profileRatings);
    }
    const assistant=staff(t);
    const info=scouting(t,assistant);
    if(t.active){
      const evidence=rosterObservations(t,info.grade);
      for(const p of players){
        const row=evidence.get(p.id);
        p.assessment=assessment(p,row?.grade,row?.minutes,row?.sessions);
      }
    }
    const reasons=[];
    const recommendation=t.active && ['selection','both'].includes(assistant?.mode) &&
      assistantXI(roster,absence,t.rolePlan??{formation:t.recruitment.shape,tactic:'balanced'},contexts,reasons);
    if(t.recruitment && info.grade==='none')for(const player of players)delete player.range;
    for(const player of players)if(player.kind==='coast-grant')player.resale=resaleExamples(player.grantClaimBB);
    const rolePlan=t.rolePlan && validPlan(players,t.rolePlan,formations,tactics)?t.rolePlan:null;
    const data={version:String(t.version),active:!!t.active,players,academy:t.academy,
      ...(recommendation && validPlan(players,recommendation,formations,tactics) &&
        {suggestedXI:{...recommendation,reasons}}),
      ...(info.end && {scoutContract:info}),
      ...(t.recruitment && {assistant:assistant?.mode??'off',scoutGrade:info.grade,recruitment:t.recruitment.receipt??{pending:true,badge:t.recruitment.badge,season:t.recruitment.season}}),
      rolePlan,planStale:!!t.revisitPlan || (!!t.rolePlan && !rolePlan),
      incoming:incomingStatus(db,t.id,clock()).status,
      legal:legalXI(t.roster),projected:legalXI(t.roster.filter(p=>!t.retiring?.includes(p.id))),
      free:digest('free',id,ids(t.roster)),sheet:g?editor(t,g):null,history:t.history,
      offer:proposed,quote:quote(proposed),pool:r?rows(r.options):catalogue.pool};
    if(r){
      if(!r.published)data.pool=data.pool.map(option=>({...option,terms:Object.fromEntries(
        proposed.filter(x=>x.position===option.position).map(x=>{
          const q=quote(replace(proposed,x.id,option));
          return [x.id,{...q,hash:digest(r.id,t.id,x.id,option,q)}];
        }))}));
      data.draw={...r,tier:t.tier,choice:t.choice?.option,hold:t.choice?.cost??0,outcome:t.outcome,
        bought:!!t.bought,approved:!!t.approved,recheck:!!t.approved?.recheck,available:available(t),
        eligibility:data.incoming,
        settlement:t.approved?deliveries(t,proposed):undefined,
        selectedOut:t.choice?t.out:undefined,
        fundedFixture:!!(g?.funded && !g.result),
        ready:proposed.every(p=>!!p.mint),orderHash:digest(r.id,id,proposed)};
    }
    return data;
  }
  function specialists(id,owner,epoch,now,players,cash){
    const t=read(id);
    if(!t?.active || !t.recruitment?.receipt ||
      t.recruitment.season!==one('SELECT season FROM coast_intake WHERE id=1')?.season)return;
    const start=one('SELECT start_at FROM world_clock WHERE id=1')?.start_at??0;
    // The simulated weekly income is separate from wages, grants and the treasury.
    const blocked=cash.pending || cash.arrears || cash.status!=='eligible' ||
      (cash.expires!==undefined && cash.reason);
    const first=t.staffOrders?.find(o=>o.owner===owner && o.epoch===epoch);
    const evidence=first && careerEvidence(db,id,owner,epoch,first.at,now);
    return specialistDesk(t,owner,epoch,start,now,players,reports.form(id),{arrears:blocked?1:0},evidence);
  }
  function sign(c,action,p,owner,proof,cash){
    const t=ensure(c.id),r=round(t.round),now=clock();
    if(action!=='squadStaffChange'||p.operation!=='cancel')moves.requireClear(t.id);
    check(p.version===String(t.version) && !c.pending,'Refresh your squad before signing.');
    if(['squadSpecialist','squadStaffCap','squadStaffChange'].includes(action)){
      check(owner && proof && t.active);
      const epoch=proof.order.epoch;
      const players=view(t.id).players;
      const run=action==='squadSpecialist'?bookSpecialist:changeStaff;
      run(t,specialists(t.id,c.owner,epoch,now,players,cash),p,c.owner,epoch,now,players,reports.form(t.id),proof);
      save(t);return;
    }
    if(action==='squadAssistant'){
      check(owner && proof && modes.includes(p.mode) && t.recruitment && p.season===t.recruitment.season &&
        p.season===one('SELECT season FROM coast_intake WHERE id=1')?.season,'Check the assistant appointment.');
      if(p.mode==='off')delete t.assistant;
      else t.assistant={owner:c.owner,epoch:proof.order.epoch,season:p.season,mode:p.mode,grade:staff(t)?.grade??'cheap',proof};
      save(t);return;
    }
    if(action==='squadDraft'){
      check(owner && t.recruitment && t.recruitment.season===one('SELECT season FROM coast_intake WHERE id=1')?.season);
      signDraft(t,p,now);
      // Draw once inside the signed transaction. Never expose the actual
      // development limit in profiles, terms, match sheets or public memos.
      const insert=db.prepare('INSERT INTO coast_development VALUES(?,?)');
      for(const player of t.roster)insert.run(player.id,randomInt(player.range[0],player.range[1]+1));
      save(t);return;
    }
    check(!t.recruitment || t.active,'Recruit and sign your squad first.');
    if(action==='squadPlan'){
      const plan={formation:p.formation,tactic:p.tactic,xi:p.xi.split(','),promises:p.promises};
      check(t.active && validPlan(profiles(readRoster(t,now).roster),plan,formations,tactics),
        'Review the current squad, positions and role capacity.');
      delete t.revisitPlan;
      t.rolePlan={...plan,savedAt:now};
      save(t);return;
    }
    if(action==='squadFree'){
      check(owner && !t.active && (!t.game || !game(t.game).league) && p.offer===digest('free',t.id,ids(t.roster)));
      if(r){t.active=true;save(t);return;}
      schedule('cup-'+digest(t.id).slice(0,32),[t.id,null],now+2*day,1);
      return;
    }
    if(action==='squadPromote'){
      check(owner && t.academy.length && (!t.game || game(t.game).result || game(t.game).deadline>now));
      const player=t.academy.find(x=>x.id===p.player);
      check(player && t.roster.length<30);
      t.academy=t.academy.filter(x=>x!==player);
      t.roster.push(player);save(t);return;
    }
    if(action==='squadSheet' || action==='qualifierSheet' || action==='squadTactics'){
      const g=game(t.game);
      check(g && p.fixture===g.id && now<g.deadline && !g.result,'Lineup deadline passed.');
      check(g.league?.neutral?action==='qualifierSheet':action!=='qualifierSheet');
      if(action!=='squadSheet')check(Object.hasOwn(tactics,p.tactic));
      const formation=action==='squadTactics'?p.formation:'4-4-2';
      check(Object.hasOwn(formations,formation));
      const {xi,fit,cover}=sheetData(t,g,formation);
      check(formation==='4-4-2' || !cover.need,'Choose a formation your available players can fill.');
      const chosen=p.xi.split(',');
      check(chosen.length===11 && new Set(chosen).size===11);
      const pool=[...fit,...xi.filter(x=>x.kind==='stand-in')];
      check(chosen.every((id,i)=>pool.find(x=>x.id===id)?.position===xi[i].position));
      const receipt={fixture:g.id,receivedAt:now,deadline:g.deadline,xi:chosen,number:digest(t.id,g.id,now,t.version,chosen,p.tactic??'balanced')};
      if(action!=='squadSheet')receipt.tactic=p.tactic;
      if(action==='squadTactics'){
        receipt.formation=formation;
        receipt.number=digest('competitive-sheet',receipt.number,formation);
        if(Object.hasOwn(p,'setPieces')){
          const starters=fit.filter(x=>chosen.includes(x.id));
          const problem=takerProblem(p.setPieces,starters);
          check(!problem,problem);
          const choices=takers(p.setPieces,starters);
          check(Object.keys(choices).length>0);
          receipt.setPieces=choices;
          receipt.number=digest('competitive-takers-v1',receipt.number,choices);
        }
      }
      t.sheet={receipt,arrivals:t.roster.filter(p=>p.arrival).map(p=>p.arrival)};
      db.prepare('INSERT INTO starter_receipts VALUES(?,?,?)').run(receipt.number,t.id,JSON.stringify(receipt));
      save(t);return;
    }
    check(owner && r && p.round===r.id && !t.bought);
    if(t.approved){
      const status=admission.recruitment(t.id),q=quote(pack(t));
      check(action==='squadApprove' && t.approved.recheck && status &&
        p.order===t.approved.order && p.fee===String(q.fee) && p.wages===String(q.wage) &&
        incomingStatus(db,t.id,clock()).status==='eligible');
      t.approved.owner=c.owner;t.group=status.group;t.approved.recheck=false;save(t);return;
    }
    if(action==='squadBid' || action==='squadChoice'){
      check(!r.published && now<r.closes && r.options.includes(p.option),'Recruitment window closed.');
      const next=proposed(t,p.option,p.out),q=quote(next);
      check(p.terms===digest(r.id,t.id,p.out,players.get(p.option),q));
      if(action==='squadChoice'){
        check(p.incoming===players.get(p.option).name && p.outgoing===players.get(p.out).name &&
          p.fee===String(q.fee) && p.wages===String(q.wage) && p.total===String(q.fee+q.wage),
          'Check the players, fees and wages before signing.');
      }
      t.out=p.out;t.choice={option:p.option,cost:q.fee+q.wage,owner:c.owner};
    }else if(action==='squadKeep'){
      check(!r.published && now<r.closes);
      t.choice=null;
    }else{
      check(action==='squadApprove' && r.published && now<r.approvalUntil && (!t.game || game(t.game).result || !game(t.game).funded));
      const team=pack(t),q=quote(team);
      check(team.every(p=>!!p.mint) && p.order===digest(r.id,t.id,team) &&
        p.fee===String(q.fee) && p.wages===String(q.wage) && available(t)>=q.fee+q.wage);
      t.approved={order:p.order,owner:c.owner,year:r.year};
    }
    save(t);
  }

  function order(t){
    const team=pack(t);
    check(t.approved && !t.approved.recheck && !t.bought && t.approved.owner===club(t.id).owner &&
      t.approved.order===digest(t.round,t.id,team) && admission.recruitment(t.id)?.group===t.group &&
      !club(t.id).pending && incomingStatus(db,t.id,clock()).status==='eligible','Recheck ownership and funding.');
    return team;
  }
  function payment(bank,current,player,pool){
    const t=read(current.id),item=order(t).find(p=>p.id===player);
    const account=treasury.ledger('test').pools.get(pool);
    check(item && account?.club===t.id);
    const wage=account.purpose==='founderWage';
    check(wage?account.unit===item.wage:account.purpose==='founderStarter' && account.unit===item.fee);
    return admission.payment(bank,current,pool,wage?{mint:item.mint,year:t.approved.year}:item.mint);
  }
  // The approval screen and the final roster switch must agree on delivery.
  // Never count an accrued obligation, a wrong-year escrow or a payment without its title.
  function deliveries(t,team){
    const ledger=treasury.ledger('test');
    return team.map(item=>{
      if(!item.mint)return {player:item.id,title:false,wage:false};
      const purchase=starterClaim(ledger,t.id,item.mint);
      const title=!!(purchase?.funded===item.fee &&
        ledger.receipts.some(e=>e.signature===purchase.signature && e.delivery===item.mint));
      const wage=ledger.receipts.some(e=>e.club===t.id && e.purpose==='founderWage' && e.amount===item.wage &&
        e.id===wageAllocation(t.id,e.recipient,item.wage,{mint:item.mint,year:t.approved.year}));
      return {player:item.id,title,wage};
    });
  }
  function confirm(t){
    moves.requireClear(t.id);
    const team=order(t);
    const arrivals=t.roster.filter(p=>p.arrival);
    check(team.length+arrivals.length<=30 && arrivals.every(p=>team.every(q=>q.id!==p.id && q.mint!==p.mint)),
      'Reconcile purchased players before replacing the starter squad.');
    check(deliveries(t,team).every(item=>item.title && item.wage),'Wait for finalized title and payroll.');
    // A signed sheet remains valid through its fixture. Finish it before replacing its roster.
    const upcoming=game(t.game);
    const retain=upcoming?.league && !upcoming.result && !t.sheet && upcoming.deadline>=clock()+day;
    check(!upcoming || upcoming.result || retain,'Finish the submitted fixture before switching squads.');
    const r=round(t.round);
    if(t.won){
      let latest=r;
      while(latest.next)latest=round(latest.next);
      latest.remaining??=[];
      latest.remaining.push(t.out);
      if(latest!==r)db.prepare('UPDATE starter_rounds SET doc=? WHERE id=?').run(JSON.stringify(latest),latest.id);
    }
    t.bought=clock();t.active=true;
    t.academy.push(...t.roster.filter(p=>p.kind==='club-bound' && p.id.startsWith('bound-'+t.id+'-y')));
    delete t.rolePlan;
    t.roster=[...team,...arrivals];t.absence=Object.fromEntries(arrivals.filter(p=>t.absence[p.id]).map(p=>[p.id,t.absence[p.id]]));t.sheet=null;if(!retain)t.game=null;t.retiring=[];
    r.deadline=Math.max(r.deadline,clock()+day);
    db.prepare('UPDATE starter_rounds SET doc=? WHERE id=?').run(JSON.stringify(r),r.id);
    save(t);
  }
  function play(id,season){
    // League scheduling normally owns an outer transaction. Keep both sides'
    // reports and kickoff snapshots atomic even during operator recovery.
    db.exec('SAVEPOINT starter_result');
    try{
      const state=finish(id,season);
      db.exec('RELEASE starter_result');
      return state;
    }catch(e){
      db.exec('ROLLBACK TO starter_result; RELEASE starter_result');
      throw e;
    }
  }
  function finish(id,season){
    const g=game(id);
    check(g && clock()>=(g.league?.kickoff??g.deadline) && !g.result && g.league?.season===season?.id);
    if(g.funded){
      const sides=admission.fixture(g.sides,g.deadline);
      check(sides.every((s,i)=>s.group===g.approved[i].group),'Reconcile fixture control first.');
    }
    const cover=[],times=[];
    const sheets=g.sides.map((side,i)=>{
      if(!side){
        const players=clubStock('house');
        return {id:'house',name:'Riverside XI',players,plan:{formation:'4-4-2',tactic:'balanced',xi:ids(players.slice(0,11))}};
      }
      const t=read(side);
      check(t.game===id);
      if(!g.league?.neutral)moves.requireClear(t.id);
      if(!t.sheet || season?.exits.some(e=>e.club===side && e.at<g.deadline))return null;
      const formation=t.sheet.receipt.formation??'4-4-2';
      const {xi,fit,cover:required}=sheetData(t,g,formation,true);
      const selected=t.sheet.receipt.xi;
      const plan=xi.map((p,j)=>fit.find(x=>x.id===selected[j])??p);
      // Preserve still-eligible selections before filling vacancies.
      const taken=new Set(selected.filter(k=>fit.some(p=>p.id===k)));
      for(let j=0;j<11;j++){
        if(taken.has(selected[j]))continue;
        const backup=fit.find(p=>p.position===xi[j].position && !taken.has(p.id));
        if(backup){plan[j]=backup;taken.add(backup.id);}
        else plan[j]=xi.find(p=>p.kind==='stand-in' && p.position===xi[j].position && !taken.has(p.id));
        taken.add(plan[j].id);
      }
      times[i]=t.sheet.receipt.receivedAt;
      cover[i]=required;
      const counter=used(t,g.year);
      if((g.funded || (season && !g.league.neutral && !season.void)) && cover[i].charge)counter[cover[i].charge]++;
      t.usage[g.year]=counter;save(t);
      // Recheck after late absences. A replacement never inherits a signed duty.
      const setPieces=takers(t.sheet.receipt.setPieces,plan);
      return {id:side,name:club(side).name,players:[...plan,...fit.filter(p=>!taken.has(p.id)).slice(0,7)],
        plan:{formation,tactic:t.sheet.receipt.tactic??'balanced',xi:ids(plan),
          ...(Object.keys(setPieces).length && {setPieces})}};
    });
    let reported=false;
    const kind=g.sides[1]?'league':'cup';
    const record=(teams,played)=>{
      // Neutral qualifiers use temporary squads, never registered appearances.
      if(!g.league?.neutral)reported=reports.record(id,kind,g.league?.kickoff??g.deadline,
        teams,sheets.map(s=>s.plan),played,g.sides);
    };
    const result=season?.void?{kind:'no-contest',score:null}:sheets.every(Boolean)?playSheets(sheets,g.seed,record):
      sheets.some(Boolean)?{kind:'forfeit',score:sheets[0]?[3,0]:[0,3]}:{kind:'double-forfeit',score:null};
    const state={schedule:{deadlineAt:g.deadline,kickoffAt:g.league?.kickoff??g.deadline,starter:true},computerAway:!g.sides[1],result,
      plans:sheets.map(s=>s?.plan??null),receivedAt:times,kickoffCover:cover};
    if(g.funded)state.budgetApproval={fixture:id,sides:g.approved,book:g.book};
    const eligible=season
      ? (g.league.neutral?[]:leagueAppearanceSides(state,season.void))
      : (g.funded?appearanceSides(state):[]);
    if(season)state.leagueEligible=eligible;
    g.state=state;g.result=result;
    for(const [i,side] of g.sides.entries()){
      if(!side)continue;
      const t=read(side);
      const opponent=g.sides[1-i];
      t.history.push({fixture:id,result,...(reported && {report:kind}),side:i,kickoff:state.schedule.kickoffAt,neutral:!!g.league?.neutral,computer:!opponent,
        opponent:opponent?club(opponent).name:'Riverside XI',plan:state.plans[i],receipt:t.sheet?.receipt,
        completion:!season?.void && eligible.includes(i),cover:cover[i]});
      save(t);
    }
    putGame(g);return state;
  }
  function admin(cmd){
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=operate(cmd);db.exec('COMMIT');return result;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function operate(cmd){
    if(['schedule','open','publish'].includes(cmd.action) &&
      db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='league_season'").get() &&
      db.prepare('SELECT 1 FROM league_season').get())check(false,'Use the published league calendar.');
    switch(cmd.action){
      case 'open':return open(cmd);
      case 'publish':return publish(cmd);
      case 'catalogue':{
        for(const [player,mint] of Object.entries(cmd.titles)){
          check(players.has(player) && key(mint));
          db.prepare('INSERT INTO starter_titles VALUES(?,?)').run(player,mint);
        }
        return;
      }
      case 'schedule':{
        const {id,sides,year,deadline,pools}=cmd;
        check(Array.isArray(sides) && sides.every(s=>club(s)) && Array.isArray(pools) && pools.length===2);
        const approval=admission.fixture(sides,deadline);
        const ledger=treasury.ledger('test');
        for(const [i,side] of sides.entries()){
          const t=read(side),r=round(t.round),pool=ledger.pools.get(pools[i]);
          check(r?.published && year===r.year && deadline>=r.deadline);
          check(pool?.club===side && pool.purpose==='appearance' && pool.unit===8000 && pool.available>=8000);
          approval[i].pool=pools[i];
        }
        schedule(id,sides,deadline,year,true);
        putGame({...game(id),approved:approval,book:ledger.pools.get(pools[0]).book});return;
      }
      case 'play':return play(cmd.id);
      case 'result':return game(cmd.id)?.state;
    }
    const t=ensure(cmd.club);
    if(cmd.action==='confirm')return confirm(t);
    if(cmd.action==='inventory')return view(t.id);
    // Private playtest operator only. A wallet can change duties, never grade.
    if(cmd.action==='scout-grade'){
      check(staff(t) && grades.indexOf(cmd.grade)>0);
      t.assistant.grade=cmd.grade;
      save(t);
      return;
    }
    check(!t.game || game(t.game).result || clock()<game(t.game).deadline);
    moves.requireClear(t.id);
    const list=cmd.players;
    check(Array.isArray(list) && new Set(list).size===list.length && list.every(k=>t.roster.some(p=>p.id===k)));
    if(cmd.action==='retiring')t.retiring=list;
    else if(cmd.action==='retire'){
      t.roster=t.roster.filter(p=>!list.includes(p.id));t.retiring=[];
    }else if(['injury','suspended','fit'].includes(cmd.action)){
      for(const id of list)t.absence[id]=cmd.action==='fit'?null:cmd.action;
    }else check(false);
    save(t);
  }
  function rotate(id){
    const t=read(id);
    if(!t)return;
    t.choice=null;
    delete t.assistant;
    delete t.staffCap;
    retireOrders(t,clock(),true);
    delete t.rolePlan;delete t.revisitPlan;
    // Partly paid titles remain reserved. Only a verified current controller
    // can sign again for the same order after transfer or wallet recovery.
    if(!t.bought && t.approved)t.approved.recheck=true;
    save(t);
  }
  // Rebuild the approved bundle from the current title catalogue. Promotions,
  // skill gains and substitute selections cannot create new resale rights.
  function marketPlayers(id,group,squad){
    const t=read(id);
    const receipts=squad.draw?.settlement;
    if(!group || !t?.active)return [];
    const delivered=t.bought && t.group===group && t.approved?.owner===club(id).owner &&
      !t.approved.recheck && receipts?.length===18 && receipts.every(x=>x.title && x.wage);
    const approved=delivered?pack(t):[];
    const original=delivered && t.approved.order===digest(t.round,t.id,approved);
    return squad.players.filter(p=>p.kind!=='coast-grant' && p.mint && !p.unavailable && !t.retiring?.includes(p.id) &&
      p.mint===p.trainingId && p.kind!=='club-bound' && (p.arrival?moves.acquired(id,p,group):
        original && approved.some(x=>x.id===p.id && x.mint===p.mint && x.name===p.name &&
          x.fee===p.fee && x.wage===p.wage && x.position===p.position)));
  }
  function transferBasis(id,player){
    // marketPlayers has already rechecked the full signed order and all deliveries.
    const t=read(id),current=t.roster.find(p=>p.id===player);
    if(current?.arrival)return moves.basis(id,current);
    const item=pack(t).find(p=>p.id===player),ledger=treasury.ledger('test');
    const {year,order}=t.approved;
    const payment=ledger.receipts.find(e=>e.club===id && e.purpose==='founderWage' && e.amount===item.wage &&
      e.id===wageAllocation(id,e.recipient,item.wage,{mint:item.mint,year}));
    check(payment?.signature && t.bought && item.mint && t.approved.order===digest(t.round,id,pack(t)));
    return {club:id,player,mint:item.mint,year,order,ability:item.ability,escrow:payment.signature};
  }
  function marketTitle(id,player){
    const p=read(id)?.roster.find(p=>p.id===player);
    check(p?.mint && p.kind!=='coast-grant' && p.kind!=='club-bound' && p.mint===title(player),'A verified tradeable title is required.');
    return p.mint;
  }
  function due(){
    const waiting=db.prepare("SELECT id FROM starter_games WHERE json_extract(doc,'$.result') IS NULL AND json_extract(doc,'$.league') IS NULL AND json_extract(doc,'$.deadline')<=?").all(clock());
    let failure;
    for(const {id} of waiting){
      try{admin({action:'play',id});}
      catch(e){if(!game(id).result)failure=e;}
    }
    if(failure)throw failure;
  }
  function assign(g,s){
    if(!g.neutral)for(const side of g.sides){
      if(s.exits.some(e=>e.club===side))continue;
      const t=ensure(side),r=round(t.round);
      check(r?.published && r.year===s.year && r.deadline<=g.deadline,'Complete recruitment and give a full lineup window.');
    }
    schedule(g.id,g.sides,g.deadline,s.year,false,{season:s.id,neutral:g.neutral,kickoff:g.kickoff});
  }
  function release(g){
    check(!game(g.id).result && game(g.id).league);
    for(const id of g.sides){
      const t=read(id);check(t.game===g.id);
      t.game=null;t.sheet=null;save(t);
    }
    db.prepare('DELETE FROM starter_games WHERE id=?').run(g.id);
  }
  return {reports,moves,admin,sign,view,observations,specialists,friendly,ensure,rotate,payment,marketPlayers,marketTitle,transferBasis,due,
    draft:(id,body)=>{const t=ensure(id);return recruitment(t,body,save,scouting(t).grade);},league:{assign,release,play,open,publish}};
}
