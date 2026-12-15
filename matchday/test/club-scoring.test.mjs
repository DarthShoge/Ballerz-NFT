import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {compare} from '../scripts/formation-playtest.mjs';
import {benchmark, formationGames, formationPairs, settings, summary} from '../scripts/benchmark-clubs.mjs';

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

test('every balanced and pressing formation plays both ways on common seeds and interruptions stay separate',()=>{
  const pairs=[...formationPairs()];
  assert.equal(pairs.length,28*28);
  const keys=new Set(pairs.map(p=>JSON.stringify(p)));
  assert.equal(keys.size,pairs.length);
  for(const [a,b] of pairs)assert.ok(keys.has(JSON.stringify([b,a])));
  for(const [mode,n] of [['unknown',1],['support',0],['friendly',1.5],['friendly',101]])
    assert.throws(()=>formationGames(mode,n).next());
  const previous=formationGames('friendly',1).next().value;
  const first=formationGames('support',1).next().value;
  assert.equal(first.seed,50001*1234);
  assert.equal(first.seed,previous.seed);
  assert.equal(first.home.formation,first.away.formation);
  assert.equal(first.home.style,'balanced');
  const {all,formations}=compare([first,{status:'abandoned'}]);
  assert.equal(all.played,1);
  assert.equal(all.abandoned,1);
  const row=formations[first.home.formation];
  assert.equal(row.appearances,2);
  assert.equal(row.goals,row.conceded);
  assert.equal(row.shots,all.shots);
  assert.equal(row.wins*2+row.draws,2);
});

test('scoring ranges include both endpoints but exclude one in five scoreless and never round into range',()=>{
  const game=(goals,shots)=>({status:'complete',score:[goals,0],home:{shots},away:{shots:0}});
  const ok=rows=>summary(rows).withinScoringRange;
  assert.equal(ok([]),false);
  assert.equal(ok([{status:'abandoned'}]),false);
  for(const [goals,shots] of [[2,18],[3,30]])assert.equal(ok([game(goals,shots)]),true);
  const sample=[game(0,22),...Array(4).fill(game(3,22))];
  assert.equal(ok([...sample,{status:'abandoned'}]),false);
  assert.equal(ok([...sample,game(2,22)]),true);
  for(const [g,s,x,y] of [[2,18,1,18],[3,30,4,30],[2,18,2,17],[3,30,3,31]]){
    const result=summary([...Array(2100).fill(game(g,s)),game(x,y)]);
    assert.equal(result.goals,g);
    assert.equal(result.shots,s);
    assert.equal(result.withinScoringRange,false);
  }
});
