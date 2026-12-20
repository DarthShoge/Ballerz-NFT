import test from 'node:test';
import assert from 'node:assert/strict';
import {technicalFit} from '../public/technical-fit.js';
import {assistantXI} from '../src/coast-assistant.js';
import {draw,recruitedOpponent} from '../src/recruitment-pool.js';
import {matchRatings,practiceSide} from '../src/friendly-ratings.js';
import {preset,squad,shapes} from '../public/recruitment-rules.js';
import {choosePlay,releaseCost} from '../src/match-decisions.js';
import {clubs,defaultPlan,validatePlan} from '../src/football.js';
import {playTrial} from '../scripts/coast-study.mjs';

test('practice scales every position to the available squad with no writes to either club',()=>{
  const opposition=recruitedOpponent('trial',7);
  for(const type of ['free','spread','finish','back']){
    const home=squad(draw('club'),preset(type));
    const unchanged=structuredClone([home,opposition]);
    const practice=practiceSide(home,matchRatings(home),opposition);
    assert.deepEqual([home,opposition],unchanged);
    for(const p of practice){
      const peers=home.filter(x=>p.position===x.position);
      for(const [key,value] of Object.entries(p.attributes)){
        const average=peers.reduce((sum,x)=>sum+x.attributes[key],0)/peers.length;
        assert.ok(Math.abs(value-Math.max(1,average*.95))<1e-8);
      }
    }
    const roster=home.map(p=>({...p,ability:200,draftAttributes:p.attributes}));
    for(const formation of shapes){
      const plan=assistantXI(roster,{}, {formation,tactic:'press'});
      const {xi,tactic}=plan;
      assert.ok(!validatePlan({squad:roster},{formation,xi,tactic}));
      assert.equal(assistantXI(roster.filter(p=>p.position!=='GK'),{},plan),null);
    }
  }
});

test('pressure and quick release interact with the passer and receiver at fixed geometry',()=>{
  const passer={...clubs[0].squad[1],x:27,y:28,condition:100};
  const receiver={...clubs[0].squad[6],x:32,y:34,condition:100};
  const defender={...clubs[1].squad[4],x:25,y:28,condition:100};
  const run=(tempo,touch,pressed=true)=>{
    const target={...receiver,attributes:{...receiver.attributes,firstTouch:touch}};
    const team={players:[passer,target],tempo,execution:1,buildUp:'mixed'};
    const play=choosePlay(passer,team,[{...defender,x:pressed?25:8}],{side:0,chainLength:1},()=>.99);
    assert.equal(play.type,'pass');
    return play.control;
  };
  const cost=(touch,press)=>run('normal',touch,press)-run('quick',touch,press);
  assert.ok(cost(8,true)>cost(16,true));
  assert.equal(cost(8,false),0);
  assert.ok(releaseCost({passing:8,decisions:10},receiver.attributes,1)>
    releaseCost({passing:16,decisions:10},receiver.attributes,1));
  assert.match(technicalFit([receiver],'quick','direct',6),/6 offsides/);
  assert.match(technicalFit([receiver],'normal','direct'),/stay onside/);
});

test('direct play does not repeatedly select clearly offside runners against a high line',()=>{
  let before=0,after=0;
  for(let i=1;i<=10;i++){
    const teams=[{id:'a',squad:squad(draw('practice-'+i),preset('free')),friendlyMovement:2},
      {id:'b',squad:recruitedOpponent('exhibition',7),friendlyMovement:2}];
    const plans=[{...defaultPlan(teams[0],'4-4-2'),tempo:'quick',buildUp:'direct'},
      defaultPlan(teams[1],'4-4-2','gegenpress')];
    before+=playTrial(teams,plans,i).stats.offsides[0];
    after+=playTrial(teams.map(t=>({...t,execution:1})),plans,i).stats.offsides[0];
  }
  assert.ok(before>50 && after<before/2 && after>0,{before,after});
});
