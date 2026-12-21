// Local operator only. A recorded decision is separate from club appointment.
import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {coachConsent} from '../src/coach-market.js';

const [file,player,decision]=process.argv.slice(2);
if(!file || !existsSync(file) || !player || !['opt-in','withdraw'].includes(decision))
  throw Error('Usage: node scripts/coach-consent.mjs <local office database> <retired player ID> opt-in|withdraw');
const db=new DatabaseSync(file);
try{
  coachConsent(db,player,decision==='opt-in');
  console.log('Coaching decision recorded. No appointment or token created.');
}finally{db.close();}
