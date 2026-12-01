// S14-04 synthetic reference cohort. Runs offline against public reference inputs.
import {pathToFileURL} from 'node:url';
import {weeklyExperience} from '../src/league-experience.js';
import {GAME_WEEK_MS, GAME_YEAR_MS} from '../src/world-clock.js';
import {retirementPercentages} from '../src/retirement.js';

export const version = 'reference-careers-v2';
export const weeksPerYear = GAME_YEAR_MS / GAME_WEEK_MS;
const initialAge = 18;
const initialAbility = 180;
const ceiling = 720;
const fixedRetirementAge = 41;
const workloads = {reserve: 0, substitute: 30, regular: 90};
const paths = Object.keys(workloads).concat('injured', 'fixed');
export const fixtureWeeks = Array.from({length: 18}, (_, i) => 1 + i * 3);
const positions = {
  winger: {
    physical: 'pace', technical: 'crossing', reading: 'offBall', family: 'wideForward', role: 'winger',
    physicalTurn: 27, technicalTurn: 32, retirementStart: 32
  },
  keeper: {
    physical: 'reflexes', technical: 'handling', reading: 'positioning', family: 'goalkeeper', role: 'goalkeeper',
    physicalTurn: 28, technicalTurn: 35, retirementStart: 35
  }
};

export function exposure(position, minutes) {
  if (!minutes) return weeklyExperience([]);
  const {family, role} = positions[position];
  return weeklyExperience([{family, role, playedMs: minutes * 60000}]);
}

export function referencePlayer(position, seed) {
  // Mulberry32. All copies draw aptitude, ageing offset and retirement in the
  // same order, so missing matches cannot change the draws for a given seed.
  let state = seed;
  function uniform() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  }
  const uptake = .9 + .2 * uniform();
  const ageOffset = 2 * uniform() - 1;
  const firstRetirementAge = positions[position].retirementStart;
  // The terminal year has probability one.
  const retirementYear = retirementPercentages.findIndex(percent => uniform() < percent / 100);
  return {position, uptake, ageOffset, retirementAge: firstRetirementAge + retirementYear};
}

const totalAbility = skills => Object.values(skills).reduce((sum, value) => sum + value, 0);

export function developWeek(skills, profile, age, trained, experience, readingSkills = [positions[profile.position].reading], abilityCeiling = ceiling) {
  const {physical, technical, physicalTurn, technicalTurn} = positions[profile.position];
  const maturity = age - profile.ageOffset;
  const learning = Math.max(.20, 1 - .046 * Math.max(0, maturity - 24));
  const headroom = Math.min(1, Math.max(0, abilityCeiling - totalAbility(skills)) / 120);
  const gain = learning * profile.uptake * headroom;
  const change = {
    [physical]: -.00065 * skills[physical] * Math.max(0, maturity - physicalTurn),
    [technical]: -.00012 * skills[technical] * Math.max(0, maturity - technicalTurn)
  };
  for (const skill of readingSkills) change[skill] = 0;
  change.decisions = 0;
  if (trained) {
    change[physical] += .10 * gain;
    change[technical] += (.14 + .12) * gain; // team training plus one focused session
    for (const skill of readingSkills) change[skill] += .08 * gain / readingSkills.length;
    change.decisions += .04 * gain;
  }
  for (const role of experience.roles) {
    const points = gain * .96 * role.creditedMs / (90 * 60000);
    for (const skill of role.skills) change[skill] += points / role.skills.length;
  }

  // Apply net declines first. Scale positive changes together so attributes
  // stay nonnegative and the total fits within the committed ceiling.
  const next = {...skills};
  for (const skill of Object.keys(next)) next[skill] = Math.max(0, skills[skill] + Math.min(0, change[skill]));
  const growth = Object.values(change).reduce((sum, delta) => sum + Math.max(0, delta), 0);
  const scale = growth ? Math.min(1, Math.max(0, abilityCeiling - totalAbility(next)) / growth) : 0;
  for (const skill of Object.keys(next)) next[skill] += scale * Math.max(0, change[skill]);
  return next;
}

export function career(position, workload, seed, {injured = false, fixed = false} = {}) {
  if (!Object.hasOwn(positions, position) || !Object.hasOwn(workloads, workload) ||
      !Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) {
    throw Error('Choose a reference position, workload and positive 32-bit seed.');
  }
  const player = referencePlayer(position, seed);
  const {physical, technical, reading} = positions[position];
  const retirementAge = fixed ? fixedRetirementAge : player.retirementAge;
  const match = exposure(position, workloads[workload]);
  const idle = exposure(position, 0);
  const startingContribution = initialAbility / 4;
  let skills = {
    [physical]: startingContribution, [technical]: startingContribution,
    [reading]: startingContribution, decisions: startingContribution
  };
  let peak = initialAbility;
  let peakAge = initialAge;
  const seasons = [];
  for (let startAge = initialAge; startAge < retirementAge; startAge++) {
    let minutes = 0, sessions = 0, missedFixtures = 0;
    for (let week = 1; week <= weeksPerYear; week++) {
      const age = startAge + (week - 1) / weeksPerYear;
      const fixture = fixtureWeeks.includes(week);
      const available = !(injured && startAge === initialAge && week >= 16 && week <= 31);
      const experience = fixture && available ? match : idle;
      skills = developWeek(skills, player, age, available, experience);
      if (available) sessions++;
      if (fixture && !available) missedFixtures++;
      minutes += experience.creditedMs / 60000;
      const ability = totalAbility(skills);
      if (ability > peak) {
        peak = ability;
        peakAge = startAge + week / weeksPerYear;
      }
    }
    seasons.push({age: startAge + 1, ability: totalAbility(skills), skills, minutes, sessions, missedFixtures});
  }
  return {position, workload, seed, injured, fixed, retirementAge, seasonOne: seasons[0], peak, peakAge, seasons};
}

function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = quantile => {
    const index = Math.max(0, Math.ceil(sorted.length * quantile) - 1);
    return Number(sorted[index].toFixed(2));
  };
  return {min: at(0), p10: at(.1), median: at(.5), p90: at(.9), max: at(1)};
}

function matchedPaths(position, seed) {
  return {
    reserve: career(position, 'reserve', seed),
    substitute: career(position, 'substitute', seed),
    regular: career(position, 'regular', seed),
    injured: career(position, 'regular', seed, {injured: true}),
    fixed: career(position, 'regular', seed, {fixed: true})
  };
}

function meetsSeasonTargets({reserve, substitute, regular}) {
  const [bench, sub, starter] = [reserve, substitute, regular].map(copy => Math.round(copy.seasonOne.ability));
  return bench >= 200 && bench <= 210 && bench < sub && sub < starter && starter >= 215 && starter <= 230;
}

export function calibration(seeds) {
  if (!seeds.length || new Set(seeds).size !== seeds.length) throw Error('Supply distinct seeds for the paired cohort.');
  const results = {};
  for (const position of Object.keys(positions)) {
    const cohort = seeds.map(seed => matchedPaths(position, seed));
    const summaries = {};
    for (const path of paths) {
      const cases = cohort.map(copies => copies[path]);
      summaries[path] = {
        seasonOne: distribution(cases.map(copy => copy.seasonOne.ability)),
        peak: distribution(cases.map(copy => copy.peak)),
        peakAge: distribution(cases.map(copy => copy.peakAge)),
        retirementAge: distribution(cases.map(copy => copy.retirementAge)),
        reached648: cases.filter(copy => copy.peak >= 648).length
      };
    }
    results[position] = {
      paths: summaries,
      matchedSeasonTargets: cohort.filter(meetsSeasonTargets).length,
      seasonOneInjuryLoss: distribution(cohort.map(({regular, injured}) => regular.seasonOne.ability - injured.seasonOne.ability))
    };
  }
  return {version, initialAge, initialAbility, ceiling, fixtureWeeks, fixedRetirementAge, seeds, results};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 2 && args[0] === '--seed' && /^[1-9]\d*$/.test(args[1]))) {
    throw Error('Use node scripts/calibrate-careers.mjs [--seed NUMBER].');
  }
  const seeds = args.length ? [Number(args[1])] : Array.from({length: 128}, (_, i) => i + 1);
  const report = calibration(seeds);
  if (args.length) {
    report.trajectories = Object.fromEntries(Object.keys(positions).map(position => [position, matchedPaths(position, seeds[0])]));
  }
  console.log(JSON.stringify(report, null, 2));
}
