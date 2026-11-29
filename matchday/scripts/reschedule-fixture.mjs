import { existsSync } from 'node:fs';
import { openStore } from '../src/local-store.js';

const [filename,id,mode,time]=process.argv.slice(2);
if (!filename || !existsSync(filename) || !id || !['delay','postpone'].includes(mode) || !time?.endsWith('Z'))
  throw Error('Use reschedule-fixture.mjs FIXTURE_DB FIXTURE_ID delay|postpone UTC_KICKOFF.');
const store=openStore(filename);
try { console.log(JSON.stringify(store.registration.reschedule(id,mode,Date.parse(time)))); }
finally { store.close(); }
