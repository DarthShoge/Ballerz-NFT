import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { incomingStatus, requireIncoming } from '../src/incoming-transfers.js';
import { GAME_YEAR_MS } from '../src/world-clock.js';

test('the receiving club must clear all completed wage years, down to the last BB', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE world_clock(id INTEGER PRIMARY KEY, start_at INTEGER);
      INSERT INTO world_clock VALUES (1,0);
      CREATE TABLE wage_closings(club TEXT, year INTEGER, arrears TEXT, PRIMARY KEY(club,year));`);
    const save = db.prepare('INSERT OR REPLACE INTO wage_closings VALUES(?,?,?)');
    const status = club => incomingStatus(db, club, 2 * GAME_YEAR_MS, true);
    save.run('eastport', 2, '0');
    assert.throws(() => requireIncoming(status('eastport')), /completed wage years/);
    save.run('northbank', 1, '0');
    save.run('northbank', 2, '0');
    save.run('eastport', 1, '9007199254740993');
    save.run('eastport', 2, '10');
    assert.equal(status('eastport').overdueBB, '9007199254741003');
    requireIncoming(status('northbank'));
    save.run('eastport', 1, '0');
    save.run('eastport', 2, '1');
    assert.throws(() => requireIncoming(status('eastport')), /overdue wages/);
    save.run('eastport', 2, '0');
    assert.deepEqual(status('eastport'), {status:'eligible', overdueBB:'0'});
  } finally { db.close(); }
});
