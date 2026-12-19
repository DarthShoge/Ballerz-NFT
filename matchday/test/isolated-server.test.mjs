import test from 'node:test';
import assert from 'node:assert/strict';
import {serverEnv} from '../test-support/isolated-server.js';

test('browser rehearsal servers cannot inherit operator settings from a developer shell',()=>{
  const env=serverEnv({BALLERZ_LISTING_SPONSOR:'payer',BALLERZ_LOAN_OPERATOR:'operator',
    BALLERZ_DIVISION_DIR:'real',FIXTURE_DB:'real',WORLD_START_UTC:'other',HOST:'0.0.0.0',PORT:'8080',
    NODE_OPTIONS:'--require=override',TZ:'Europe/London',SystemRoot:'windows'});
  assert.deepEqual(env,{HOST:'127.0.0.1',PORT:'0',TZ:'Europe/London',SystemRoot:'windows'});
});
