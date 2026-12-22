import {randomBytes} from 'node:crypto';
import {day,lock,groups,fixtures,tables,tiers,rewards,payments,rollover,budget} from './league.js';
import {requireClub as check} from './club-names.js';

// One funded pilot per world. SQLite serializes operator transitions with signed sheets.
// The public projection must never include controller hashes, orders or unpublished sheets.
export function leagueDesk(db,clock,admission,starters,treasury,gates,ground){
  db.exec('CREATE TABLE IF NOT EXISTS league_season(singleton INTEGER PRIMARY KEY CHECK(singleton=1),wake INTEGER,doc TEXT NOT NULL)');
  const read=()=>JSON.parse(db.prepare('SELECT doc FROM league_season').get()?.doc??'null');
  const active=s=>s.games??s.qualifiers;
  const exits=s=>s.exits.map(e=>e.club);
  function save(s){
    const times=active(s).filter(g=>g.live && !g.final).map(g=>g.kickoff);
    db.prepare('INSERT OR REPLACE INTO league_season VALUES(1,?,?)').run(times.length?Math.min(...times):null,JSON.stringify(s));
  }
  function reserve(s,g,after){
    return s.reserves.find(d=>d>g.deadline && d>=after &&
      !s.games.some(f=>f.deadline===d && f.sides.some(c=>g.sides.includes(c))));
  }
  function assign(s){
    const now=clock();
    const busy=new Set();
    const remaining=active(s).filter(g=>!g.final).sort((a,b)=>a.deadline-b.deadline);
    for(const g of remaining){
      if(g.live || g.sides.some(c=>busy.has(c))){
        // A later round cannot jump ahead of an unplayed match.
        g.sides.forEach(c=>busy.add(c));continue;
      }
      if(!g.neutral && g.deadline<now+day-lock-60000){
        const next=reserve(s,g,now+day);
        check(next,'Reconcile the missed lineup window.');
        g.previous=g.deadline;g.deadline=next;g.kickoff=next+lock;g.incident='service-delay';
        return assign(s);
      }
      starters.league.assign(g,s);g.live=true;
      if(!g.neutral)gates.lock(g.id,g.sides[0],ground(g.sides[0]),80);
      g.sides.forEach(c=>busy.add(c));
    }
  }
  function start({round,year}){
    const field=db.prepare("SELECT club,starts FROM founder_offers WHERE round=? AND status='accepted' ORDER BY club").all(round);
    check(field.length===80 && Number.isSafeInteger(year) && year>0);
    const starts=field[0].starts,clubs=field.map(e=>e.club);
    check(field.every(e=>e.starts===starts) && clock()<=starts,'Lock all 80 accepted places before preseason.');
    const controls=[];
    for(let i=0;i<80;i+=2)controls.push(...admission.fixture(clubs.slice(i,i+2),starts));
    check(new Set(controls.map(c=>c.group)).size===80);
    const ledger=treasury.ledger('test'),book=ledger.pools.values().next().value?.book;
    for(const club of clubs){
      const pools=[...ledger.pools.values()].filter(p=>p.club===club && p.book===book && p.source!=='sponsor');
      function funds(purpose){return pools.filter(p=>p.purpose===purpose).reduce((n,p)=>n+p.available,0);}
      check(book && funds('appearance')>=144000 && funds('prize')>=36000,'Fund both reward allocations first.');
    }
    const seed=randomBytes(32).toString('hex'),draw=groups(seed,clubs);
    const s={id:round,year,starts,ends:starts+52*day,book,seed,draw,controls,exits:[],
      reserves:[46,47,48,49,50].map(n=>starts+n*day),qualifierReserve:starts+4*day,
      qualifiers:fixtures(round,starts,draw,true)};
    assign(s);save(s);return {seed,draw};
  }
  function run(s){
    const now=clock();
    for(const g of active(s)){
      if(!g.live || g.final || g.kickoff>now)continue;
      const state=starters.league.play(g.id,{id:s.id,exits:s.exits,void:g.void});
      if(!g.neutral)gates.settle(g.id,state.result);
      g.final={kind:state.result.kind,score:state.result.score,eligible:state.leagueEligible};
      g.live=false;
    }
    if(!s.games && s.qualifiers.every(g=>g.final)){
      s.fields=tiers(s.draw,s.qualifiers);
      s.games=fixtures(s.id,s.starts,s.fields,false);
    }else if(!s.games || s.published)assign(s);
    save(s);
  }
  function postpone(s,cmd){
    const games=active(s),g=games.find(f=>f.id===cmd.fixture);
    check(g?.live && !g.final && clock()<g.kickoff && typeof cmd.incident==='string' && /^[a-z0-9-]{1,64}$/.test(cmd.incident));
    if(cmd.action==='void'){
      check(!g.neutral && g.deadline===s.reserves.at(-1) && !g.void && clock()>=g.deadline);
      g.void=cmd.incident;save(s);return;
    }
    check(clock()<g.deadline);
    const changes=g.neutral?games.filter(f=>f.round===g.round):[g];
    const deadline=g.neutral?s.qualifierReserve:reserve(s,g,clock()+day);
    check(deadline && deadline>g.deadline && deadline>=clock()+day);
    for(const f of changes){
      check(f.live && !f.final);
      starters.league.release(f);
      f.incident=cmd.incident;f.previous=f.deadline;
      f.live=false;f.deadline=deadline;f.kickoff=deadline+lock;
    }
    assign(s);save(s);
  }
  function participating(club){
    const s=read();
    return !s || !exits(s).includes(club);
  }
  function exit(club,kind){
    const s=read();
    if(!s || s.closed || !s.draw.flat().includes(club))return;
    check(!exits(s).includes(club) && clock()<s.ends);
    s.exits.push({club,kind,at:clock()});save(s);
  }
  function account(s,finish){
    const reports=s.fields.map((ids,i)=>rewards(s.id,i,ids,s.games.filter(g=>g.division===i),exits(s),finish));
    const items=reports.flatMap(r=>r.items);
    const result=payments(items,treasury.ledger('test'),s.book);
    return {...result,reports,earned:reports.reduce((n,r)=>n+r.earned,0)};
  }
  function holds(s){
    const groups=new Map(),blocked=new Set();
    for(const c of s.controls){
      const r=db.prepare("SELECT state,dispute,controller FROM founder_entries WHERE club=?").get(c.club);
      const doc=JSON.parse(db.prepare('SELECT doc FROM office_clubs WHERE id=?').get(c.club).doc);
      if(r.state!=='ranked' || r.dispute || doc.pending || admission.control(c.club)!==c.group)blocked.add(c.club);
      if(groups.has(r.controller)){
        blocked.add(c.club);blocked.add(groups.get(r.controller));
      }
      groups.set(r.controller,c.club);
    }
    return blocked;
  }
  function settle(s,close){
    if(s.closed)return s.closed;
    check(s.published);
    const blocked=holds(s);
    const finish=clock()>=s.ends && s.games.every(g=>g.final);
    const {reports,paid,earned,receipts,jobs,missing}=account(s,finish);
    if(!close){
      const held=new Set(reports.flatMap(r=>r.items).filter(e=>blocked.has(e.club)).map(e=>e.reference));
      return {jobs:jobs.filter(j=>!held.has(j.terms.reference)),blocked:[...blocked],missing,paid,earned,remaining:earned-paid,finish};
    }
    check(!blocked.size,'Reconcile control before closing the season.');
    check(finish && paid===earned && !jobs.length && !missing.length,'Reconcile every finalized receipt before rollover.');
    const sorted=reports.map(r=>r.rows);
    const candidates=db.prepare(`SELECT e.club FROM founder_entries e JOIN office_clubs c ON c.id=e.club
      WHERE e.state='ranked' AND e.ready=1 AND e.dispute IS NULL AND e.started=0
      AND json_extract(c.doc,'$.pending') IS NULL ORDER BY e.rank`).all().map(e=>e.club);
    s.closed={paid,earned,retained:8*budget-earned,receipts,sorted,
      divisions:reports.map(({earned,retained})=>({earned,retained})),moves:rollover(sorted,exits(s),candidates)};
    save(s);return s.closed;
  }
  function operate(cmd){
    const s=read();
    if(cmd.action==='start'){check(!s);return start(cmd);}
    check(s && cmd.round===s.id);
    if(cmd.action==='close')return settle(s,true);
    check(!s.closed);
    switch(cmd.action){
      case 'run':return run(s);
      case 'postpone':case 'void':return postpone(s,cmd);
      case 'recheck':{
        const c=s.controls.find(x=>x.club===cmd.club);
        check(c && holds(s).has(c.club));
        c.group=admission.control(c.club);
        check(!holds(s).has(c.club),'Complete founder review first.');
        save(s);return;
      }
      case 'disband':check(s.draw.flat().includes(cmd.club));return exit(cmd.club,'disbanded');
      case 'recruit':{
        check(s.fields && !s.recruit && clock()+3*day<=s.games[0].deadline);
        const entries=s.fields.flatMap((ids,i)=>ids.filter(c=>!exits(s).includes(c)).map(club=>({club,tier:i%2?'lower':'upper'})));
        const result=starters.league.open({entries,year:s.year,id:s.id,seed:randomBytes(32).toString('hex'),commit:cmd.commit});
        s.recruit=true;save(s);return result;
      }
      case 'publish':{
        check(s.recruit && !s.published && clock()+day<=s.games[0].deadline);
        const result=starters.league.publish({id:s.id,secret:cmd.secret});
        s.published=true;assign(s);save(s);return result;
      }
      case 'payments':return settle(s,false);
      default:check(false);
    }
  }
  function admin(cmd){
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=operate(cmd);db.exec('COMMIT');return result;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  function due(){
    const row=db.prepare("SELECT json_extract(doc,'$.id') id FROM league_season WHERE wake<=?").get(clock());
    if(row)admin({action:'run',round:row.id});
  }
  function view(){
    const s=read();
    if(!s)return null;
    const {id,starts,ends,draw,seed,reserves,qualifierReserve,fields,qualifiers,games,closed}=s;
    const result={id,starts,ends,draw,seed,reserves,qualifierReserve,fields,qualifiers,games,
      groups:tables(draw,qualifiers),exits:s.exits};
    if(closed)return {...result,...closed,closed:true};
    if(!games)return result;
    const {reports,receipts,earned,paid}=account(s,clock()>=ends && games.every(g=>g.final));
    return {...result,sorted:reports.map(r=>r.rows),receipts,earned,paid};
  }
  return {admin,due,exit,view,participating};
}
