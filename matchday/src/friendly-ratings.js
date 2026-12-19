import {clubs, fixtureRosters} from './football.js';
import {computerPlan} from './computer-manager.js';

// The practice opponent starts with pressure. Its usual touchline reviews
// still run at 55, 69 and 80 minutes. No part of the rating scale changes.
export function friendlyPlan(opponent) {
  const plan = computerPlan(opponent);
  if (!plan) throw new Error('Incomplete friendly opponent.');
  return {...plan, tactic:'press'};
}

// Local playtest #229. A fixed scale for both teams at fixture creation.
// Keep thousandths so ability growth works between the whole points shown
// in the squad. Chance creation compounds over many actions per possession.
const creation = new Set(['dribbling','offBall','firstTouch','vision','passing']);
const prevention = new Set(['handling','reflexes','oneOnOnes','tackling','positioning']);

export function friendlyAttributes(p) {
  const template = clubs[0].squad.find(x => x.position === p.position);
  if (!template || !Number.isInteger(p.ability) || p.ability < 0 || p.ability > 1000)
    throw new Error('Invalid friendly player.');
  const attributes = {};
  for (const [key, value] of Object.entries(template.attributes)) {
    const rate = creation.has(key) ? 1 : prevention.has(key) ? 4 : 3;
    const points = (p.profile === key ? 2 : 0) + (p.draftAttributes?0:Math.trunc((p.skillGains?.[key] ?? 0) / 1000));
    const initial=p.draftAttributes?p.draftAttributes[key]*1000:value*750;
    // Only the isolated recruitment cohort carries fractional technical gains
    // straight into new matches. Existing fixtures use their frozen ratings.
    const focused=p.draftAttributes?(p.skillGains?.[key]??0):0;
    const milli = initial + (p.ability - 200) * rate + points * 1000 + focused;
    attributes[key] = p.kind === 'stand-in' ? 1 : Math.max(1, Math.min(20, milli / 1000));
  }
  return attributes;
}

export const rateSquad = roster => Object.fromEntries(roster.map(p => [p.id, friendlyAttributes(p)]));

// Freeze movement with the two rating maps in the same protected database field.
// Its absence identifies an earlier friendly, even if it has not kicked off yet.
export const friendlySetup = (home, away) => ({version:1, movement:2, sides:[home,away]});

// Keep the playing values out of the public rosters. The match centre shows
// the club profile. Preview and kickoff use the same frozen values.
export function playingRosters(state) {
  const teams = fixtureRosters(state);
  if (!state.friendlyRatings) return teams;
  const {version, sides, movement} = state.friendlyRatings;
  if (version !== 1 || (movement !== undefined && movement !== 2) || state.schedule || !state.officeHome?.active ||
      !(state.computerAway ? state.computerRoster : state.officeAway?.active))
    throw new Error('Unexpected friendly ratings.');
  return teams.map((team, side) => ({...team, ...(movement===2 && {friendlyMovement:movement}), squad: team.squad.map(player => {
    if (!Object.hasOwn(sides[side], player.id)) throw new Error('Missing friendly player.');
    const attributes = sides[side][player.id];
    return {...player, attributes, passing:attributes.passing*5, finishing:attributes.finishing*5,
      stamina:attributes.stamina*5, defending:(attributes.handling ?? attributes.tackling)*5};
  })}));
}
