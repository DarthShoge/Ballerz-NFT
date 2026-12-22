import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ed25519} from '@noble/curves/ed25519';
import {setup,a,b,m,addr,activeClub,origin} from '../test-support/club-office.mjs';
import {specialists,eligible,skillFor,scoutCapacity} from '../public/development-rules.js';
import {buildTerms,facilities} from '../public/facility-rules.js';
import {weekMessage} from '../public/week-message.js';

const hour=3600000;
test('#309 only open specialists can assign eligible groups and no sessions are spent',t=>{
  const ctx=setup(t),{act,advance,find}=ctx;
  const {id,squad}=activeClub(ctx,a,'North Vale');
  const site=()=>find(a,id).facilities;
  const group=(coach,players)=>({coach:coach.name,players,version:squad.version,revision:site().coaching.revision});
  act(a,'appoint',{role:'manager',wallet:addr(m)},id);
  act(m,'join',{role:'manager'},id);
  const left=()=>ctx.training.view(addr(a)).teams[0].available;
  const before=left();
  for(const [i,coach] of specialists.entries()){
    const candidates=squad.players.filter(x=>eligible(x,coach));
    const players=candidates.slice(0,2).map(x=>x.id).join(',');
    const order=group(coach,players);
    act(a,'facilityUpgrade',buildTerms(site(),'coaching'),id);
    advance(facilities.coaching[i+1].hours*hour-1);
    assert.throws(()=>act(m,'specialistClinic',order,id));
    advance(1);
    assert.throws(()=>act(b,'specialistClinic',order,id));
    for(const invalid of [players+','+players,squad.academy[0].id,'',squad.players.slice(0,7).map(x=>x.id).join(',')]){
      assert.throws(()=>act(a,'specialistClinic',group(coach,invalid),id));
    }
    if(i===1)assert.throws(()=>act(a,'specialistClinic',group(coach,squad.players[1].id),id));
    if(i===0)assert.throws(()=>act(a,'specialistClinic',group(coach,candidates.slice(0,4).map(x=>x.id).join(',')),id));
    act(m,'specialistClinic',order,id);
    assert.throws(()=>act(a,'specialistClinic',order,id));
    assert.equal(site().coaching.plans.at(-1).goal,coach.goal);
    assert.equal(site().coaching.plans.at(-1).coach,coach.name);
  }
  assert.equal(left(),before);
  assert.equal(find(b,id).facilities.coaching.plans,undefined);
});

test('#310 private scouting capacity depends on completed levels, not planned upgrades',t=>{
  const ctx=setup(t),{find,act,advance}=ctx;
  const {id,squad}=activeClub(ctx,a,'West View');
  const site=()=>find(a,id).facilities;
  const order=i=>({player:squad.academy[i].id,hours:'6',version:squad.version});
  const scout=i=>act(a,'academyScout',order(i),id);
  assert.throws(()=>act(b,'academyScout',order(0),id));
  for(const change of [{hours:'0'},{player:squad.players[0].id},{version:'-1'}]){
    assert.throws(()=>act(a,'academyScout',{...order(0),...change},id));
  }
  act(a,'facilityUpgrade',buildTerms(site(),'youth'),id);
  scout(0);
  assert.throws(()=>scout(0));
  assert.throws(()=>scout(1));
  ctx.restart();
  advance(6*hour-1);
  assert.equal(site().youth.observations[0].report,undefined);
  advance(1);
  assert.deepEqual(Object.keys(site().youth.observations[0].report).sort(),['depth','formation','goal','mentor','required','style']);
  assert.throws(()=>scout(0));
  advance(2*hour);
  scout(1);scout(2);
  assert.throws(()=>scout(3));
  assert.equal(find(b,id).facilities.youth.observations,undefined);
  const xi=[0,1,2,3,4,12,5,6,7,9,10].map(i=>squad.players[i].id).join(',');
  act(a,'squadPlan',{version:squad.version,formation:'5-3-2',tactic:'wing',xi,promises:[]},id);
  advance(6*hour);
  const report=site().youth.observations.find(x=>x.player===squad.academy[1].id).report;
  assert.equal(report.required,5);
  assert.equal(report.goal,'Crossing');
  assert.equal(report.style,'Wing play');
  assert.deepEqual(scoutCapacity,[1,2,4,6,9,12]);
  act(a,'handover',{wallet:addr(b)},id);
  assert.throws(()=>act(a,'academyScout',{...order(3),version:find(a,id).squad.version},id));
  assert.equal(find(b,id).facilities.youth.observations,undefined);
});

test('#311 mentor review, promotion and signed first senior session survive restart',t=>{
  const ctx=setup(t),{act,advance,find}=ctx;
  const {id,squad}=activeClub(ctx,a,'Lane End');
  const youth=()=>find(a,id).facilities.youth;
  const player=squad.academy[1].id,version=squad.version;
  const plan=goal=>act(a,'facilityPlan',{kind:'youth',goal,mentor:squad.players[1].id,player,version,revision:youth().revision},id);
  plan('Passing');
  advance(hour);
  plan('First touch');
  const deadline=ctx.clock()+24*hour;
  advance(hour);
  plan('First touch');
  assert.equal(youth().plans[0].reviewAt,deadline);
  advance(23*hour);
  assert.throws(()=>act(a,'squadPromote',{player,version:'-1'},id));
  act(a,'squadPromote',{player,version},id);
  ctx.restart();
  assert.equal(youth().graduates[0].reviewed,1);
  assert.equal(youth().graduates[0].trained,false);
  assert.equal(find(b,id).facilities.youth.graduates,undefined);
  const wallet=addr(a),{teams,week,epoch}=ctx.training.view(wallet);
  const team=teams.find(x=>x.id==='office:'+id);
  const {mint,name,proof}=team.players.find(p=>p.playerId===player);
  const order={action:'book',origin,wallet,epoch,team:team.id,id:randomUUID(),week,expires:ctx.clock()+90000,
    primary:{mint,name,proof,skill:skillFor(youth().graduates[0].goal)},backup:null,repeat:false};
  const signature=Buffer.from(ed25519.sign(Buffer.from(weekMessage(order)),a.secretKey.slice(0,32))).toString('base64');
  ctx.training.submit(wallet,origin,{order,signature});
  assert.equal(youth().graduates[0].trained,false);
  advance(61000);
  ctx.training.tick();
  assert.equal(youth().graduates[0].trained,true);
});
