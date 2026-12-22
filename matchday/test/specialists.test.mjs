import test from 'node:test';
import assert from 'node:assert/strict';
import {specialistDesk,bookSpecialist,staffFunds,activeScout} from '../src/specialists.js';
import {GAME_WEEK_MS} from '../src/world-clock.js';
import {rates} from '../public/staff-terms.js';
import {trainingHold} from '../src/training-squads.js';

test('scout coverage ignores legacy, expired, inherited and invalid appointment records',()=>{
  const order={id:'diallo',owner:'owner',epoch:1,season:'s',week:100,at:110,ref:'ref',report:{},
    scouting:{coverage:'generational',qualification:'Senior'}};
  const read=(changes={},now=120)=>activeScout({active:true,recruitment:{season:'s',receipt:{}},
    staffOrders:[{...order,...changes}]},'owner',1,100,now);
  assert.equal(read().grade,'generational');
  assert.equal(read({},100+GAME_WEEK_MS),undefined);
  for(const change of [{scouting:undefined},{scouting:{qualification:'Qualified',coverage:'generational'}},
    {owner:'other'},{epoch:0},{season:'old'},{at:130},{cancelled:115},{ref:undefined},{report:undefined}]){
    assert.equal(read(change),undefined);
  }
});

test('fixture buffers, minute ceilings and reserved rest days override delegation',()=>{
  const choices={minutes:'90',rest:'3'};
  assert.match(trainingHold(choices,0,0,1000,90),/fixture/);
  assert.match(trainingHold(choices,0,26000000,null,90),/rest/);
  assert.match(trainingHold(choices,0,0,null,91),/workload/);
  assert.equal(trainingHold(choices,0,0,14000000,90),undefined);
});

test('low-income staff budgets exclude protected amounts and freeze on arrears',()=>{
  assert.equal(staffFunds({income:500,wages:200,restricted:100}),200);
  assert.equal(staffFunds({income:150,wages:200}),0);
  assert.equal(staffFunds({income:900,arrears:1}),0);
  assert.equal(staffFunds({income:900,cap:150}),150);
  assert.equal(staffFunds({income:NaN}),0);
  assert.deepEqual(rates(150),{job:150,week:270,season:12480});
});

test('all seven specialists use squad evidence and failed delivery leaves no debit',()=>{
  const players=['GK','DF','MF','FW','FW'].map((position,i)=>({
    id:String(i),name:'Player '+i,age:20+i,position,
    assessment:{technical:3,potential:4,potentialStars:[3,5]}
  }));
  const history=[{score:[1,2],players:[{id:'1',minutes:85}]}];
  const team=()=>({active:true,version:1,recruitment:{season:'s',receipt:{}}});
  const desk=specialistDesk(team(),'owner',0,0,123,players,history);
  const reports=new Set();
  for(const offer of desk.offers){
    const t=team();
    assert.equal(offer.status,'Available');
    assert.ok(offer.evidence);
    const deliver=roster=>bookSpecialist(t,desk,offer.terms,'owner',0,123,roster,history);
    assert.throws(()=>deliver([]));
    assert.equal(t.staffOrders,undefined);
    deliver(players);
    const {report,fee}=t.staffOrders[0];
    assert.equal(fee,offer.fee);
    if(offer.id==='walker')assert.match(report.text,/3–5/);
    if(offer.id==='reed')assert.match(report.text,/85 minutes/);
    if(offer.id==='bellini')assert.match(report.text,/conceded 2/);
    reports.add(report.text);
  }
  assert.equal(reports.size,7);
});
