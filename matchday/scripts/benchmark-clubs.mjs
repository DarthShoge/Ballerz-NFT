// Offline controls for #227. No store, manager keys, server, RPC or adjustable engine probabilities.
import {pathToFileURL} from 'node:url';
import {clubs, defaultPlan, formations} from '../src/football.js';
import {friendlyPlan, friendlySetup, playingRosters, rateSquad} from '../src/friendly-ratings.js';
import {computerPlan} from '../src/computer-manager.js';
import {clubStock, stock} from '../src/starter-stock.js';
import {matchPlayer} from '../src/squad-cover.js';
import {advanceLiveFixture, startLiveFixture} from '../src/live-fixture.js';
import {PITCH, attackingX} from '../src/match-pitch.js';

const offsets = {baseline: 0, repeat: 1000, holdout: 10000, validation: 90000};
const levels = [0, 150, 200, 250, 300, 400, 500, 650, 850, 1000];
const interventions = {
  shooting: ['finishing', 'composure'],
  passing: ['passing', 'vision', 'firstTouch', 'decisions'],
  movement: ['offBall'],
  carrying: ['dribbling']
};
const cases = ['starter', 'mixed', 'gap', ...Object.keys(interventions), ...levels.map(String)];
const managers = ['ai', 'fixed', 'mirror', 'equal', 'reverse'];

export function settings(args) {
  const [scenario = 'starter', mode = 'ai', sample = 'baseline', count = '1', model = 'original'] = args;
  if (args.length > 5 || !['original','ratings','friendly','support'].includes(model) ||
      (model !== 'original' && Object.hasOwn(interventions, scenario)) || !cases.includes(scenario) || !managers.includes(mode) ||
      !Object.hasOwn(offsets, sample) || !/^[1-9]\d{0,2}$/.test(count) || +count > 200)
    throw new Error('Expected scenario, manager mode, sample and 1–200 seeds. See the club scoring guide.');
  return {scenario, mode, sample, count: +count, model};
}

const mixed = stock().squads.slice(0, 2);

function playersFor(scenario, side) {
  if (scenario === 'mixed') return mixed[side];
  const players = clubStock(side ? 'eastport-practice' : 'trial');
  const ability = scenario === 'gap' ? [200, 400][side] : Number(scenario);
  return Number.isFinite(ability) ? players.map(p => ({...p, ability})) : players;
}

function squad(players, scenario) {
  return players.map((p, i) => {
    if (!Object.hasOwn(interventions, scenario)) return matchPlayer(p, i);
    const player = matchPlayer(p, i);
    if (p.position === 'GK') return player;
    // Change only the named outfield skills on both teams. Keep the same keepers.
    const stronger = matchPlayer({...p, ability: 300}, i);
    for (const key of interventions[scenario]) {
      player.attributes[key] = stronger.attributes[key];
      if (key === 'passing' || key === 'finishing') player[key] = stronger[key];
    }
    return player;
  });
}

function teamStats(report, index, plan) {
  const side = index ? 'away' : 'home';
  const {stats, performances, timeline, actions, events} = report;
  const attacks = new Set(), finalThird = new Set();
  for (const play of actions) {
    if (play.side !== side || !['pass', 'carry', 'shot'].includes(play.type)) continue;
    attacks.add(play.possession);
    if (attackingX(play.location.x, index) >= PITCH.length * 2/3) finalThird.add(play.possession);
  }
  const shots = events.filter(e => e.side === side);
  const totals = {};
  for (const key of ['possession', 'completedPasses', 'lineBreaks', 'carries', 'shots', 'boxShots',
    'onTarget', 'woodwork', 'saves', 'xg', 'substitutions']) totals[key] = stats[key][index];
  const players = performances[index];
  return {formation: plan.formation, style: plan.tactic, ...totals,
    attacks: attacks.size, finalThird: finalThird.size,
    blocked: shots.filter(e => e.type === 'blocked').length,
    missed: shots.filter(e => e.type === 'miss').length,
    goals: (report.playedScore ?? report.score)[index],
    keeperSaves: players.filter(p => p.position === 'GK').reduce((n,p) => n + p.saves, 0),
    appearances: players.length,
    substituteMinutes: players.filter(p => !plan.xi.includes(p.playerId)).reduce((n,p) => n + p.minutes, 0),
    changes: timeline.filter(e => e.side === side && e.type === 'tactics').map(e => [e.minute, e.text])};
}

function fixture(teams, plans, matchSeed, ai, ratings, model) {
  const [home, away] = teams;
  const state = {officeClub: home.id, officeHome: {...home, active: true}, plans, matchSeed, computerAway: ai,
    ...(ai ? {computerRoster: away} : {awayClub: away.id, officeAway: {...away, active: true}})};
  if (ratings) state.friendlyRatings = model === 'support' ? friendlySetup(...ratings) : {version:1, sides:ratings};
  startLiveFixture(state, 1);
  for (let step = 0; state.live && step < 100; step++)
    advanceLiveFixture(state, 1 + step * 60000, {fastForward: true});
  if (state.live) throw new Error('Incomplete fixture at seed ' + matchSeed);
  const report = state.result;
  const [a, b] = report.playedScore ?? report.score;
  return {seed: matchSeed, engine: report.engineVersion, status: report.kind ?? 'complete',
    score: report.score, scoreless: a + b === 0, ballInPlaySeconds: report.ballInPlaySeconds,
    home: teamStats(report, 0, plans[0]), away: teamStats(report, 1, plans[1])};
}

export function* benchmark(args) {
  const {scenario, mode, sample, count, model} = settings(args);
  const players = [0,1].map(side => playersFor(scenario, side));
  const first = {id: 'trial', name: 'Trial', squad: squad(players[0], scenario)};
  const second = {...clubs[1], squad: squad(players[1], scenario)};
  const ratings = model === 'original' ? null : players.map(rateSquad);
  const opponent = !ratings ? second : playingRosters({officeClub:first.id, officeHome:{...first,active:true},
    computerAway:true, computerRoster:second, friendlyRatings:{version:1,sides:ratings}})[1];
  const opening = ['friendly','support'].includes(model) ? friendlyPlan(opponent) : computerPlan(opponent);
  const flip = mode === 'mirror' || mode === 'reverse';
  for (const formation of ['4-4-2', '4-3-3']) for (const style of ['balanced', 'press']) {
    const teams = [first, second];
    const plans = [defaultPlan(first, formation, style),
      mode === 'equal' || mode === 'reverse' ? defaultPlan(second, formation, style) : opening];
    if (flip) {teams.reverse(); plans.reverse();}
    for (let i = 1; i <= count; i++) {
      const seed = (offsets[sample] + i) * 1234;
      yield {scenario, mode, sample, model,
        ...fixture(teams, plans, seed, mode === 'ai', flip && ratings ? [...ratings].reverse() : ratings, model)};
    }
  }
}

// Compare all ordered pairs. Both clubs have the free squad. Reuse the same
// seeds across pairings and preserve the fixed plans through the final whistle.
export function* formationPairs() {
  const choices = Object.keys(formations).flatMap(f => ['balanced', 'press'].map(t => [f,t]));
  for (const home of choices) for (const away of choices) yield [home, away];
}

export function* formationGames(model, index) {
  if (!['friendly','support'].includes(model) || !Number.isInteger(index) || index<1 || index>100)
    throw Error('Use friendly or support and a seed index from 1 to 100.');
  const players = ['trial','eastport-practice'].map(id=>clubStock(id));
  const teams = players.map((row,i)=>({id:i?'eastport-practice':'trial',
    name:i?'Eastport':'Trial',squad:row.map(matchPlayer)}));
  const ratings = players.map(rateSquad);
  for (const pair of formationPairs()) {
    const plans = teams.map((team,i)=>defaultPlan(team,...pair[i]));
    yield fixture(teams,plans,(50000+index)*1234,false,ratings,model);
  }
}

export function summary(rows) {
  const completed = rows.filter(row => row.status === 'complete');
  const mean = values => values.length ? +(values.reduce((a,b) => a+b, 0) / values.length).toFixed(3) : null;
  const goals = completed.map(row => row.score[0] + row.score[1]);
  const scores = {};
  for (const row of completed) {
    const key = row.score.join('–');
    scores[key] = (scores[key] ?? 0) + 1;
  }
  const sides = {};
  for (const side of ['home', 'away']) {
    const entries = completed.map(row => row[side]);
    const figures = {};
    for (const [key, value] of Object.entries(entries[0] ?? {}))
      if (typeof value === 'number') figures[key] = mean(entries.map(team => team[key]));
    sides[side] = figures;
  }
  // Compare exact totals. Rounding the displayed rates can hide a miss at a boundary.
  const played = completed.length;
  const shots = completed.map(r => r.home.shots + r.away.shots);
  const scoreless = goals.filter(g => g === 0).length;
  function inRange(values, min, max) {
    const total = values.reduce((a,b) => a+b, 0);
    return total >= min*played && total <= max*played;
  }
  const withinScoringRange = played > 0 && inRange(goals,2,3) && inRange(shots,18,30) && scoreless*5 < played;
  return {played, abandoned: rows.length - played, withinScoringRange,
    goals: mean(goals), shots: mean(shots), scoreless, scores, ...sides};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.at(-1) === '--summary') {
    args.pop();
    const rows = [...benchmark(args)];
    const {scenario, mode, sample, model, engine} = rows[0];
    const plans = {};
    const groups = Object.groupBy(rows, ({home, away}) =>
      [home.formation, home.style, 'v', away.formation, away.style].join(' '));
    for (const [key, group] of Object.entries(groups)) plans[key] = summary(group);
    console.log(JSON.stringify({scenario, mode, sample, model, engine, all: summary(rows), plans}, null, 2));
  } else {
    for (const row of benchmark(args)) console.log(JSON.stringify(row));
  }
}
