import {policies,forecast,growth,wear,repairCost} from '../public/gate-rules.js';
import {totals} from '../public/ground-rules.js';
import {requireClub as check} from './club-names.js';

// All mutations run inside the enclosing office or league transaction. No token ledger access.
export function matchGates(db,venues,clock){
  db.exec(`
    CREATE TABLE IF NOT EXISTS fan_base(
      club TEXT PRIMARY KEY, fans INTEGER NOT NULL DEFAULT 1500, policy TEXT NOT NULL DEFAULT 'Standard',
      condition INTEGER NOT NULL DEFAULT 100, revision INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS match_gates(
      fixture TEXT PRIMARY KEY, club TEXT NOT NULL, snapshot TEXT NOT NULL, held INTEGER NOT NULL,
      paid INTEGER NOT NULL DEFAULT 0, result TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS match_gates_club ON match_gates(club);
    CREATE TABLE IF NOT EXISTS ground_repairs(
      club TEXT NOT NULL, revision INTEGER NOT NULL, at INTEGER NOT NULL,
      reserve INTEGER NOT NULL, credit INTEGER NOT NULL, budget INTEGER NOT NULL,
      PRIMARY KEY(club,revision)
    ) STRICT;
  `);
  const state=db.prepare('SELECT fans,policy,condition,revision FROM fan_base WHERE club=?');
  const get=id=>state.get(id)??{fans:1500,policy:'Standard',condition:100,revision:0};
  const ensure=id=>db.prepare('INSERT OR IGNORE INTO fan_base(club) VALUES(?)').run(id);
  const funds=db.prepare(`SELECT (SELECT coalesce(sum(build),0)/5 FROM ground_spend) construction,
      (SELECT coalesce(sum(reserve+credit+budget),0)/4 FROM ground_repairs) recycled,
      coalesce(sum(held),0) held,coalesce(sum(paid),0) paid FROM match_gates`);
  function pool(size){
    const {construction,recycled,held,paid}=funds.get();
    const funded=construction+recycled;
    const free=funded-held-paid;
    check(free>=0,'Gate pool out of balance.');
    return {funded,construction,recycled,held,paid,free,cap:Math.min(free,2000,Math.floor(funded/(9*size)))};
  }
  function home(c){
    const g=venues.home(c);
    return !g.municipal && get(c.id).condition<20?{name:'Municipal Ground',capacity:2500,municipal:true}:g;
  }
  function projection(id,ground,size){
    const {fans,condition,policy}=get(id);
    const input={fans,policy,condition:ground.municipal?100:condition,capacity:ground.capacity,cap:pool(size).cap};
    return {...input,...forecast(input),venue:ground.id??'',name:ground.name};
  }
  function lock(fixture,id,ground,size){
    const snap=projection(id,ground,size);
    db.prepare('INSERT OR IGNORE INTO match_gates(fixture,club,snapshot,held) VALUES(?,?,?,?)')
      .run(fixture,id,JSON.stringify(snap),snap.gate);
  }
  function settle(fixture,result){
    const row=db.prepare('SELECT * FROM match_gates WHERE fixture=? AND result IS NULL').get(fixture);
    if(!row)return;
    const snap=JSON.parse(row.snapshot),id=row.club;
    const played=!result.kind && Array.isArray(result.score) && result.score.length===2 &&
      result.score.every(n=>Number.isSafeInteger(n)&&n>=0);
    const change=played?Math.max(100-get(id).fans,growth(snap.policy,result.score,snap.attendance)):0;
    const record={at:clock(),change,played,kind:result.kind??null};
    db.prepare('UPDATE match_gates SET held=0,paid=?,result=? WHERE fixture=?')
      .run(played?row.held:0,JSON.stringify(record),fixture);
    if(!played)return;
    ensure(id);
    db.prepare(`UPDATE fan_base SET fans=max(100,fans+?),condition=max(0,condition-?),revision=revision+1 WHERE club=?`)
      .run(change,snap.venue?wear:0,id);
  }
  function finances(c,s){
    const {condition}=get(c.id);
    const spent=db.prepare('SELECT coalesce(sum(reserve),0) r,coalesce(sum(credit),0) g FROM ground_repairs WHERE club=?').get(c.id);
    const reserve=s.receipts.reduce((n,r)=>n+r.reserve,0)-spent.r;
    const credit=db.prepare('SELECT coalesce(sum(paid),0) n FROM match_gates WHERE club=?').get(c.id).n-spent.g;
    const cost=repairCost(totals(s.levels).upkeep,condition);
    const useReserve=Math.min(cost,reserve),useCredit=Math.min(cost-useReserve,credit);
    return {reserve,credit,cost,useReserve,useCredit,useBudget:cost-useReserve-useCredit};
  }
  function act(c,p,action,now){
    const id=c.id,v=get(id);
    check(p.revision===String(v.revision),'Matchday changed. Reload before signing.');
    ensure(id);
    if(action==='ticketPolicy'){
      check(policies.some(item=>item.name===p.policy) && p.policy!==v.policy,'Choose a new ticket policy.');
      db.prepare('UPDATE fan_base SET policy=?,revision=revision+1 WHERE club=?').run(p.policy,id);
      return;
    }
    const s=venues.account(c),q=finances(c,s);
    check(action==='repairGround' && s.id && s.id===p.venue && String(s.version)===p.version &&
      q.cost>0 && s.remaining>=q.useBudget && String(q.useBudget)===p.budgetBB &&
      String(q.useCredit)===p.gateBB && String(q.useReserve)===p.reserveBB,'Review repair funding again.');
    db.prepare('INSERT INTO ground_repairs VALUES(?,?,?,?,?,?)').run(id,v.revision,now,q.useReserve,q.useCredit,q.useBudget);
    db.prepare('UPDATE fan_base SET condition=100,revision=revision+1 WHERE club=?').run(id);
  }
  function view(c,s,size){
    const rows=db.prepare('SELECT * FROM match_gates WHERE club=? ORDER BY rowid DESC').all(c.id);
    const history=rows.map(r=>{
      const snap=JSON.parse(r.snapshot),result=JSON.parse(r.result);
      return {...snap,...result,fixture:r.fixture,locked:!result,paid:r.paid,
        attendance:result && !result.played?0:snap.attendance};
    });
    const repairs=db.prepare('SELECT at,reserve,credit,budget FROM ground_repairs WHERE club=? ORDER BY revision DESC LIMIT 9').all(c.id);
    return {...get(c.id),...finances(c,s),pool:pool(size),history:history.slice(0,10),repairs,
      total:rows.reduce((n,r)=>n+r.paid,0),next:projection(c.id,home(c),size)};
  }
  return {lock,settle,act,view,get,home,pool};
}
