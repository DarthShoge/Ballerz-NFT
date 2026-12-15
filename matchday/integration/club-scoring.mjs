// Longer offline playtest for #227. Every attempt comes from the live fixture engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {benchmark,summary} from '../scripts/benchmark-clubs.mjs';

for (const [squad, opponent] of [['starter','ai'], ['mixed','ai'], ['starter','equal']]) {
  test('club friendly scoring · ' + squad + ' · ' + opponent, t => {
    const rows = [...benchmark([squad,opponent,'validation','200','support'])];
    const plans = Object.groupBy(rows, r => r.home.formation + ' ' + r.home.style);
    assert.deepEqual(Object.keys(plans).sort(), ['4-3-3 balanced','4-3-3 press','4-4-2 balanced','4-4-2 press']);
    function describe(name, games) {
      const {played,abandoned,goals,shots,scoreless,withinScoringRange} = summary(games);
      t.diagnostic(JSON.stringify({name,played,abandoned,goals,shots,scoreless,withinScoringRange}));
      return {played,withinScoringRange};
    }
    for (const [plan,games] of Object.entries(plans)) {
      assert.deepEqual(games.map(g => g.seed), Array.from({length:200}, (_,i) => (90001+i)*1234));
      assert.ok(describe(plan,games).played > 0);
      for (const {home,away,status,score} of games) {
        if (status === 'complete') assert.deepEqual(score,[home.goals,away.goals]);
        else assert.ok(['abandoned','double-abandonment'].includes(status));
        for (const [team,other] of [[home,away],[away,home]]) {
          assert.equal(team.shots,team.onTarget+team.missed+team.blocked+team.woodwork);
          assert.equal(team.onTarget,team.goals+other.saves);
          assert.equal(team.saves,team.keeperSaves);
          assert.equal(team.appearances,11+team.substitutions);
        }
      }
    }
    assert.equal(describe('combined',rows).withinScoringRange,true);
  });
}
