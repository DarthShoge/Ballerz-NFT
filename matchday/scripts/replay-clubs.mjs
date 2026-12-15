// Offline evidence for S03-03 / S03-04. No store, player keys or network.
import assert from 'node:assert/strict';
import {formations,defaultPlan,matchTeams} from '../src/football.js';
import {matchPlayer} from '../src/squad-cover.js';
import {clubStock} from '../src/starter-stock.js';
import {friendlySetup,playingRosters,rateSquad} from '../src/friendly-ratings.js';
import {simulateMatch} from '../src/match-engine.js';
import {startLiveFixture,advanceLiveFixture} from '../src/live-fixture.js';
import {matchReport} from '../src/club-reports.js';
import {reconcile} from '../test-support/match-reconciliation.mjs';

const seeds=Number(process.argv[2]??10);
const mode=process.argv[3]??'friendly';
assert.ok(['friendly','support'].includes(mode) && process.argv.length<=4,'Use friendly or support.');
assert.ok(Number.isInteger(seeds) && seeds>=1 && seeds<=100,'Use 1 to 100 seeds per formation and tactic.');
const rosters=['replay-a','replay-b'].map(id=>clubStock(id));
const [officeHome,officeAway]=rosters.map((roster,i)=>({id:'team-'+i,name:'Team '+i,active:true,squad:roster.map(matchPlayer)}));
const base={officeHome,officeAway,officeClub:officeHome.id,awayClub:officeAway.id,
  friendlyRatings:mode==='support'?friendlySetup(...rosters.map(rateSquad)):{version:1,sides:rosters.map(rateSquad)}};
const teams=playingRosters(base);
const totals={matches:0,awards:[0,0],ratingTies:0,exactTies:0,substitute:0,goals:0,shots:0,nil:0,cards:0,injuries:0};
const json=x=>JSON.parse(JSON.stringify(x));

for(const formation of Object.keys(formations)){
  for(const tactic of ['balanced','press']){
    for(let i=0;i<seeds;i++){
      const plans=teams.map(team=>defaultPlan(team,formation,tactic));
      const matchSeed=(40001+i)*1234;
      let seed=matchSeed;
      const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      const complete=json(simulateMatch(matchTeams(plans,teams),rng));
      const fixture=[formation,tactic,matchSeed].join('-');
      let state={...base,plans,matchSeed};
      startLiveFixture(state,0);
      for(let tick=1;tick<=24 && state.live;tick++){
        advanceLiveFixture(state,tick*1700,{fastForward:true});
        if(tick===3 || tick===8)state=json(state);
      }
      // Avoid writing the entire action history to the console on mismatch.
      assert.ok(JSON.stringify(complete)===JSON.stringify(state.result),fixture);
      try{reconcile(complete);}catch(error){console.error('Reconciliation failed for '+fixture);throw error;}
      const reports=teams.map((_,side)=>matchReport(fixture,'friendly',0,teams,plans,complete,side));
      assert.equal(reports.filter(r=>r.playerOfTheMatch.ours).length,1);
      const award=complete.playerOfTheMatch;
      const top=complete.performances.flat().filter(p=>p.rating===award.rating && p.minutes>0);
      totals.matches++;
      totals.awards[award.side]++;
      totals.ratingTies+=Number(top.length>1);
      totals.exactTies+=Number(top.filter(p=>p.minutes===award.minutes).length>1);
      totals.substitute+=Number(!plans[award.side].xi.includes(award.playerId));
      totals.goals+=complete.score[0]+complete.score[1];
      totals.nil+=Number(complete.score.every(n=>!n));
      totals.shots+=complete.events.length;
      totals.cards+=complete.timeline.filter(e=>['yellow-card','red-card'].includes(e.type)).length;
      totals.injuries+=complete.timeline.filter(e=>e.type==='injury').length;
    }
  }
}
console.log(totals);
