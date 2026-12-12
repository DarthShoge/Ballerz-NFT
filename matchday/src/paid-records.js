import {claimTerms,DAY} from './paid-term.js';

export function initPaid(db){
  db.exec(`CREATE TABLE IF NOT EXISTS paid_titles(mint TEXT PRIMARY KEY,program TEXT NOT NULL,player TEXT UNIQUE NOT NULL,
    snapshot TEXT NOT NULL,slot INTEGER NOT NULL,lastSignature TEXT NOT NULL,seed TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS paid_jobs(id TEXT PRIMARY KEY,mint TEXT NOT NULL,action TEXT NOT NULL,request TEXT NOT NULL,
    plan TEXT NOT NULL,template TEXT NOT NULL,until INTEGER NOT NULL,signatures TEXT NOT NULL,
    wire TEXT,state TEXT NOT NULL,receipt TEXT) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS paid_pending ON paid_jobs(mint) WHERE state IN ('review','sent');
    CREATE TABLE IF NOT EXISTS paid_history(mint TEXT NOT NULL,revision INTEGER NOT NULL,signature TEXT UNIQUE NOT NULL,
    effectiveAt INTEGER NOT NULL,observedAt INTEGER NOT NULL,action TEXT NOT NULL,state TEXT NOT NULL,
    evidence TEXT NOT NULL,PRIMARY KEY(mint,revision)) STRICT;`);
}
const exists=db=>db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='paid_titles'").get();
export function paid(db,mint){
  if(!exists(db))return;
  const r=db.prepare('SELECT * FROM paid_titles WHERE mint=?').get(mint);
  if(r)return {...r,s:JSON.parse(r.snapshot)};
}
export function pending(db,mint){
  return exists(db) && db.prepare("SELECT action FROM paid_jobs WHERE mint=? AND state IN ('review','sent')").get(mint);
}
export function rights(s,at){
  if(!s)return {play:true,move:true};
  const play=s.mode==='active' && at<s.end*1000;
  return {play,move:play && at>=s.lockedUntil*1000};
}
export function projectPaid(db,assignments,deadline){
  if(!exists(db))return;
  for(const {player,snapshot} of db.prepare('SELECT player,snapshot FROM paid_titles').all()){
    if(!rights(JSON.parse(snapshot),deadline).play) assignments[player]={club:'treasury',returnPending:true};
  }
}
export function paidInbox(db,wallet){
  if(!exists(db))return [];
  const entries=[];
  for(const row of db.prepare("SELECT id,plan,template,signatures FROM paid_jobs WHERE state='review'").all()){
    const {review,managers}=JSON.parse(row.plan);
    if(managers.includes(wallet) && !JSON.parse(row.signatures)[wallet]) entries.push({id:row.id,review,template:row.template});
  }
  return entries;
}
export function poolList(db,now){
  if(!exists(db))return [];
  return db.prepare("SELECT player,mint,snapshot,lastSignature FROM paid_titles ORDER BY player").all().flatMap(row=>{
    const s=JSON.parse(row.snapshot);
    if(s.mode==='active')return [];
    const start=s.mode==='waiting'?Math.max(s.end,Math.floor(now/1000)):s.start;
    return [{player:row.player,mint:s.mint,entry:row.lastSignature,mode:s.mode,close:s.close*1000,
      amount:claimTerms(s.end,start,s.price).amount,fee:0,lockDays:7,entries:s.bids.filter(Boolean).length,
      commitment:s.mode==='waiting'?null:s.commit,earliestRelease:(s.close || start+DAY)*1000+7*DAY*1000}];
  });
}
export function openPool(row,now){
  const s=row?.s;
  if(!s || s.mode==='active')return null;
  const start=s.mode==='waiting'?Math.max(s.end,Math.floor(now/1000)):s.start;
  return {...claimTerms(s.end,start,s.price),waiting:s.mode==='waiting',closes:s.close*1000};
}

// Keep the signing club and original control group even after a club sale.
// A title may legitimately be signed again after a later contract expires.
export function slotStatus(db,club,group,at){
  const untils={club:[],group:[]};
  const add=(b,until)=>{
    if(b.club===club)untils.club.push(until);
    if(b.group===group)untils.group.push(until);
  };
  for(const row of db.prepare("SELECT state FROM paid_history WHERE action='draw' AND json_extract(state,'$.lockedUntil')>?").all(Math.floor(at/1000))){
    const s=JSON.parse(row.state);
    if(s.mode==='active' && s.lockedUntil*1000>at)add(s,s.lockedUntil*1000);
  }
  for(const row of db.prepare("SELECT snapshot FROM paid_titles WHERE json_extract(snapshot,'$.mode')='open'").all())
    for(const b of JSON.parse(row.snapshot).bids)if(b)add(b,null);
  return {club:Math.max(0,2-untils.club.length),group:Math.max(0,2-untils.group.length)};
}
