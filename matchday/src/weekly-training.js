import {clinicBooking,staffResult} from './staff-careers.js';
import {randomUUID} from 'node:crypto';
import {trainingChoices} from './coast-assistant.js';
import {abilityReport,freePlayer} from './scout-view.js';
import {ed25519} from '@noble/curves/ed25519';
import bs58 from 'bs58';
import {ClubError,requireClub as check} from './club-names.js';
import {weekMessage} from '../public/week-message.js';
import {GAME_WEEK_MS} from './world-clock.js';
import {trainingLoad,clubLimit,playerLimit} from './training-load.js';
import {trainingProgress} from './training-progress.js';
import {squads} from './training-squads.js';

const delay=60000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sameKeys=(o,names)=>o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===names.length && names.every(k=>Object.hasOwn(o,k));
function validTarget(team,target){
  if(!sameKeys(target,['mint','name','proof','skill']))return;
  const p=team?.players.get(target.mint);
  if(p && p.name===target.name && p.proof===target.proof && p.skills.includes(target.skill))return p;
}

export function weeklyTraining(db,clock=Date.now){
  const load=trainingLoad(db),progress=trainingProgress(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS training_plans(
      id TEXT PRIMARY KEY,team TEXT NOT NULL,club TEXT NOT NULL,mint TEXT NOT NULL,
      terms TEXT NOT NULL,signature TEXT NOT NULL,active INTEGER NOT NULL,lastWeek INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS current_plans ON training_plans(active,club,mint);
    CREATE TABLE IF NOT EXISTS training_runs(
      plan TEXT NOT NULL REFERENCES training_plans(id),week INTEGER NOT NULL,
      session TEXT UNIQUE NOT NULL,note TEXT NOT NULL,PRIMARY KEY(plan,week)) STRICT;`);
  let market;
  const epoch=w=>db.prepare('SELECT epoch FROM office_versions WHERE wallet=?').get(w)?.epoch??0;
  function transaction(fn,write=true){
    db.exec(write?'BEGIN IMMEDIATE':'BEGIN');
    try{
      const now=clock(),start=db.prepare('SELECT start_at FROM world_clock WHERE id=1').get()?.start_at;
      const week=(start??0)+Math.floor((now-(start??0))/GAME_WEEK_MS)*GAME_WEEK_MS;
      const open=start===undefined || now>=start;
      const players=open && market && start!==undefined?market(now):[];
      const result=fn({now,week,open,teams:open?squads(db,players,week,now):new Map()});
      db.exec('COMMIT');return result;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  const find=db.prepare('SELECT * FROM training_plans WHERE id=?');
  const session=db.prepare('SELECT * FROM focused_sessions WHERE id=?');
  const setNote=db.prepare('UPDATE training_runs SET note=? WHERE session=?');
  const stop=db.prepare('UPDATE training_plans SET active=0 WHERE id=?');
  const key=(id,week)=>'weekly:'+id+':'+week;
  function release(id,status,note){
    if(db.prepare("UPDATE focused_sessions SET status=? WHERE id=? AND status='reserved'").run(status,id).changes)
      setNote.run(note,id);
  }
  function reserve(order,p,{now,week},strict=false){
    const id=key(order.id,week);
    const room=load.slots(p.club,week) && load.remaining(p.mint,week);
    const note=room?'Reserved':'Weekly allowance full';
    if(strict)check(room,note);
    db.prepare('INSERT INTO training_runs VALUES(?,?,?,?)').run(order.id,week,id,note);
    db.prepare('UPDATE training_plans SET lastWeek=? WHERE id=?').run(week,order.id);
    db.prepare('INSERT INTO focused_sessions VALUES(?,?,?,?,?,?,?,?,?,?,NULL,?)').run(
      id,p.player,p.mint,week,p.club,order.wallet,p.authority,order.primary.skill,
      order.appointment?JSON.stringify(order):weekMessage(order),room?'reserved':'skipped',now);
    if(room)clinicBooking(db,order.team,id,p.player,order.primary.skill,now);
  }
  function verify(wallet,origin,order,signature,world){
    const fields=['action','origin','wallet','epoch','team','id','week','expires'];
    const book=order?.action==='book';
    check((book || order?.action==='stop') && sameKeys(order,book?[...fields,'primary','backup','repeat']:fields)
      && order.wallet===wallet && order.origin===origin && typeof order.id==='string' && uuid.test(order.id)
      && world.open && order.week===world.week && order.epoch===epoch(wallet)
      && Number.isSafeInteger(order.expires) && order.expires>world.now && order.expires<=world.now+120000,
      'Training request changed or expired. Refresh and try again.');
    const team=world.teams.get(order.team);
    check(team?.managers.includes(wallet));
    let valid=false;
    try{
      if(typeof signature!=='string' || !/^[A-Za-z0-9+/]{86}==$/.test(signature))throw Error();
      const sig=Buffer.from(signature,'base64');
      valid=sig.length===64 && sig.toString('base64')===signature &&
        ed25519.verify(sig,Buffer.from(weekMessage(order)),bs58.decode(wallet),{zip215:false});
    }catch{/* Reject malformed keys or signatures. */}
    check(valid,'Sign the exact training request with your manager wallet.');
    return team;
  }
  function submit(wallet,origin,body){
    return transaction(world=>{
      check(sameKeys(body,['order','signature']));
      const {order,signature}=body,team=verify(wallet,origin,order,signature,world);
      const existing=find.get(order.id);
      if(order.action==='stop'){
        check(existing && existing.team===team.id);
        stop.run(order.id);
        release(key(order.id,existing.lastWeek),'cancelled','Cancelled by manager');
        return;
      }
      const p=validTarget(team,order.primary);
      check(p && !p.inTransit && typeof order.repeat==='boolean' && (order.backup===null ||
        (validTarget(team,order.backup) && !team.players.get(order.backup.mint).inTransit && order.backup.mint!==p.mint)),'Choose eligible players and skills from this squad.');
      if(existing){
        check(existing.terms===JSON.stringify(order),'This reference already belongs to a different booking.');
        return;
      }
      const plans=db.prepare('SELECT mint FROM training_plans WHERE active=1 AND club=? AND json_extract(terms,\'$.repeat\')=1').all(p.club);
      check(!order.repeat || (plans.length<clubLimit && plans.filter(x=>x.mint===p.mint).length<playerLimit),
        'Saved plan limit reached. Stop a plan to replace it.');
      db.prepare('INSERT INTO training_plans VALUES(?,?,?,?,?,?,1,?)')
        .run(order.id,team.id,p.club,p.mint,JSON.stringify(order),signature,world.week);
      reserve(order,p,world,true);
    });
  }

  function complete(world,team,order,p,row){
    const {week,now}=world;
    // A payroll link can combine two existing sets of reservations midweek.
    if(!load.canComplete(p.club,week)){
      release(row.id,'skipped','Club at weekly limit');
      return;
    }
    let target=order.primary,note='Completed';
    if(p.absence){
      const backup=validTarget(team,order.backup);
      const why=p.absence;
      if(!backup || backup.absence || !load.remaining(backup.mint,week)){
        release(row.id,'skipped',why+' · '+(!order.backup?'no backup':!backup?'backup no longer eligible':
          backup.absence?'backup unavailable':'backup at limit'));
        return;
      }
      note=why+' · backup '+backup.name;
      p=backup;target=order.backup;
    }
    // Replace the single reservation in place under the same write lock.
    const weight=load.weight(p.mint,week);
    progress.apply(p,week,now,{...row,mint:p.mint,skill:target.skill},weight);
    staffResult(db,team.id,row.id,p,target.skill,week,now);
    db.prepare(`UPDATE focused_sessions SET mint=?,player=?,authority=?,skill=?,status='completed',weight=?
      WHERE id=?`).run(p.mint,p.player,p.authority,target.skill,weight,row.id);
    setNote.run(note,row.id);
  }
  // One allocation per signed appointment and week, under the same write lock
  // as manual plans. Individual cancellations stay cancelled through restart.
  const allocated=db.prepare(`SELECT 1 FROM training_plans WHERE team=? AND lastWeek=?
    AND json_extract(terms,'$.appointment')=? LIMIT 1`);
  function allocate(team,world){
    const {owner:wallet,epoch,proof}=team.staff;
    const appointment=proof.order.nonce;
    if(allocated.get(team.id,world.week,appointment))return;
    for(const {p,skill,focus} of trainingChoices(team)){
      if(team.specialist?.duty.choices.player===p.player)continue;
      if(!load.slots(team.club,world.week))break;
      if(load.remaining(p.mint,world.week)!==playerLimit)continue;
      const primary={mint:p.mint,name:p.name,proof:p.proof,skill};
      const order={id:randomUUID(),team:team.id,week:world.week,wallet,epoch,appointment,
        delegation:proof.order,primary,backup:null,repeat:false,focus};
      db.prepare('INSERT INTO training_plans VALUES(?,?,?,?,?,?,1,?)')
        .run(order.id,team.id,team.club,p.mint,JSON.stringify(order),proof.signature,world.week);
      reserve(order,p,world,true);
    }
  }
  function scheduleSpecialist(team,world){
    const {p,duty,skill,hold}=team.specialist;
    if(hold || allocated.get(team.id,world.week,duty.ref) || !load.slots(team.club,world.week) ||
      load.remaining(p.mint,world.week)!==playerLimit || world.now+delay>=world.week+GAME_WEEK_MS)return;
    const primary={mint:p.mint,name:p.name,proof:p.proof,skill};
    const order={id:randomUUID(),team:team.id,week:world.week,wallet:duty.owner,epoch:duty.epoch,
      appointment:duty.ref,specialist:true,delegation:duty.proof.order,primary,backup:null,repeat:false};
    db.prepare('INSERT INTO training_plans VALUES(?,?,?,?,?,?,1,?)')
      .run(order.id,team.id,p.club,p.mint,JSON.stringify(order),duty.proof.signature,world.week);
    reserve(order,p,world,true);
  }
  function tick(){
    transaction(world=>{
      const {teams,week,now,open}=world;
      if(!open)return;
      for(const team of teams.values())for(const p of team.players.values()){
        if(!p.absence)progress.apply(p,week,now);
      }
      // Clear stale manual holds before recurring reservations compete for space.
      if(market){
        const manual=db.prepare("SELECT * FROM focused_sessions WHERE status='reserved' AND id NOT LIKE 'weekly:%'").all();
        for(const row of manual){
          const t=teams.get('registered:'+row.club);
          if(row.week!==week || !t?.managers.includes(row.wallet) || t.players.get(row.mint)?.authority!==row.authority)
            release(row.id,'released','Training control changed');
        }
      }
      const active=db.prepare('SELECT * FROM training_plans WHERE active=1 ORDER BY rowid').all();
      const due=[];
      for(const plan of active){
        const order=JSON.parse(plan.terms),team=teams.get(plan.team);
        const p=validTarget(team,order.primary);
        const id=key(plan.id,plan.lastWeek);
        if(!market && plan.team.startsWith('registered:'))continue;
        if(order.specialist && (order.appointment!==team?.specialist?.duty.ref || team.specialist.hold)){
          release(id,'released',team?.specialist?.hold||'Specialist duty ended');stop.run(plan.id);continue;
        }
        if(!order.specialist && order.appointment && order.appointment!==team?.staff?.proof.order.nonce){
          release(id,'released','Assistant duties changed');stop.run(plan.id);continue;
        }
        if(!p || !team.managers.includes(order.wallet) || epoch(order.wallet)!==order.epoch){
          release(id,'released','Training control changed');stop.run(plan.id);continue;
        }
        // Preserve a booking during ambiguous settlement. A failed sale resumes
        // the same reservation. A registered move changes training authority.
        if(p.inTransit || (p.absence && validTarget(team,order.backup)?.inTransit))continue;
        if(plan.lastWeek<week){
          release(id,'released','Game week ended');
          if(!order.repeat){stop.run(plan.id);continue;}
          reserve(order,p,world);
        }
        const row=session.get(key(plan.id,week));
        if(row?.status==='reserved' && row.createdAt+delay<=now)due.push({team,order,p,row});
      }
      for(const team of teams.values()){
        if(team.specialist)scheduleSpecialist(team,world);
        if(team.staff)allocate(team,world);
      }
      for(const {team,order,p,row} of due){
        complete(world,team,order,p,row);
        if(!order.repeat)stop.run(order.id);
      }
    });
  }
  function view(wallet){
    return transaction(({teams,week,now,open})=>{
      const output=[];
      for(const team of teams.values()){
        if(!team.managers.includes(wallet))continue;
        const {id,label,club}=team;
        const players=[...team.players.values()].map(p=>({
          mint:p.mint,...(p.starter && {playerId:p.player}),name:p.name,position:p.position,proof:p.proof,skills:p.skills,
          ...(p.starter?.draftAttributes && {speciality:p.starter.profile}),
          ...(p.starter && p.roleDraft && {roleDraft:p.roleDraft}),
          remaining:load.remaining(p.mint,week),absence:p.absence,ability:progress.ability(p.mint,now)??p.starter?.ability??null
        }));
        const plans=db.prepare('SELECT id,terms FROM training_plans WHERE team=? AND active=1 ORDER BY rowid').all(id)
          .map(r=>{
            const {primary,backup,repeat,appointment,focus,specialist}=JSON.parse(r.terms);
            return {id:r.id,primary,backup,repeat,...(appointment && {assistant:true,focus,specialist})};
          });
        const report=db.prepare(`SELECT r.week,r.note,s.skill,s.weight,s.status,s.createdAt,
          p.terms,s.mint,d.gain,d.skillGain,e.recordedAt FROM training_runs r
          JOIN training_plans p ON r.plan=p.id JOIN focused_sessions s ON s.id=r.session
          LEFT JOIN training_progress d ON d.event=s.id AND d.mint=s.mint
          LEFT JOIN development_results e ON e.session=s.id AND e.mint=s.mint
          WHERE p.team=? AND r.week>=? ORDER BY r.week DESC,r.rowid DESC LIMIT 60`).all(id,week-GAME_WEEK_MS)
          .map(({terms,mint,...row})=>{
            // Completed work follows the actual session, including a backup
            // with a different skill. Never match players by display name.
            const {primary,backup,appointment,focus,specialist}=JSON.parse(terms);
            const backupUsed=row.status==='completed' && mint===backup?.mint;
            const actual=backupUsed?backup:primary;
            const player=actual.mint===mint && validTarget(team,actual);
            return {...row,name:actual.name,plannedName:primary.name,plannedSkill:primary.skill,backupUsed,
              ...(appointment && {assistant:true,focus,specialist}),
              ...(player?.starter && !player.inTransit && {playerId:player.player,trainingId:mint,
                ...(player.starter.draftAttributes && {drafted:true})})};
          });
        const trained=db.prepare('SELECT 1 FROM training_progress WHERE event=?');
        output.push({id,label,players,plans,report,available:load.slots(club,week),
          ...(team.specialist && team.managers[0]===wallet && !allocated.get(id,week,team.specialist.duty.ref) &&
            {staffWait:team.specialist.hold || (!load.slots(club,week)?'Weekly allowance full':
              load.remaining(team.specialist.p.mint,week)!==playerLimit?'Existing session protected':'Awaiting next training check')}),
          trained:players.filter(p=>trained.get('team:'+p.mint+':'+week)).length});
      }
      return {now,week,end:week+GAME_WEEK_MS,open,delay,wallet,epoch:epoch(wallet),teams:output};
    },false);
  }
  // Trusted operator only. No route lets a manager mark their own absence.
  function absence(mint,week,reason){
    transaction(world=>{
      check(week===world.week && [...world.teams.values()].some(t=>t.players.has(mint)) &&
        ['injury','protected rest','fit'].includes(reason));
      if(reason==='fit')db.prepare('DELETE FROM training_absences WHERE mint=? AND week=?').run(mint,week);
      else db.prepare('INSERT OR REPLACE INTO training_absences VALUES(?,?,?)').run(mint,week,reason);
    });
  }
  return {submit,tick,view,absence,useMarket:fn=>{market=fn;}};
}

export async function trainingApi(request,desk,session){
  try{
    if(request.method==='GET'){
      const data=desk.view(session.wallet);
      for(const team of data.teams)for(const p of team.players){
        if(p.playerId && freePlayer({id:p.playerId}) && p.ability!==null){
          Object.assign(p,abilityReport(p.ability));
          delete p.ability;
        }
      }
      return Response.json(data);
    }
    if(request.method!=='POST')return new Response(null,{status:405});
    check(request.headers.get('origin')===session.origin);
    desk.submit(session.wallet,session.origin,await request.json());
    return Response.json({ok:true});
  }catch(e){
    if(e instanceof ClubError)return Response.json({error:e.message},{status:403});
    if(e instanceof SyntaxError)return Response.json({error:'Invalid training request.'},{status:400});
    throw e;
  }
}
