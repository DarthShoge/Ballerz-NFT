import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair } from '@solana/web3.js';
import { bindTransferPayroll, incomingStatus, requireIncoming } from '../src/incoming-transfers.js';
import { openGrantLedger } from '../src/grant-ledger.js';
import { openStore } from '../src/local-store.js';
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

test('a club in arrears can sell and its buyer wallet aliases stay banned after restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ballerz-transfer-ban-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const fixtureDb = join(dir, 'sporting.sqlite'), saleLedger = join(dir, 'sales.sqlite');
  const store = openStore(fixtureDb);
  const epoch = Date.now() - GAME_YEAR_MS - 1000;
  store.worldStart(epoch);
  store.close();
  const db = new DatabaseSync(fixtureDb);
  const [home, away, alias, sponsor, bbMint, firstTitle, otherTitle, treasury] =
    Array.from({length:8}, () => Keypair.generate().publicKey);
  const market = {genesis:'pilot', treasury, controlGroups:new Map([
    [String(home),'home'], [String(alias),'home'], [String(away),'away']
  ])};
  let ledger = openGrantLedger(saleLedger, market);
  try {
    bindTransferPayroll(db, {saleLedger, genesis:market.genesis, sponsor:String(sponsor),
      bbMint:String(bbMint), wageSettlement:{}, wallets:{[home]:'northbank',[alias]:'northbank',[away]:'eastport'}});
    db.exec(`CREATE TABLE wage_closings(club TEXT, year INTEGER, arrears TEXT);
      INSERT INTO wage_closings VALUES('northbank',1,'10'),('eastport',1,'0');`);
    const outgoing = {seller:home, playerMint:firstTitle, sponsor, bbMint, price:1, wages:0};
    const incoming = {...outgoing, seller:away, playerMint:otherTitle};
    await ledger.register(outgoing, 0);
    await ledger.register(incoming, 0);
    assert.equal(ledger.quote(outgoing, away).price, 1);
    ledger.close();
    ledger = openGrantLedger(saleLedger, market);
    const repay = db.prepare("UPDATE wage_closings SET arrears=? WHERE club='northbank'");
    repay.run('1');
    for (const wallet of [home, alias]) assert.throws(() => ledger.quote(incoming, wallet), /overdue wages/);
    repay.run('0');
    for (const wallet of [home, alias]) assert.equal(ledger.quote(incoming, wallet).price, 1);
  } finally { ledger.close(); db.close(); }
});
