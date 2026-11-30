// S15-01. Each comparison starts from a continuously trained, healthy copy.
import {pathToFileURL} from 'node:url';
import {developWeek, exposure, fixtureWeeks, referencePlayer, version, weeksPerYear} from './calibrate-careers.mjs';

const ages = [18, 32, 36];
const lastWeek = 31;
const recoveryWeek = 34; // First full fixture after returning to training in week 32.
const controls = ['healthy', 'trainingOnly', 'injured'];
const total = skills => Object.values(skills).reduce((sum, value) => sum + value, 0);

export function compareInjury(position, seed) {
  if (!['winger', 'keeper'].includes(position) || !Number.isInteger(seed) || seed < 1 || seed > 0xffffffff)
    throw Error('Choose a reference position and a positive 32-bit seed.');
  const player = referencePlayer(position, seed);
  const fullMatch = exposure(position, 90);
  const idle = exposure(position, 0);
  const reading = position === 'winger' ? ['offBall', 'positioning'] : ['positioning'];
  let healthy = position === 'winger'
    ? {pace: 45, crossing: 45, offBall: 22.5, positioning: 22.5, decisions: 45}
    : {reflexes: 45, handling: 45, positioning: 45, decisions: 45};
  const windows = [];
  // Hold survival constant to compare attributes even at ages beyond an
  // individual seed's retirement. Keep the healthy history between windows.
  for (let age = 18; age <= ages.at(-1); age++) {
    let trial;
    for (let week = 1; week <= weeksPerYear; week++) {
      const weekAge = age + (week - 1) / weeksPerYear;
      const match = fixtureWeeks.includes(week) ? fullMatch : idle;
      if (week === 16 && ages.includes(age)) {
        trial = {age, banked: healthy, trainingOnly: healthy, injured: healthy, missedSessions: 0, missedMinutes: 0};
      }
      healthy = developWeek(healthy, player, weekAge, true, match, reading);
      if (!trial) continue;
      if (week <= lastWeek) {
        trial.trainingOnly = developWeek(trial.trainingOnly, player, weekAge, true, idle, reading);
        trial.injured = developWeek(trial.injured, player, weekAge, false, idle, reading);
        trial.missedSessions++;
        trial.missedMinutes += match.creditedMs / 60000;
        if (week === lastWeek) trial.healthy = healthy;
      } else {
        trial.recovered = developWeek(trial.recovered ?? trial.injured, player, weekAge, true, match, reading);
        if (week === recoveryWeek) {
          windows.push(trial);
          trial = undefined;
        }
      }
    }
  }
  return windows;
}

export function injuryCohort() {
  const sampleSize = 128;
  const results = {};
  for (const position of ['winger', 'keeper']) {
    const runs = Array.from({length: sampleSize}, (_, i) => compareInjury(position, i + 1));
    const tracked = position === 'winger' ? ['pace', 'positioning'] : ['handling', 'reflexes'];
    results[position] = ages.map((age, index) => {
      const windows = runs.map(run => run[index]);
      const mean = measure => Number((windows.reduce((sum, w) => sum + measure(w), 0) / sampleSize).toFixed(3));
      const changes = Object.fromEntries(controls.map(control => [control, Object.fromEntries(
        tracked.map(skill => [skill, mean(w => w[control][skill] - w.banked[skill])]))]));
      return {age, changes, missedSessions: windows[0].missedSessions, missedMinutes: windows[0].missedMinutes,
        ordinaryAgeing: mean(w => total(w.injured) - total(w.banked)),
        missedTraining: mean(w => total(w.trainingOnly) - total(w.injured)),
        missedMatches: mean(w => total(w.healthy) - total(w.trainingOnly)),
        totalShortfall: mean(w => total(w.healthy) - total(w.injured)),
        changeAfterReturn: mean(w => total(w.recovered) - total(w.injured))};
    });
  }
  return {calibration: version, seeds: [1, sampleSize], injuryWeeks: [16, lastWeek], recoveryWeek, results};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(injuryCohort(), null, 2));
}
