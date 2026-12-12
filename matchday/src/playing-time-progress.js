import {playingTargetsV1 as roleTargets} from '../public/development-promise.js';
import {appearanceSides} from './appearance-rewards.js';
import {clubs} from './football.js';
import {rulings} from './role-evidence.js';

export function initPlayingTime(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS playing_time_evidence(
    fixture TEXT NOT NULL,mint TEXT NOT NULL,kind TEXT NOT NULL,playedMs INTEGER NOT NULL,
    PRIMARY KEY(fixture,mint)) STRICT;
    CREATE TABLE IF NOT EXISTS playing_time_availability(
    fixture TEXT NOT NULL,mint TEXT NOT NULL,verdict TEXT NOT NULL,source TEXT NOT NULL,recordedAt INTEGER NOT NULL,
    PRIMARY KEY(fixture,mint),UNIQUE(mint,source)) STRICT;`);
}

// Called only inside the first final-result transaction, after role time has been recorded.
export function recordPlayingTime(db,id,state,bench) {
  const {schedule,result}=state;
  if (!state.appearanceApproval || state.computerAway || schedule?.competition!=='league' ||
      schedule.playtestKickoffAt!==undefined || !result) return;
  let ready;
  try {ready=appearanceSides(state);} catch {return;}
  const save=db.prepare('INSERT INTO playing_time_evidence VALUES(?,?,?,?) ON CONFLICT(fixture,mint) DO NOTHING');
  const title=db.prepare(`SELECT p.mint FROM sporting_players p JOIN sporting_sales s USING(player)
    WHERE p.player=? AND s.reference=? AND s.status='finalized' AND s.effectiveAt<? AND s.observedAt<?`);
  const time=db.prepare('SELECT sum(playedMs) AS ms FROM league_role_time WHERE fixture=? AND mint=? AND club=?');
  for (const [player,r] of Object.entries(state.registrations??{})) {
    if (!r.reference || r.returnPending || r.suspended || r.disciplinePending) continue;
    const side=clubs.findIndex(c=>c.id===r.club);
    const owner=title.get(player,r.reference,schedule.deadlineAt,schedule.deadlineAt);
    if (!owner || side<0) continue;
    const {mint}=owner;
    if (['forfeit','double-forfeit'].includes(result.kind)) {
      save.run(id,mint,ready.includes(side)?'opponent':'own-forfeit',0);
    } else if (bench) {
      if (bench[side].includes(player)) save.run(id,mint,'unused',0);
      else {
        const ms=time.get(id,mint,r.club).ms;
        if (Number.isSafeInteger(ms) && ms>0) save.run(id,mint,'played',ms);
      }
    }
  }
}

// A private operator ruling is necessary for a zero-minute fixture. No HTTP write route.
export function recordAvailability(db,{fixture,mint,verdict,source},now) {
  if (!['fit','injured'].includes(verdict) || typeof source!=='string' || !/^[a-zA-Z0-9_-]{8,96}$/.test(source))
    throw Error('Supply a fit or injured ruling and an opaque evidence reference.');
  const evidence=db.prepare('SELECT kind FROM playing_time_evidence WHERE fixture=? AND mint=?').get(fixture,mint);
  if (!['own-forfeit','unused'].includes(evidence?.kind)) throw Error('No eligible zero-minute evidence for this fixture and player.');
  db.prepare('INSERT INTO playing_time_availability VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING').run(fixture,mint,verdict,source,now);
  const saved=db.prepare('SELECT verdict,source FROM playing_time_availability WHERE fixture=? AND mint=?').get(fixture,mint);
  if (saved?.verdict!==verdict || saved.source!==source) throw Error('Conflicting or reused availability evidence.');
  return {recorded:true};
}

export function reviewPlayingTime(role,rows) {
  if (role!=='regular' && role!=='rotation') throw Error('Unsupported playing role.');
  const target=roleTargets[role],windows=[],timeline=[];
  let pending=false,paused=0,fixtures=0,playedMs=0,misses=0;
  for (const r of rows) {
    const event={at:r.at,outcome:'Awaiting evidence'};timeline.push(event);
    if (r.kind==='opponent' || r.verdict==='service' || (['unused','own-forfeit'].includes(r.kind) && r.verdict==='injured')) {
      event.outcome=r.kind==='opponent'?'Opponent forfeit':r.verdict==='service'?'Service interruption':'Excused absence';
      paused++;continue;
    }
    if (r.kind==='played' && Number.isSafeInteger(r.playedMs) && r.playedMs>0) {
      event.outcome='Played';event.ms=Math.min(90*60000,r.playedMs);playedMs+=event.ms;
    } else if (['unused','own-forfeit'].includes(r.kind) && r.verdict==='fit' && r.playedMs===0) {
      event.outcome=r.kind==='unused'?'Unused substitute':'Club forfeit';event.ms=0;
    } else {pending=true;break;}
    if (++fixtures===6) {
      const met=playedMs>=target*60000;
      windows.push({playedMs,met,remedy:misses>0});
      misses=met?0:misses+1;
      fixtures=playedMs=0;
    }
  }
  return {role,target,windows,fixtures,playedMs,paused,pending,misses,timeline,remainingMs:Math.max(0,target*60000-playedMs)};
}

export function playingTimeProgress(db,row,p,now) {
  // Use the locked registration, not the player's current club or the order in which results arrived.
  const rows=db.prepare(`SELECT f.id,json_extract(f.state,'$.schedule.kickoffAt') AS at,e.kind,e.playedMs,a.verdict FROM fixtures f
    JOIN json_each(f.state,'$.registrations') r ON r.key=:player
    LEFT JOIN playing_time_evidence e ON e.fixture=f.id AND e.mint=:mint
    LEFT JOIN playing_time_availability a ON a.fixture=f.id AND a.mint=:mint
    WHERE json_type(f.state,'$.appearanceApproval')='object' AND json_extract(f.state,'$.schedule.competition')='league'
      AND json_extract(f.state,'$.schedule.playtestKickoffAt') IS NULL AND coalesce(json_extract(f.state,'$.computerAway'),0)=0
      AND json_extract(f.state,'$.schedule.deadlineAt')>:accepted AND json_extract(f.state,'$.schedule.kickoffAt')<=:now
      AND coalesce(json_extract(r.value,'$.returnPending'),0)=0
      AND (((json_extract(r.value,'$.reference')=:reference AND json_extract(r.value,'$.club')=:club
             OR EXISTS(SELECT 1 FROM role_bridges b WHERE b.root=:promise AND b.reference=json_extract(r.value,'$.reference'))
             OR EXISTS(SELECT 1 FROM role_spells spell WHERE spell.root=:promise AND spell.mint=:mint
               AND spell.reference=json_extract(r.value,'$.reference') AND spell.club=json_extract(r.value,'$.club')))
             AND json_extract(r.value,'$.loan') IS NULL)
        OR EXISTS(SELECT 1 FROM loan_agreements l WHERE l.id=json_extract(r.value,'$.loan') AND l.mint=:mint
           AND json_extract(l.terms,'$.playingTimePromise')=:promise AND json_extract(l.terms,'$.player')=:player
           AND json_extract(l.terms,'$.borrower')=json_extract(r.value,'$.club')
           AND l.confirmedAt<l.startAt AND l.startAt<json_extract(f.state,'$.schedule.deadlineAt')
           AND l.endAt>=json_extract(f.state,'$.schedule.deadlineAt')))
    ORDER BY json_extract(f.state,'$.schedule.kickoffAt'),f.id`).all({player:p.player,mint:p.mint,accepted:row.recordedAt,
      now,reference:p.reference,club:p.club,promise:row.id});
  const corrected=rulings(db,p.mint,'fixture');
  for (const r of rows) if (corrected.has(r.id) && corrected.get(r.id)!=='restore') r.verdict=corrected.get(r.id);
  return {id:row.id,acceptedAt:row.recordedAt,...reviewPlayingTime(p.role,rows)};
}
