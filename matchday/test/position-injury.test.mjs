import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {career, developWeek, exposure, fixtureWeeks, referencePlayer, weeksPerYear} from '../scripts/calibrate-careers.mjs';
import {compareInjury} from '../scripts/compare-injury.mjs';

const total = skills => Object.values(skills).reduce((sum, value) => sum + value, 0);
const closeTo = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} vs ${b}`);

test('each injury starts from the healthy v2 career and resumes the ordinary weekly rule', () => {
  for (const position of ['winger', 'keeper']) {
    const seed = 42;
    const reference = career(position, 'regular', seed, {fixed: true});
    const player = referencePlayer(position, seed);
    const idle = exposure(position, 0), full = exposure(position, 90);
    const reading = position === 'keeper' ? ['positioning'] : ['offBall', 'positioning'];
    for (const window of compareInjury(position, seed)) {
      const {age, banked, injured, recovered} = window;
      let ordinary = age > 18 ? reference.seasons[age - 19].skills : Object.fromEntries(
        Object.keys(reference.seasonOne.skills).map(skill => [skill, 45]));
      for (let week = 1; week <= 31; week++) {
        ordinary = developWeek(ordinary, player, age + (week - 1) / weeksPerYear, true, fixtureWeeks.includes(week) ? full : idle);
        if (week === 15) closeTo(total(ordinary), total(banked));
      }
      closeTo(total(ordinary), total(window.healthy));
      assert.equal(window.missedSessions, 16);
      assert.equal(window.missedMinutes, 6 * 90);
      // During rest only physical/technical ageing can reduce banked progress.
      let ageOnly = banked;
      for (let week = 16; week <= 31; week++)
        ageOnly = developWeek(ageOnly, player, age + (week - 1) / weeksPerYear, false, idle, reading);
      assert.deepEqual(injured, ageOnly);
      closeTo(banked.positioning, injured.positioning);
      closeTo(banked.decisions, injured.decisions);
      if (age === 18) assert.deepEqual(injured, banked);
      else assert.ok(total(injured) < total(banked));
      let returned = injured;
      for (let week = 32; week <= 34; week++) {
        returned = developWeek(returned, player, age + (week - 1) / weeksPerYear, true, week === 34 ? full : idle, reading);
      }
      assert.deepEqual(recovered, returned);
      assert.ok(total(window.healthy) > total(window.trainingOnly) && total(window.trainingOnly) > total(injured));
    }
  }
});

test('published study separates the age curve, lost training and missed matches across the cohort', () => {
  const script = fileURLToPath(new URL('../scripts/compare-injury.mjs', import.meta.url));
  const report = JSON.parse(execFileSync(process.execPath, [script], {encoding: 'utf8'}));
  assert.deepEqual(report.seeds, [1, 128]);
  for (const rows of Object.values(report.results)) {
    assert.deepEqual(rows.map(r => r.age), [18, 32, 36]);
    for (const row of rows) {
      assert.ok(Math.abs(row.totalShortfall - row.missedTraining - row.missedMatches) <= .0011);
      assert.equal(row.missedMinutes, 540);
    }
  }
  const {winger, keeper} = report.results;
  assert.equal(winger[0].totalShortfall, 13.406);
  assert.equal(keeper[0].ordinaryAgeing, 0);
  assert.deepEqual(winger[1].changes.healthy, {pace: -3.142, positioning: .237});
  assert.deepEqual(keeper[1].changes.healthy, {handling: 1.404, reflexes: -2.99});
  assert.ok(keeper[2].changes.injured.handling < 0);
});
