import {clubs} from './football.js';
import {GAME_WEEK_MS as week} from './world-clock.js';
import {requireClub as check} from './club-names.js';

// #282–285. Separate, non-withdrawable trial credits. No token authority.
const players=new Map(clubs.flatMap(c=>c.squad.map(p=>[p.id,p])));
const opening=1000;
const prices=[100,250,500];
const limit=3;
const rate=10;
const retirement=`SELECT p.player,p.mint,y.year,y.service,l.club
  FROM career_year_ends y JOIN sporting_players p USING(mint)
  JOIN office_payroll_links l ON l.payroll=json_extract(y.service,'$.club')
  WHERE y.retired=1 AND p.player=?`;

// Operator-only record of the fictional player's decision, never an office action.
export function coachConsent(db,player,allow){
  db.exec('BEGIN IMMEDIATE');
  try{
    const row=db.prepare(retirement).get(player);
    check(players.has(player) && row && typeof allow==='boolean','A linked final club and verified retirement are required.');
    check(!db.prepare('SELECT 1 FROM coach_rights WHERE player=?').get(player),'Already appointed.');
    if(allow)db.prepare('INSERT OR IGNORE INTO coach_consent VALUES(?,?,?,?,hex(randomblob(16)))').run(player,row.mint,row.year,row.club);
    else db.prepare('DELETE FROM coach_consent WHERE player=?').run(player);
    db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
}

export function coachMarket(db,club,epoch){
  db.exec(`CREATE TABLE IF NOT EXISTS coach_consent(player TEXT PRIMARY KEY,mint TEXT UNIQUE,year INTEGER,club TEXT,decision TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS coach_rights(player TEXT PRIMARY KEY,mint TEXT UNIQUE,origin TEXT,year INTEGER,
      service TEXT,holder TEXT,revision INTEGER,asking INTEGER) STRICT;
    CREATE TABLE IF NOT EXISTS coach_slots(id INTEGER PRIMARY KEY,player TEXT,host TEXT,start INTEGER,end INTEGER,
      fee INTEGER,customer TEXT,state TEXT,reader TEXT,epoch INTEGER,report TEXT) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS exclusive_coach ON coach_slots(player,start)
      WHERE state IN ('listed','held','delivered');
    CREATE TABLE IF NOT EXISTS coach_journal(id INTEGER PRIMARY KEY,at INTEGER,player TEXT,kind TEXT,
      source TEXT,destination TEXT,amount INTEGER CHECK(amount>=0),slot INTEGER) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS coach_event ON coach_journal(slot,kind) WHERE slot IS NOT NULL;`);
  const one=(q,...args)=>db.prepare(q).get(...args);
  const all=(q,...args)=>db.prepare(q).all(...args);
  const run=(q,...args)=>db.prepare(q).run(...args);
  const balance=id=>opening+one(`SELECT coalesce(sum(CASE WHEN destination=? THEN amount ELSE -amount END),0) n
    FROM coach_journal WHERE destination=? OR source=?`,id,id,id).n;
  function move(at,player,kind,from,to,amount,slot=null){
    check(Number.isSafeInteger(amount) && amount>=0 && from!==to);
    if(from!=='hold')check(balance(from)>=amount,'Insufficient trial BB.');
    run('INSERT INTO coach_journal VALUES(NULL,?,?,?,?,?,?,?)',at,player,kind,from,to,amount,slot);
  }
  const bump=player=>run('UPDATE coach_rights SET revision=revision+1 WHERE player=?',player);
  function close(s,state,now){
    if(s.state==='held' && s.fee)move(now,s.player,'refund','hold',s.customer,s.fee,s.id);
    run('UPDATE coach_slots SET state=?,report=NULL,reader=NULL WHERE id=?',state,s.id);
    bump(s.player);
  }
  function expire(now){
    for(const s of all("SELECT * FROM coach_slots WHERE state IN ('held','listed','delivered') AND end<=?",now))
      close(s,'expired',now);
  }
  function freeze(id,now){
    run('UPDATE coach_rights SET asking=NULL,revision=revision+1 WHERE holder=?',id);
    for(const s of all("SELECT * FROM coach_slots WHERE host=? AND state='listed'",id))close(s,'withdrawn',now);
  }
  function rotate(id){
    run('UPDATE coach_slots SET report=NULL,reader=NULL WHERE customer=?',id);
  }
  function view(c,now,cash,active){
    const id=c.id,available=balance(id);
    const start=one('SELECT start_at FROM world_clock WHERE id=1')?.start_at??0;
    const current=start+Math.floor((now-start)/week)*week;
    const cards=[];
    const rights=all('SELECT * FROM coach_rights ORDER BY player');
    const owned=rights.filter(r=>r.holder===id).length;
    const allowed=active && now>=start && !cash.pending && !cash.arrears && cash.status==='eligible';
    const slots=all("SELECT * FROM coach_slots WHERE state IN ('listed','held','delivered')");
    function card(r){
      const {name,position}=players.get(r.player);
      const service=JSON.parse(r.service);
      const item={player:r.player,name,position,year:r.year,origin:club(r.origin).name,
        appearances:service.appearances??0,years:service.years??0,holder:club(r.holder).name,
        mine:r.holder===id,actions:[],appointments:[]};
      const offer=(operation,price=0,at=current)=>item.actions.push({operation,coach:r.player,name,
        version:String(r.revision),holder:r.holder,start:String(at),end:String(at+week),
        price:String(price),commission:String(['list','rent','deliver'].includes(operation)?price*rate/100:0)});
      return {item,offer};
    }
    for(const consent of all('SELECT * FROM coach_consent WHERE club=?',id)){
      if(rights.some(r=>r.player===consent.player))continue;
      const row=one(retirement,consent.player);
      if(row?.club!==id || row.mint!==consent.mint || row.year!==consent.year)continue;
      const {item,offer}=card({...row,origin:id,holder:id,revision:consent.decision});
      item.candidate=true;
      offer('appoint');cards.push(item);
    }
    for(const r of rights){
      const mine=r.holder===id;
      const live=slots.filter(s=>s.player===r.player);
      const frozen=club(r.holder).pending;
      if(!mine && !r.asking && !live.some(s=>s.state==='listed'||s.customer===id))continue;
      const {item,offer}=card(r);
      if(r.asking){
        item.asking=r.asking;
        if(mine)offer('withdraw',r.asking);
        else if(!frozen && allowed && owned<limit && available>=r.asking)offer('buy',r.asking);
      }else if(mine){
        if(!live.length)for(const price of prices)offer('sell',price);
        for(const at of [current,current+week]){
          if(now<start || live.some(s=>s.start<at+week && s.end>at))continue;
          if(active)offer('assign',0,at);
          for(const price of prices)offer('list',price,at);
        }
      }
      for(const s of live){
        const customer=s.customer===id;
        if(!mine && !customer && s.state!=='listed')continue;
        const row={start:s.start,end:s.end,state:s.state,fee:s.fee,customer};
        if(s.state==='listed'){
          if(mine)offer('unlist',s.fee,s.start);
          else if(!frozen && allowed && available>=s.fee)offer('rent',s.fee,s.start);
        }else if(customer && s.state==='held'){
          offer('cancel',s.fee,s.start);
          if(now>=s.start && active && !frozen)offer('deliver',s.fee,s.start);
        }else if(customer && s.reader===c.owner && s.epoch===epoch(c.owner))row.report=s.report;
        item.appointments.push(row);
      }
      cards.push(item);
    }
    const receipts=all(`SELECT at,player,kind,CASE WHEN source=? THEN -amount ELSE amount END AS change
      FROM coach_journal WHERE source=? OR destination=? ORDER BY id DESC LIMIT 20`,id,id,id);
    const counts=new Map();
    for(const r of rights)counts.set(r.holder,(counts.get(r.holder)??0)+1);
    const largest=Math.max(0,...counts.values());
    const totals=one(`SELECT coalesce(sum(CASE WHEN kind='income' THEN amount END),0) income,
      coalesce(sum(CASE WHEN kind='platform' THEN amount END),0) platform,
      coalesce(sum(CASE WHEN kind='refund' THEN amount END),0) refunds,
      coalesce(sum(CASE WHEN kind='reserve' THEN amount END),0) reserved FROM coach_journal`);
    const held=slots.filter(s=>s.state==='held').reduce((n,s)=>n+s.fee,0);
    check(totals.reserved===totals.income+totals.platform+totals.refunds+held,'Coach ledger requires reconciliation.');
    return {available,owned,limit,cards,receipts,held:slots.filter(s=>s.customer===id&&s.state==='held').reduce((n,s)=>n+s.fee,0),
      economy:{...totals,held,supply:rights.length,largest}};
  }

  // Rebuild the exact quote under clubOffice's BEGIN IMMEDIATE write lock.
  function act(c,now,cash,squad,p){
    const desk=view(c,now,cash,squad.active);
    const card=desk.cards.find(row=>row.player===p.coach);
    check(card?.actions.some(a=>Object.entries(a).every(([key,value])=>p[key]===value)),
      'Coach terms changed or unavailable. Refresh the club office.');
    const {coach,operation,holder}=p,price=Number(p.price),at=Number(p.start);
    if(operation==='appoint'){
      const row=one(retirement,coach);
      run('INSERT INTO coach_rights VALUES(?,?,?,?,?,?,1,NULL)',coach,row.mint,c.id,row.year,row.service,c.id);
      return;
    }
    if(operation==='sell'||operation==='withdraw'){
      run('UPDATE coach_rights SET asking=? WHERE player=?',operation==='sell'?price:null,coach);
    }else if(operation==='buy'){
      move(now,coach,'sale',c.id,holder,price);
      run('UPDATE coach_rights SET asking=NULL,holder=? WHERE player=?',c.id,coach);
    }else if(operation==='assign'||operation==='list'){
      const own=operation==='assign';
      run('INSERT INTO coach_slots VALUES(NULL,?,?,?,?,?,?,?,NULL,NULL,NULL)',coach,c.id,at,at+week,price,
        own?c.id:null,own?'held':'listed');
    }else{
      const s=one("SELECT * FROM coach_slots WHERE player=? AND start=? AND state IN ('listed','held')",coach,at);
      check(s);
      if(operation==='rent'){
        move(now,coach,'reserve',c.id,'hold',price,s.id);
        run("UPDATE coach_slots SET customer=?,state='held' WHERE id=?",c.id,s.id);
      }else if(operation==='deliver'){
        const eligible=squad.players.filter(x=>x.position===card.position && !x.unavailable);
        check(eligible.length,'No eligible player in this position. Cancel to release the fee.');
        const focus={GK:'handling',DF:'tackling',MF:'passing',FW:'finishing'}[card.position];
        const youngest=eligible.sort((a,b)=>a.age-b.age)[0];
        const text=card.name+' · '+eligible.length+' available at '+card.position+'. Review '+focus+' with '+
          youngest.name+', the youngest available option. Check existing sessions and rest before booking.';
        if(price){
          const cut=Number(p.commission);
          move(now,coach,'income','hold',s.host,price-cut,s.id);
          move(now,coach,'platform','hold','platform',cut,s.id);
        }
        run("UPDATE coach_slots SET state='delivered',reader=?,epoch=?,report=? WHERE id=?",
          c.owner,epoch(c.owner),text,s.id);
      }else return close(s,'cancelled',now);
    }
    bump(coach);
  }
  return {view,act,freeze,rotate,expire};
}
