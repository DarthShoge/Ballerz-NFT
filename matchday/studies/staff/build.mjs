// Render to stdout so the same reviewed study can be opened offline or exercised in Chromium.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {GAME_WEEK_MS} from '../../src/world-clock.js';
import {clubLimit,playerLimit} from '../../src/training-load.js';
import {loadCases} from './capacity.mjs';

export function render() {
  const source = name=>readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n');
  const view = source('view.mjs').replace('__LOAD_CASES__',()=>JSON.stringify(loadCases()));
  const code = source('rehearsal.mjs') + '\n' + view;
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
