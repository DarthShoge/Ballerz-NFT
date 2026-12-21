import {publicProfile} from './player-development.js';
import {observedPlayer,assessment} from './scout-view.js';
import {groups} from '../public/player-ratings.js';
import {matchRatings,practiceSide} from './friendly-ratings.js';
import {randomBytes} from 'node:crypto';
import {requireClub as check} from './club-names.js';
import {digest} from './starter-stock.js';
import {grantSettlement} from './player-transfer.js';
import {formationSlots} from './match-formations.js';
import {defaultPlan,matchTeams} from './football.js';
import {simulateMatch} from './match-engine.js';
import {draw,recruitedOpponent} from './recruitment-pool.js';
import {badges,budget,lineup,poolFor,preset,shapes,spent,squad,tactics,validate,validSwap} from '../public/recruitment-rules.js';

const exact=(o,keys)=>o && Object.getPrototypeOf(o)===Object.prototype &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));

export function startDraft(season){
  return {season,shape:'4-4-2',picks:preset('free'),swap:null,game:null};
}
// Illustrate the actual transfer formula without authorising a sale or issuing a title.
export function resaleExamples(claim){
  return [claim/2,claim,claim*1.5].map(price=>({price,
    independent:grantSettlement(price,claim,'independent'),connected:grantSettlement(price,claim,'connected')}));
}
const selected=(t,pool)=>squad(poolFor(pool,t.recruitment.swap),t.recruitment.picks);
function plan(t,team,tactic='balanced'){
  const formation=t.recruitment.shape;
  return {formation,tactic,xi:lineup(formation,formationSlots).xi.map(i=>team[i].id)};
}
// This order is recomputed under the office write lock when Solflare approves it.
function terms(t,pool){
  const {season,shape,picks}=t.recruitment,players=selected(t,pool);
  const badge=t.recruitment.badge??badges[0];
  check(badges.includes(badge));
  return {version:String(t.version),season,badge,formation:shape,spendBB:String(spent(picks)),
    unusedBB:String(budget-spent(picks)),players:players.map(p=>p.name+' '+p.cost+' BB').join(', '),
    offer:digest('draft-v2',season,t.id,badge,shape,players)};
}
function exhibition(t,players,tactic){
  const home={id:t.id,name:'Home',friendlyMovement:2,execution:1,squad:players};
  const away={id:'exhibition',name:'Harbour Vale',friendlyMovement:2,execution:1,
    squad:practiceSide(players,matchRatings(players),recruitedOpponent('exhibition',7))};
  let seed=randomBytes(4).readUInt32LE();
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const {score,stats,kind,performances}=simulateMatch(matchTeams([plan(t,players,tactic),defaultPlan(away,'4-4-2','balanced')],[home,away]),random);
  // Only actual appearances for the trial squad. Never append to league form,
  // development, promise evidence, appearance payments or the receipt queue.
  const appearances=performances[0].map(({playerId,minutes,rating,shots,goals,assists,saves,regains,chancesCreated})=>
    ({playerId,minutes,rating,shots,goals,assists,saves,regains,chancesCreated}));
  return {score,kind,shots:stats.shots,xg:stats.xg,tactic,shape:t.recruitment.shape,picks:t.recruitment.picks,appearances};
}
// Called only inside the manager's isolated season transaction. No roster,
// costs, skill values, match results or seeds are accepted from the browser.
export function recruitment(t,body,save,grade='none'){
  const scouted=grade!=='none';
  const d=t.recruitment;
  check(d && !t.active && !t.round && !t.game && !d.receipt,'This draft is closed.');
  const pool=draw(t.id,t.forecastKey);
  if(body!==undefined){
    check(exact(body,['club','version','action']) && body.club===t.id && body.version===String(t.version),
      'Your squad changed. Reload the draft.');
    const a=body.action;
    if(a?.type==='select'){
      check(exact(a,['type','shape','picks']) && shapes.includes(a.shape) && validate(a.picks),
        'Choose 18 players within the budget and at most two cornerstones.');
      d.picks=a.picks;d.shape=a.shape;
    }else if(a?.type==='shortlist'){
      // Stable draw, zero-based indices. Never accept player attributes or
      // a name as identity. A shortlisting request cannot change the picks.
      check(exact(a,['type','pins']) && Array.isArray(a.pins) && a.pins.length<=18 &&
        new Set(a.pins).size===a.pins.length &&
        a.pins.every(index=>Number.isSafeInteger(index)&&index>=0&&index<162),
        'Shortlist up to 18 players from this draw.');
      d.pins=a.pins;
    }else if(a?.type==='badge'){
      check(exact(a,['type','badge']) && badges.includes(a.badge),'Choose a club badge.');
      d.badge=a.badge;
    }else if(a?.type==='swap'){
      check(scouted && !d.swap && exact(a,['type','pair']) && validSwap(pool,a.pair),'Choose one available potential swap.');
      d.swap=a.pair;
    }else{
      check(!d.game && exact(a,['type','tactic']) && a.type==='play' && typeof a.tactic==='string' &&
        Object.hasOwn(tactics,a.tactic),'Check your exhibition allowance.');
      d.game=exhibition(t,selected(t,pool),a.tactic);
    }
    save(t);
  }
  // Retain an earlier swap privately after dismissal. Never let a guessed pair
  // serve as a query for the hidden high slots.
  const state=scouted?d:{...d,swap:null};
  function visible(source){
    const {range,band,stage,...base}=source;
    const player={...(scouted?source:base),profileRatings:publicProfile(source,scouted||source.cost===0)};
    if(!scouted && !source.cost)for(const k of groups.personality)delete player.profileRatings[k];
    return observedPlayer(player,assessment(player,grade,0,0,range));
  }
  return {state,params:terms(t,pool),...(!body && {pool:pool.map(tiers=>tiers.map(list=>list.map(visible))),formationSlots})};
}

export function signDraft(t,params,now){
  const d=t.recruitment;
  check(d && !d.receipt && !t.active && !t.game && !t.round && !t.bought &&
    t.roster.length===18 && t.roster.every(p=>p.kind==='club-bound' && !p.mint) && validate(d.picks));
  const pool=draw(t.id,t.forecastKey),expected=terms(t,pool);
  check(Object.entries(expected).every(([k,v])=>params[k]===v),'Recruitment changed. Review the players and cost again.');
  const players=selected(t,pool);
  t.roster=players.map(({id,name,age,position,range,cost,role,attributes,profileSeed})=>({
    ...(profileSeed && {profileSeed}),
    id,name,position,age,range,kind:cost?'coast-grant':'club-bound',ability:200,fee:cost,wage:0,profile:role,
    recruitmentBB:cost,draftAttributes:attributes,...(cost && {grantClaimBB:cost})
  }));
  t.rolePlan={...plan(t,players),promises:[],savedAt:now};
  delete d.pins;
  d.receipt={season:d.season,badge:expected.badge,offer:expected.offer,at:now,allowanceBB:budget,
    claims:t.roster.filter(p=>p.grantClaimBB).map(p=>({player:p.id,fundedBB:p.grantClaimBB})),
    spentBB:spent(d.picks),expiredBB:budget-spent(d.picks)};
  t.active=true;
}
