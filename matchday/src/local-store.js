import {clubs,fixtureRosters} from './football.js';
import {clubStock} from './starter-stock.js';
import {friendlyPlan,friendlySetup,playingRosters,rateSquad} from './friendly-ratings.js';
import {matchPlayer} from './squad-cover.js';
import {isDeepStrictEqual} from 'node:util';
import {treasuryJournal} from './treasury-journal.js';
import {weeklyTraining} from './weekly-training.js';
import {clubOffice} from './club-office.js';
import { DatabaseSync } from 'node:sqlite';
import { sql } from './store.js';
import { sportingRegister } from './sporting-register.js';
import { retirementPilot } from './retirement.js';
import { intakeReports } from './intake-supply.js';
import { rankedIntake } from './ranked-intake.js';
import { devnetDivision } from './devnet-division.js';
import { selectionNotes } from './selection-notes.js';

export function openStore(filename,clock=Date.now) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS fixtures (id TEXT PRIMARY KEY NOT NULL, version INTEGER NOT NULL, state TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS pending_kickoffs ON fixtures (json_extract(state, '$.schedule.kickoffAt'), id)
      WHERE json_extract(state, '$.result') IS NULL;
    CREATE INDEX IF NOT EXISTS live_tick ON fixtures (json_extract(state, '$.live.nextAt'), id);
    CREATE TABLE IF NOT EXISTS world_clock (id INTEGER PRIMARY KEY CHECK (id = 1), start_at INTEGER NOT NULL);
  `);
  const create = db.prepare(sql.create), read = db.prepare(sql.read);
  const due = db.prepare(sql.due), liveDue = db.prepare(sql.liveDue);
  const registration = sportingRegister(db,clock);
  const rankings=rankedIntake(db,clock);
  // A request received before lock can finish after a different process has
  // recorded a return. Its old XI must never change the recorded commitment.
  const update = db.prepare(sql.update+` AND json_extract(state,'$.friendlyRatings') IS ? AND (
    json_extract(state,'$.plans')=? OR NOT EXISTS (
      SELECT 1 FROM json_each(state,'$.registrations') r JOIN sporting_loans l
      ON l.agreement=json_extract(r.value,'$.loan') WHERE l.returned=1))`);
  const treasury=treasuryJournal(db);
  const careers=retirementPilot(db,clock);
  const office=clubOffice(db,clock,treasury);
  return {
    treasury,office,training:weeklyTraining(db,clock),selectionNotes:selectionNotes(db,office,clock),
    division:config=>devnetDivision(db,office,config),
    registration,
    careers,
    intake: intakeReports(db,clock),
    intakeDraw: rankings.publicView,
    currentRankingSupply() {
      const now=clock();
      const row=db.prepare(`SELECT s.report FROM intake_supply_reports s JOIN intake_draws d USING(opensAt)
        WHERE d.opensAt<=? AND json_extract(d.pool,'$.closesAt')>? ORDER BY d.opensAt DESC LIMIT 1`).get(now,now);
      return row ? JSON.parse(row.report) : null;
    },
    create: (id, state, now=clock(), wallet) => registration.create(()=>{
      if(state.officeClub){
        // Resolve role, eligibility and settled development in the same write
        // transaction as the fixture. No client-provided squad is accepted.
        const home=office.team(state.officeClub,wallet,true);
        if(!home || state.schedule || !state.computerAway)return false;
        const {selection,ratings,...squad}=office.starters.friendly(state.officeClub,id);
        state.officeHome={id:state.officeClub,...home,...squad};
        if(selection)state.officeSelection=selection;
        // Start new club friendlies against a fixed starter squad. Keep the
        // snapshot and XI with the fixture, independent of future development.
        if(squad.active){
          const opposition=clubStock('eastport-practice');
          state.computerRoster={...clubs[1],squad:opposition.map(matchPlayer)};
          state.friendlyRatings=friendlySetup(ratings,rateSquad(opposition));
          state.plans[1]=friendlyPlan(playingRosters(state)[1]);
        }
      }
      return create.run(id, JSON.stringify(state));
    },state,now),
    read: id => read.get(id),
    due: time => due.all(time),
    liveDue: time => liveDue.all(time),
    worldStart(configuredStart = null) {
      if (configuredStart !== null) {
        db.prepare('INSERT INTO world_clock (id, start_at) VALUES (1, ?) ON CONFLICT DO NOTHING').run(configuredStart);
      }
      const existing = db.prepare('SELECT start_at FROM world_clock WHERE id = 1').get()?.start_at ?? null;
      if (configuredStart !== null && configuredStart !== existing) {
        throw new Error('WORLD_START_UTC differs from the start already saved in this database.');
      }
      return existing;
    },
    update(id,version,state,now=clock()) {
      const data=JSON.stringify(state);
      const write=()=>update.run(data,id,version,JSON.stringify(state.friendlyRatings) ?? null,
        JSON.stringify(state.plans) ?? null).changes===1;
      if(state.officeClub && !state.schedule && state.result){
        db.exec('BEGIN IMMEDIATE');
        try{
          const prior=read.get(id);
          if(!prior || prior.version!==version){db.exec('ROLLBACK');return false;}
          const old=JSON.parse(prior.state);
          if(old.result || old.schedule || old.officeClub!==state.officeClub || old.awayClub!==state.awayClub ||
            (old.officeHome?.active && (!isDeepStrictEqual(old.plans,state.plans) || old.matchSeed!==state.matchSeed)) ||
            !isDeepStrictEqual(old.computerRoster,state.computerRoster) ||
            !isDeepStrictEqual(old.officeHome,state.officeHome) || !isDeepStrictEqual(old.officeAway,state.officeAway) ||
            !write()){db.exec('ROLLBACK');return false;}
          // Pre-activation previews and older demo fixtures have no registered
          // squad snapshot. Finish them without attributing form to the club.
          if(old.officeHome?.active && (!old.awayClub || old.officeAway?.active))
            office.starters.reports.record(id,old.division?'division':'friendly',now,fixtureRosters(old),old.plans,state.result,
              [old.officeClub,old.awayClub],old.division?.visitor);
          db.exec('COMMIT');return true;
        }catch(e){db.exec('ROLLBACK');throw e;}
      }
      return state.schedule && state.result ? registration.finish(id,state,now,write) : write();
    },
    close: () => db.close()
  };
}
