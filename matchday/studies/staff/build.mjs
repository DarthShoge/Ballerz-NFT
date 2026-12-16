// Render to stdout so the same reviewed study can be opened offline or exercised in Chromium.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {GAME_WEEK_MS} from '../../src/world-clock.js';
import {clubLimit,playerLimit} from '../../src/training-load.js';
import {loadCases} from './capacity.mjs';
import {demandExamples} from './demand.mjs';

export function render() {
  const source = name=>readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n');
  const view = source('view.mjs')
    .replace('__LOAD_CASES__',()=>JSON.stringify(loadCases()))
    .replace('__DEMAND_CASES__',()=>JSON.stringify(demandExamples()));
  // The offline page already includes rehearsal.mjs. Supply the production
  // week length here so the calendar needs no imports from a file:// URL.
  const calendar = source('calendar.mjs')
    .replace("import {GAME_WEEK_MS} from '../../src/world-clock.js';",'const GAME_WEEK_MS='+GAME_WEEK_MS+';')
    .replace("import {jobs,quote,rehearsal,orderCost} from './rehearsal.mjs';",'');
  const code = [source('rehearsal.mjs'),source('handover.mjs'),calendar,view].join('\n');
  if (/<\/script/i.test(code)) throw Error('Unexpected script boundary');
  const digest = createHash('sha256').update(code).digest('base64');
  return source('template.html')
    .replace('__WEEK_HOURS__',String(GAME_WEEK_MS/3_600_000))
    .replace('__CLUB_LIMIT__',String(clubLimit))
    .replace('__PLAYER_LIMIT__',String(playerLimit))
    .replace('__HASH__',digest)
    .replace('__CODE__',()=>code);
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) process.stdout.write(render());
