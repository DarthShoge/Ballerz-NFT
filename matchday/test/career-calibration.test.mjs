import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {career, developWeek} from '../scripts/calibrate-careers.mjs';
import {weeklyExperience} from '../src/league-experience.js';

const script = fileURLToPath(new URL('../scripts/calibrate-careers.mjs', import.meta.url));
const winger = {position: 'winger', uptake: 1, ageOffset: 0};
const fresh = {pace: 45, crossing: 45, offBall: 45, decisions: 45};
const idle = weeklyExperience([]);
const total = skills => Object.values(skills).reduce((sum, value) => sum + value, 0);
const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} vs ${expected}`);

test('weekly growth credits completed work and uses capped role experience', () => {
  assert.deepEqual(developWeek(fresh, winger, 18, false, idle), fresh);
  const trained = developWeek(fresh, winger, 18, true, idle);
  closeTo(total(trained), 180.48);
  closeTo(trained.crossing, 45.26);
  for (const [minutes, gain] of [[30, .32], [90, .96], [120, .96]]) {
    const experience = weeklyExperience([{family: 'wideForward', role: 'winger', playedMs: minutes * 60000}]);
    const played = developWeek(fresh, winger, 18, true, experience);
    closeTo(played.offBall - trained.offBall, gain / 2);
    closeTo(played.decisions - trained.decisions, gain / 2);
    assert.equal(played.crossing, trained.crossing);
    assert.equal(played.pace, trained.pace);
  }
  assert.equal(total(fresh), 180);
});

test('ability tapers near the ceiling and position changes which attributes age first', () => {
  const near = {pace: 179, crossing: 180, offBall: 180, decisions: 180};
  const advanced = total(developWeek(near, winger, 18, true, idle));
  assert.ok(advanced > 719 && advanced < 719.48);
  const max = {...near, pace: 180};
  assert.deepEqual(developWeek(max, winger, 18, true, idle), max);
  const keeper = {position: 'keeper', uptake: 1, ageOffset: 0};
  const keeperSkills = {reflexes: 45, handling: 45, positioning: 45, decisions: 45};
  assert.deepEqual(developWeek(keeperSkills, keeper, 28, false, idle), keeperSkills);
  closeTo(developWeek(keeperSkills, keeper, 29, false, idle).reflexes, 45 * (1 - .00065));
  assert.equal(developWeek(keeperSkills, keeper, 35, false, idle).handling, 45);
  closeTo(developWeek(keeperSkills, keeper, 36, false, idle).handling, 45 * (1 - .00012));
  const agedWinger = developWeek(fresh, winger, 34, false, idle);
  const agedKeeper = developWeek(keeperSkills, keeper, 34, false, idle);
  assert.ok(agedWinger.pace < agedKeeper.reflexes && agedKeeper.reflexes < 45);
  assert.ok(agedWinger.crossing < 45);
  assert.equal(agedKeeper.handling, 45);
  assert.equal(agedKeeper.positioning, 45);
  assert.equal(agedWinger.decisions, 45);
});

test('one seed replays all five matched careers with six missed fixtures and ordinary recovery', () => {
  const replay = JSON.parse(execFileSync(process.execPath, [script, '--seed', '42'], {encoding: 'utf8'}));
  for (const position of ['winger', 'keeper']) {
    const {reserve, substitute, regular, injured, fixed} = replay.trajectories[position];
    assert.deepEqual(regular, career(position, 'regular', 42));
    assert.deepEqual([reserve, substitute, regular].map(c => c.seasonOne.minutes), [0, 540, 1620]);
    assert.deepEqual([reserve, substitute, regular].map(c => c.seasonOne.sessions), [52, 52, 52]);
    assert.deepEqual([injured.seasonOne.missedFixtures, injured.seasonOne.minutes, injured.seasonOne.sessions], [6, 1080, 36]);
    assert.equal(injured.retirementAge, regular.retirementAge);
    assert.equal(substitute.retirementAge, regular.retirementAge);
    assert.equal(reserve.retirementAge, regular.retirementAge);
    assert.equal(fixed.retirementAge, 41);
    assert.deepEqual(fixed.seasons.slice(0, regular.seasons.length), regular.seasons);
    const missedFraction = (regular.seasonOne.ability - injured.seasonOne.ability) / (regular.seasonOne.ability - 180);
    closeTo(missedFraction, (16 * .48 + 6 * .96) / (52 * .48 + 18 * .96));
    closeTo(injured.seasons[1].ability - injured.seasonOne.ability, regular.seasons[1].ability - regular.seasonOne.ability);
    for (const path of [reserve, substitute, regular, injured, fixed]) {
      assert.ok(path.peak <= 720 && path.peakAge <= path.retirementAge);
      for (const season of path.seasons) {
        closeTo(total(season.skills), season.ability);
        assert.ok(season.ability <= path.peak && Object.values(season.skills).every(v => v >= 0));
      }
    }
  }
});

test('published cohort meets the matched season bands and reproduces the career distribution', () => {
  const report = JSON.parse(execFileSync(process.execPath, [script], {encoding: 'utf8'}));
  assert.equal(report.version, 'reference-careers-v2');
  assert.deepEqual(report.seeds, Array.from({length: 128}, (_, i) => i + 1));
  for (const [position, reaches, median] of [['winger', 70, 648.99], ['keeper', 96, 655.57]]) {
    const result = report.results[position];
    assert.equal(result.matchedSeasonTargets, 128);
    assert.equal(result.paths.regular.reached648, reaches);
    assert.equal(result.paths.regular.peak.median, median);
    assert.ok(result.paths.regular.peak.p10 < median && median < result.paths.regular.peak.p90);
    assert.equal(result.seasonOneInjuryLoss.median, 13.44);
  }
  assert.throws(() => career('keeper', 'regular', 0), /seed/);
});

test('replication cohort reproduces the approved age-28 playtest comparison', () => {
  for (const [position, expected] of [['winger', 277], ['keeper', 381]]) {
    let reaches = 0;
    for (let seed = 129; seed <= 640; seed++) {
      if (career(position, 'regular', seed).peak >= 648) reaches++;
    }
    assert.equal(reaches, expected);
  }
});
