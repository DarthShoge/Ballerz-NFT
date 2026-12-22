import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,a,b,m,addr,activeClub} from '../test-support/club-office.mjs';
import {buildTerms,facilityBudget,facilities,goals} from '../public/facility-rules.js';

const hour=3600000;
test('#308 orders bind the balance, exact next stage and server time across restart',t=>{
  const ctx=setup(t),{register,find,act,advance,signed,submit}=ctx;
  const {id}=register(a,'West Pines');
  const site=()=>find(a,id).facilities;
  const first=buildTerms(site(),'coaching');
  for(const change of [{kind:'constructor'},{level:'2'},{costBB:'0'},{hours:'1'},{opens:0}]){
    assert.throws(()=>act(a,'facilityUpgrade',{...first,...change},id));
  }
  assert.throws(()=>act(b,'facilityUpgrade',first,id));
  const stale=signed(a,'facilityUpgrade',buildTerms(site(),'youth'),id);
  const order=signed(a,'facilityUpgrade',first,id);
  submit(a,order);
  assert.throws(()=>submit(a,order));
  assert.throws(()=>submit(a,stale));
  assert.throws(()=>act(a,'facilityUpgrade',buildTerms(site(),'coaching'),id));
  act(a,'facilityUpgrade',buildTerms(site(),'youth'),id);
  assert.equal(site().remaining,facilityBudget-35000);
  assert.equal(site().coaching.work.opens,ctx.clock()+6*hour);
  assert.equal(site().youth.work.opens,ctx.clock()+8*hour);
  ctx.restart();
  advance(6*hour-1);
  assert.equal(site().coaching.level,0);
  advance(1);
  assert.equal(site().coaching.level,1);
  assert.equal(site().youth.level,0);
  assert.equal(find(b,id).facilities.remaining,undefined);
  act(a,'handover',{wallet:addr(b)},id);
  assert.throws(()=>act(a,'facilityUpgrade',buildTerms(site(),'coaching'),id));
  act(b,'accept',{},id);
  advance(2*hour);
  assert.equal(find(b,id).facilities.youth.level,1);
  assert.equal(find(b,id).facilities.remaining,915000);
  assert.equal(site().remaining,undefined);
});
test('#308 every level opens in sequence from a capped, separate allowance',t=>{
  const ctx=setup(t),{register,find,act,advance}=ctx;
  const {id,construction}=register(a,'Long Valley');
  const site=()=>find(a,id).facilities;
  for(const kind of Object.keys(facilities)){
    for(const stage of facilities[kind].slice(1)){
      const before=site();
      act(a,'facilityUpgrade',buildTerms(before,kind),id);
      assert.equal(site().remaining,before.remaining-stage.cost);
      advance(stage.hours*hour);
      assert.equal(site()[kind].level,stage.level);
    }
    assert.throws(()=>act(a,'facilityUpgrade',{kind,level:'6',hours:'1',costBB:'0',remainingBB:String(site().remaining)},id));
  }
  assert.equal(site().remaining,0);
  assert.deepEqual(find(a,id).construction,construction);
});
test('#308 planning is private, roster checked and limited by open rooms',t=>{
  const ctx=setup(t),{find,act,advance}=ctx;
  const {id,squad}=activeClub(ctx,a,'Wick Vale');
  const site=()=>find(a,id).facilities;
  act(a,'appoint',{role:'manager',wallet:addr(m)},id);
  act(m,'join',{role:'manager'},id);
  const order=buildTerms(site(),'youth');
  assert.throws(()=>act(m,'facilityUpgrade',order,id));
  act(a,'facilityUpgrade',order,id);
  const plan=(kind,x)=>({kind,player:x.id,goal:goals(x)[0],mentor:kind==='youth'?squad.players[0].id:'',
    revision:site()[kind].revision,version:squad.version});
  const [first,second,strong]=squad.academy;
  const one=plan('youth',first);
  for(const change of [{goal:'Boost'},{mentor:second.id},{player:one.mentor},{version:'-1'}]){
    assert.throws(()=>act(a,'facilityPlan',{...one,...change},id));
  }
  assert.throws(()=>act(b,'facilityPlan',one,id));
  act(m,'facilityPlan',one,id);
  assert.throws(()=>act(a,'facilityPlan',one,id));
  assert.equal(find(b,id).facilities.youth.plans,undefined);
  assert.equal(find(m,id).facilities.remaining,undefined);
  act(a,'facilityPlan',plan('coaching',squad.players[0]),id);
  assert.throws(()=>act(a,'facilityPlan',plan('youth',second),id));
  advance(8*hour);
  act(a,'facilityPlan',plan('youth',second),id);
  assert.equal(site().youth.plans.length,2);
  assert.equal(find(a,id).squad.version,squad.version);
  act(a,'facilityPlan',{...plan('youth',second),goal:'',mentor:''},id);
  act(a,'facilityPlan',plan('youth',strong),id);
  act(a,'squadPromote',{version:squad.version,player:first.id},id);
  assert.deepEqual(site().youth.plans.map(p=>p.player),[strong.id]);
});
