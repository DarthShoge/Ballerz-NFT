import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,a,b,m,addr,activeClub} from '../test-support/club-office.mjs';
import {candidates,hireTerms,payrollCap} from '../public/staff-market-rules.js';
import {facilities,buildTerms,goals} from '../public/facility-rules.js';
import {GAME_WEEK_MS} from '../src/world-clock.js';
const hour=3600000;
const person=id=>candidates.find(x=>x.id===id);
function desk(ctx,key,name){
  const {id,squad}=activeClub(ctx,key,name);
  const read=()=>ctx.find(key,id).facilities;
  const offer=who=>hireTerms(person(who),read().staff);
  const hire=who=>ctx.act(key,'hireStaff',offer(who),id);
  const build=kind=>ctx.act(key,'facilityUpgrade',buildTerms(read(),kind),id);
  return {id,squad,read,hire,offer,build};
}

test('#313 profiles cover both sites, valid positions and every level',()=>{
  assert.equal(new Set(candidates.map(x=>x.id)).size,candidates.length);
  for(const kind of ['coaching','youth']){
    const list=candidates.filter(x=>x.kind===kind);
    assert.equal(new Set(list.map(x=>x.qualification)).size,5);
    for(const level of [1,2,3,4,5])assert.ok(list.some(x=>x.level===level));
    for(const p of list){
      assert.ok(p.wage>0 && p.wage<payrollCap && p.weeks>0);
      if(p.skills){
        for(const position of p.positions)for(const skill of p.skills)assert.ok(goals({position}).includes(skill));
      }
      else assert.ok(p.hours>0 && p.hours<6);
    }
  }
});

test('#314 exact offers, competing clubs, posts, pending transfer and expiry',t=>{
  const ctx=setup(t),{find,advance,act,signed,submit}=ctx;
  const one=desk(ctx,a,'Birch Lane'),two=desk(ctx,b,'Willow Park');
  const {id,read,offer,hire}=one;
  one.build('coaching');two.build('coaching');
  advance(6*hour-1);
  assert.throws(()=>hire('coaching-0'));
  advance(1);
  assert.throws(()=>hire('youth-0'));
  assert.throws(()=>hire('coaching-2'));
  act(a,'appoint',{role:'manager',wallet:addr(m)},id);
  act(m,'join',{role:'manager'},id);
  const terms=offer('coaching-0');
  assert.throws(()=>act(m,'hireStaff',terms,id));
  for(const key of Object.keys(terms))assert.throws(()=>act(a,'hireStaff',{...terms,[key]:'-1'},id));
  const other=signed(b,'hireStaff',two.offer('coaching-0'),two.id);
  const stale=signed(a,'hireStaff',offer('coaching-1'),id);
  const accepted=signed(a,'hireStaff',terms,id);
  submit(a,accepted);
  assert.throws(()=>submit(a,accepted));
  assert.throws(()=>submit(b,other),/elsewhere/);
  assert.throws(()=>submit(a,stale),/payroll/);
  assert.throws(()=>hire('coaching-1'),/filled/);
  assert.equal(find(b,id).facilities.staff,undefined);
  assert.equal(two.read().staff.available,payrollCap);
  assert.equal(read().staff.available,payrollCap-350);
  assert.equal(read().staff.contracts[0].ends,ctx.clock()+3*GAME_WEEK_MS);
  ctx.restart();
  advance(3*GAME_WEEK_MS-1);
  assert.throws(()=>two.hire('coaching-0'));
  advance(1);
  assert.equal(read().staff.available,payrollCap);
  two.hire('coaching-0');
  act(a,'handover',{wallet:addr(m)},id);
  assert.throws(()=>hire('coaching-1'));
});

test('#314 combined payroll cannot be overcommitted, obligations stay on handover',t=>{
  const ctx=setup(t),{advance,find,act}=ctx;
  const {id,read,build,hire}=desk(ctx,a,'Valley Town');
  for(let i=1;i<=5;i++){
    build('coaching');build('youth');
    advance(facilities.youth[i].hours*hour);
  }
  hire('coaching-9');hire('coaching-8');
  assert.throws(()=>hire('youth-9'),/budget/);
  hire('youth-6');
  assert.equal(read().staff.available,150);
  const coach=read().staff.contracts[0],squad=find(a,id).squad;
  act(a,'staffClinic',{contract:coach.contract,coach:coach.name,goal:'Crossing',players:squad.players[1].id,
    revision:'0',version:squad.version},id);
  assert.equal(read().coaching.plans[0].goal,'Crossing');
  const before=read().staff;
  act(a,'handover',{wallet:addr(b)},id);
  act(b,'accept',{},id);
  assert.equal(read().staff,undefined);
  assert.deepEqual(find(b,id).facilities.staff,before);
});

test('#315 contracted work respects scope, availability and immutable deadlines',t=>{
  const ctx=setup(t),{act,advance,find}=ctx;
  const {id,squad,read,build,hire}=desk(ctx,a,'Marsh End');
  build('coaching');build('youth');advance(8*hour);
  hire('coaching-0');hire('youth-0');
  const [coach,scout]=read().staff.contracts;
  act(a,'appoint',{role:'manager',wallet:addr(m)},id);
  act(m,'join',{role:'manager'},id);
  const clinic={contract:coach.contract,coach:coach.name,goal:coach.skills[0],players:squad.players[1].id,
    revision:'0',version:squad.version};
  for(const change of [{contract:scout.contract},{goal:'Finishing'},{players:squad.players[0].id}])
    assert.throws(()=>act(m,'staffClinic',{...clinic,...change},id));
  act(m,'staffClinic',clinic,id);
  assert.equal(read().coaching.plans[0].goal,'Crossing');
  const job={contract:scout.contract,scout:scout.name,hours:'5',version:squad.version,player:squad.academy[1].id};
  for(const change of [{contract:coach.contract},{hours:'1'},{player:squad.academy[0].id}])
    assert.throws(()=>act(m,'staffScout',{...job,...change},id));
  advance(3*GAME_WEEK_MS-hour);
  act(m,'staffScout',job,id);
  const next={...job,player:squad.academy[2].id};
  assert.throws(()=>act(a,'staffScout',next,id),/assigned/);
  ctx.restart();advance(hour);
  assert.throws(()=>act(m,'staffScout',next,id));
  assert.throws(()=>act(m,'staffClinic',{...clinic,revision:'1'},id));
  assert.equal(read().youth.observations[0].report,undefined);
  advance(4*hour);
  assert.ok(read().youth.observations[0].report);
  assert.equal(read().coaching.plans[0].coach,coach.name);
  assert.equal(find(b,id).facilities.staff,undefined);
  act(a,'academyScout',{player:next.player,version:squad.version,hours:'6'},id);
});
