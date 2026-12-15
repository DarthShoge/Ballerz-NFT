import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {benchmark, settings, summary} from '../scripts/benchmark-clubs.mjs';

test('offline benchmark only accepts known fixtures, disjoint seed blocks and bounded batches', () => {
  assert.equal(settings(['0', 'ai', 'repeat', '200']).count, 200);
  for (const args of [['constructor'], ['../x'], ['mixed', '__proto__'], ['gap', 'equal', 'constructor'],
    ['starter', 'ai', 'baseline', '2', 'ignored'],
    ...['0','-1','1.0','201','1e2','1\n',' 3',''].map(n => ['200','mirror','holdout',n])])
    assert.throws(() => benchmark(args).next(), /Expected scenario/);
  assert.equal(benchmark(['starter','ai','repeat']).next().value.seed, 1001*1234);
  assert.equal(benchmark(['starter','ai','holdout']).next().value.seed, 10001*1234);
});

test('engine control crosses shape with style, restores live play and reconciles both sides', () => {
  const rows = [...benchmark(['starter'])];
  assert.deepEqual(rows, [...benchmark(['200'])].map(row => ({...row, scenario:'starter'})));
  assert.deepEqual(rows.map(r => [r.home.formation,r.home.style]), [
    ['4-4-2','balanced'], ['4-4-2','press'], ['4-3-3','balanced'], ['4-3-3','press']
  ]);
  assert.deepEqual(rows[0].score, [0,0]);
  assert.equal(rows[0].home.shots + rows[0].away.shots, 3);
  for (const row of rows) {
    const {home,away} = row;
    assert.equal(row.seed, 1234);
    assert.ok(row.ballInPlaySeconds > 0);
    assert.equal(home.possession + away.possession, 100);
    assert.equal(away.style, 'counter');
    assert.ok(away.changes.length > 0);
    assert.equal(home.changes.length, 0);
    assert.deepEqual(row.score, [home.goals,away.goals]);
    for (const [a,b] of [[home,away],[away,home]]) {
      assert.equal(a.onTarget, a.goals + b.saves);
      assert.equal(a.saves, a.keeperSaves);
      assert.equal(a.shots, a.onTarget + a.blocked + a.woodwork + a.missed);
      assert.ok(a.finalThird > 0 && a.finalThird <= a.attacks);
      assert.equal(a.appearances, 11 + a.substitutions);
      assert.ok(a.substituteMinutes > 0);
    }
  }
});

test('side swaps retain plans and seeds, with a fixed manager on both sides', () => {
  for (const [mode,flip] of [['fixed','mirror'],['equal','reverse']]) {
    const left = [...benchmark(['gap',mode])], right = [...benchmark(['gap',flip])];
    for (const [i,row] of left.entries()) {
      assert.equal(row.seed, right[i].seed);
      assert.equal(row.home.formation, right[i].away.formation);
      assert.equal(row.home.style, right[i].away.style);
      assert.equal(row.away.style, right[i].home.style);
      assert.equal(row.away.style, mode === 'fixed' ? 'counter' : row.home.style);
      assert.deepEqual(row.away.changes, []);
      assert.deepEqual(right[i].home.changes, []);
    }
  }
});

test('summary counts scores once and separates incomplete matches from played draws', () => {
  const rows = [...benchmark(['mixed','fixed'])];
  const report = summary([...rows,{status:'double-abandonment',score:null}]);
  assert.equal(report.abandoned, 1);
  assert.equal(report.played, 4);
  assert.equal(report.goals, report.home.goals + report.away.goals);
  assert.equal(report.shots, report.home.shots + report.away.shots);
  assert.equal(report.scoreless, report.scores['0–0'] ?? 0);
  assert.equal(summary([{status:'abandoned'}]).goals, null);
  const script = fileURLToPath(new URL('../scripts/benchmark-clubs.mjs',import.meta.url));
  const cli = JSON.parse(execFileSync(process.execPath,[script,'mixed','fixed','--summary'],{encoding:'utf8'}));
  assert.deepEqual(cli.all, summary(rows));
  assert.equal(Object.keys(cli.plans).length, 4);
});

test('skill controls keep the same kickoff plans and seeds', () => {
  for (const scenario of ['shooting','passing','movement','carrying','1000']) {
    const {home,away,seed} = benchmark([scenario]).next().value;
    assert.deepEqual([seed,home.style,away.style], [1234,'balanced','counter']);
    assert.ok(Number.isFinite(home.xg + away.xg));
  }
});
