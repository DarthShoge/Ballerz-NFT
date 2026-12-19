import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previousGame,carrySheet} from '../public/team-review.js';
import {formations} from '../src/match-formations.js';
import {tactics} from '../src/football.js';

const id='2d75e825-82bd-42a7-9c9f-a2cef1e9ed3d';
const squad=Array.from({length:11},(_,i)=>({id:String(i),position:i===0?'GK':i<5?'DF':i<9?'MF':'FW'}));
const xi=squad.map(p=>p.id);
const here={id:'new',side:0,teamSheetLocked:false,computerAway:true,ready:[false,true],
  friendlySquad:'first team',division:{round:2,visitor:false},clubs:[{id:'ours',squad}],formations,tactics};
const world={recruitment:true,club:{id:'ours',active:true},completed:1,fixture:here.id,sheetLocked:false,games:[
  {fixture:id,round:1,sides:['previous','manager'],final:{score:[3,1]}},
  {fixture:here.id,round:2,sides:['manager','next']}]};
const old={...here,id,division:{round:1,visitor:true},teamSheetLocked:true,clubReport:true,
  result:{score:[1,3]},plans:[{formation:'4-4-2',tactic:'wing',xi,markingTargets:{1:{kind:'player',id:'rival'}},
    duties:{10:'attack'},setPieces:{corners:'9'},playerInstructions:{4:{pressing:'more'}}},{private:true}]};

test('carry a league kickoff sheet from the right side only, dropping marking assignments',()=>{
  assert.equal(previousGame(world,here),world.games[0]);
  const plan=carrySheet(world,here,old);
  const {markingTargets,...expected}=old.plans[0];
  assert.deepEqual(plan,expected);
  plan.xi.reverse();
  assert.equal(old.plans[0].xi[0],'0');
});
test('a friendly, wrong club, changed draw, lock or incomplete report cannot replace the current XI',()=>{
  for(const patch of [{side:1},{teamSheetLocked:true},{result:{}},{live:{}},{division:null},{computerAway:false}]){
    assert.equal(carrySheet(world,{...here,...patch},old),null);
  }
  for(const patch of [{club:{id:'other'}},{completed:0},{sheetLocked:true},{recruitment:false},
    {games:[...world.games,world.games[0]]},{games:[{...world.games[0],fixture:'../another'},world.games[1]]}]){
    assert.equal(carrySheet({...world,...patch},here,old),null);
  }
  for(const patch of [{side:1},{teamSheetLocked:false},{division:{round:2,visitor:true}},{division:null},
    {result:{score:[3,1]}},{clubReport:false},{clubs:[{id:'theirs'}]},{id:'another'},{result:null}]){
    assert.equal(carrySheet(world,here,{...old,...patch}),null);
  }
});
test('do not partially restore missing players, emergency cover or stale positions',()=>{
  for(const patch of [{position:'MF'},{id:'different'},{cover:true},{unavailable:'injury'}]){
    const players=[{...squad[0],...patch},...squad.slice(1)];
    assert.equal(carrySheet(world,{...here,clubs:[{id:'ours',squad:players}]},old),null);
  }
});
