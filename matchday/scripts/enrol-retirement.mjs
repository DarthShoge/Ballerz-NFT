import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {retirementPilot} from '../src/retirement.js';

const [file,mint,year,age,...extra]=process.argv.slice(2);
if (extra.length || !file || !existsSync(file) || !mint || !/^\d+$/.test(year) || !/^\d+$/.test(age))
  throw Error('Use enrol-retirement.mjs existing-sporting.sqlite player-mint current-game-year verified-year-end-age.');
const db=new DatabaseSync(file);
try {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='sporting_players'").get())
    throw Error('Choose the existing sporting database.');
  retirementPilot(db).enrol(mint,Number(year),Number(age));
  console.log('Retirement playtest enrolment recorded.');
} finally {db.close();}
