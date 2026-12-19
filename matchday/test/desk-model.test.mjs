import test from 'node:test';
import assert from 'node:assert/strict';
import {deskModel,weekPlan} from '../public/desk-model.js';

function state(n=0){
  const club={id:'bay',name:'Hazel Bay',role:'owner',frozen:false,squad:{
    active:true,players:[],recruitment:{season:'season',at:1000,spentBB:300000,claims:[]},
    rolePlan:{savedAt:1010,formation:'4-3-3',xi:['a']}}};
  const league={club:{...club,active:true},season:'season',recruitment:true,completed:n,
    teams:[{id:'rival',name:'Quay'}],table:[{club:'manager',points:3},{club:'rival',points:0}],
    games:Array.from({length:18},(_,i)=>({round:i+1,sides:i%2?['manager','rival']:['rival','manager'],
      ...(i<n&&{fixture:'fixture'+i,final:{score:[0,2]}})}))};
  return {office:{now:1001,clubs:[club]},league,club};
}
test('week pace never blocks a round or invents a kickoff',()=>{
  const day=86400000;
  assert.deepEqual(weekPlan(1000,1000+day-1,1),{today:1,target:3,remaining:2});
  assert.deepEqual(weekPlan(1000,1000+day,8),{today:2,target:6,remaining:0});
  assert.deepEqual(weekPlan(1000,1000+7*day,8),{today:8,target:18,remaining:10});
});
test('only the matching registered club and season can populate the desk',()=>{
  const {office,league,club}=state();
  assert.throws(()=>deskModel(league,{clubs:[]}));
  club.squad.recruitment.season='other';
  assert.throws(()=>deskModel(league,office));
  league.club.active=false;club.squad.active=false;
  assert.equal(deskModel(league,office).href,'/recruit.html');
  league.club=null;
  assert.equal(deskModel(league,{clubs:[]}).href,'/club.html#registration');
  assert.equal(deskModel(league,{clubs:[],hold:{name:'Bay',handle:'bay'}}).action,'Review registration');
  league.recruitment=false;
  assert.throws(()=>deskModel(league,office));
});
test('form follows venue, office report and match recovery point to the right fixture',()=>{
  const {league,club,office}=state(2);
  club.form=[{kind:'division',fixture:'fixture1',players:[{playerOfTheMatch:true,minutes:90,id:'a'}]}];
  club.squad.players.push({id:'a',name:'Ari',unavailable:'Injured'});
  const model=deskModel(league,office,{teams:[{id:'office:different'}]});
  assert.deepEqual(model.calendar.slice(0,2).map(g=>g.result),['W','L']);
  assert.equal(model.action,'Review starters');
  assert.match(model.lastUrl,/kind=division&fixture=fixture1/);
  assert.match(model.news[0].label,/Ari unavailable/);
  assert.match(model.news[1].label,/Ari named player of the match/);
  assert.ok(!model.work);
  league.games[2].fixture='live';
  assert.equal(deskModel(league,office).href,'/?fixture=live&club=1');
  league.games[1].final.score=null;
  assert.equal(deskModel(league,office).last.result,'–');
});
test('full season preserves access to every report without a nineteenth round',()=>{
  const {league,office}=state(18);
  const model=deskModel(league,office);
  assert.equal(model.next,undefined);
  assert.equal(model.action,'View final table');
  assert.equal(model.news.filter(n=>n.icon==='Fixtures').length,18);
});

test('a league substitute earns a selection question from the actual away score, even after a friendly',()=>{
  const {league,office,club}=state(1);
  const performance={id:'a',started:false,minutes:21,goals:1,assists:0,playerOfTheMatch:true};
  const report={kind:'division',fixture:'fixture0',away:true,score:[2,0],players:[performance]};
  club.form=[{...report,kind:'friendly',players:[{id:'wrong'}]},report];
  club.squad.players=[{id:'a',name:'Anya West'}];
  league.record={through:1,missing:[],players:[{id:'a',goals:1,assists:0,firstGoal:1}]};
  const desk=()=>deskModel(league,office);
  assert.equal(desk().headline,'A start for Anya West?');
  assert.equal(desk().action,'Pick team');
  assert.match(desk().summary,/once in 21 minutes/);
  assert.equal(desk().feature.id,'a');
  assert.match(desk().news[0].label,/Anya West named/);
  performance.started=true;
  assert.match(desk().summary,/first Coast League goal/);
  Object.assign(performance,{goals:2});league.record.players[0].goals=2;
  assert.match(desk().summary,/put 2 past/);
  Object.assign(performance,{goals:0,assists:2});league.record.players[0].assists=2;
  assert.match(desk().summary,/set up 2 goals/);
  for(const patch of [{away:false},{kind:'friendly'},{score:[0,2]},{fixture:'other'},{ruling:'abandoned'},{players:[performance,performance]}]){
    club.form=[{...report,...patch}];assert.equal(desk().feature,undefined);
  }
  club.form=[report];
  league.record.missing=[1];
  assert.equal(desk().feature,undefined);
  league.record.missing=[];
  league.games[1].fixture='next';
  assert.equal(desk().action,'Resume match');
  assert.equal(desk().feature,undefined);
  club.squad.players=[];
  assert.ok(!JSON.stringify(desk().news).includes('undefined'));
});
test('selection questions count goals from the correct end and ignore awarded scores',()=>{
  const {league,office,club}=state(2);
  league.record={through:2,missing:[],players:[]};
  const last=league.games[1];
  club.form=[{fixture:last.fixture,kind:'division',away:false,score:last.final.score,players:[]}];
  const headline=()=>deskModel(league,office).headline;
  league.games[0].final.score=[2,0];
  assert.match(headline(),/break the drought/);
  league.games[0].final.kind='abandoned';
  assert.doesNotMatch(headline(),/break the drought/);
  league.games[0].final={score:[0,2]};
  last.final.score=club.form[0].score=[2,0];
  assert.match(headline(),/back line/);
});
