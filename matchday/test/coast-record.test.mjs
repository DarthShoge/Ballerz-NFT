import test from 'node:test';
import assert from 'node:assert/strict';
import {seasonRecord} from '../src/coast-record.js';

const club={active:true,id:'mine'};
function setup(){
  const world={club:'mine',recruitment:true,completed:2,games:[
    {round:1,fixture:'a',sides:['manager','them'],final:{score:[1,0]}},
    {round:2,fixture:'b',sides:['them','manager'],final:{score:[0,1]}},
    {round:3,fixture:'future',sides:['manager','them']}]};
  const p={id:'winger',started:true,minutes:90,goals:1,assists:0,saves:0,rating:7.5};
  const a={club:'mine',fixture:'a',kind:'division',away:false,score:[1,0],players:[p]};
  const b={...a,fixture:'b',away:true,players:[{...p,started:false,minutes:17,rating:8.5},{cover:'emergency'}],
    playerOfTheMatch:{ours:true,id:'winger'}};
  const reports={has:(_,kind,id)=>kind==='division'&&['a','b'].includes(id),get:(_,kind,id)=>id==='a'?a:b};
  return {world,reports,a,b};
}
test('private career highlights use released home and away reports and exclude emergency cover',()=>{
  const {world,reports}=setup();
  assert.deepEqual(seasonRecord(world,club,reports),{through:2,abandoned:[],missing:[],
    players:[{id:'winger',apps:2,starts:1,minutes:107,goals:2,assists:0,saves:0,awards:1,rating:8,best:8.5,bestRound:2,debut:1,firstGoal:1}]});
  for(const who of [null,{...club,id:'rival'},{...club,frozen:true},{...club,active:false}])
    assert.equal(seasonRecord(world,who,null),undefined);
  assert.equal(seasonRecord({...world,recruitment:false},club,null),undefined);
});
test('missing, duplicate, non-league or inconsistent evidence stays missing',()=>{
  for(const invalidate of [s=>s.b.club='other',s=>s.b.kind='friendly',s=>s.b.away=false,
    s=>s.b.players.push(s.a.players[0]),s=>s.b.score=[0,1],s=>s.world.games[1].fixture='a',
    s=>s.b.players[0].minutes=-1,s=>s.world.games[1].fixture='missing']){
    const s=setup();
    invalidate(s);
    const record=seasonRecord(s.world,club,s.reports);
    assert.deepEqual(record.missing,[2]);
    assert.equal(record.players[0].apps,1);
    assert.equal(record.players[0].awards,0);
  }
});
