import {DatabaseSync as Database} from 'node:sqlite';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,a,b,m,g,k,x,day,addr} from '../test-support/club-office.mjs';
import {forecast,policies,growth,wear,repairCost} from '../public/gate-rules.js';
import {features,visitorBadge} from '../public/ground-discovery.js';
import {groundOrder} from '../public/ground-rules.js';

function world(t){
  const ctx=setup(t);
  const {id,construction}=ctx.register(a,'Heron Valley');
  const read=()=>ctx.find(a,id);
  const build=()=>{
    ctx.act(a,'buildGround',groundOrder(construction,{...construction,levels:[1,1,1,1]}),id);
    ctx.advance(day/4);
  };
  const lock=i=>ctx.office.gates.lock('game'+i,id,ctx.office.ground(id),1);
  const settle=(i,result={score:[1,0]})=>ctx.office.gates.settle('game'+i,result);
  function repair(){
    const {construction:s,matchday:q}=read();
    return {revision:String(q.revision),venue:s.id,version:String(s.version),budgetBB:String(q.useBudget),
      reserveBB:String(q.useReserve),gateBB:String(q.useCredit)};
  }
  return {ctx,id,read,build,lock,settle,repair};
}

test('#293 locked prices survive restarts, cancellations release funding, no double payment or friendly income',async t=>{
  const {ctx,id,read,build,lock,settle}=world(t);
  lock(0);settle(0);
  assert.equal(read().matchday.total,0);
  assert.equal(read().community.fans,1695);
  build();
  const price={policy:'Premium',revision:'1'};
  assert.throws(()=>ctx.act(b,'ticketPolicy',price,id));
  assert.throws(()=>ctx.act(a,'ticketPolicy',{...price,policy:'Free'},id));
  lock(1);
  const held=read().matchday.pool.held;
  assert.ok(held>0);
  ctx.act(a,'ticketPolicy',price,id);
  ctx.restart();lock(1);settle(1);settle(1);
  const q=read().matchday;
  assert.equal(q.history[0].policy,'Standard');
  assert.equal(q.total,held);
  assert.equal(q.condition,94);
  lock(2);settle(2,{score:[3,0],kind:'forfeit'});
  assert.equal(read().matchday.pool.held,0);
  assert.equal(read().matchday.total,held);
  assert.equal(read().matchday.condition,94);
  const friendly=await (await ctx.fixture(a,'',{opponent:'computer',clubId:id})).json();
  ctx.office.gates.settle(friendly.id,{score:[4,0]});
  assert.equal(read().matchday.total,held);
  assert.equal(ctx.find(b,id).matchday,undefined);
  assert.equal(ctx.find(b,id).community.lastCrowd,q.history[0].attendance);
});
test('#293 no new sales, capped credits, closure, reserve then earned credits, no stale repair',t=>{
  const {ctx,id,read,build,lock,settle,repair}=world(t);
  build();
  for(let i=0;i<14;i++){lock(i);settle(i);}
  const stale=repair();
  assert.ok(read().ground.municipal);
  assert.equal(read().matchday.condition,16);
  assert.equal(stale.reserveBB,'2000');
  assert.ok(Number(stale.gateBB)>0);
  assert.throws(()=>ctx.act(b,'repairGround',stale,id));
  assert.throws(()=>ctx.act(a,'repairGround',{...stale,gateBB:'0'},id));
  ctx.act(a,'repairGround',stale,id);
  assert.throws(()=>ctx.act(a,'repairGround',stale,id));
  assert.equal(read().matchday.condition,100);
  assert.equal(read().matchday.reserve,0);
  const before=read().construction.remaining;
  for(let i=14;i<120;i++){
    lock(i);settle(i);
    if(i%9===4 && read().matchday.cost)ctx.act(a,'repairGround',repair(),id);
  }
  const {matchday:q,construction:s}=read();
  assert.equal(q.pool.construction,15000);
  assert.ok(q.pool.recycled>0);
  assert.equal(q.pool.free,0);
  assert.equal(q.total,q.pool.construction+q.pool.recycled);
  assert.equal(q.total,q.pool.paid);
  // The last 2,000 BB service recycled 500 BB, earned once since that repair.
  assert.equal(q.credit,500);
  assert.ok(s.remaining<before);
  assert.equal(q.history[0].paid,0);
  assert.equal(s.remaining+q.credit+q.reserve+q.pool.free+q.pool.held+
    q.pool.construction*4-q.pool.recycled+ctx.track(new Database(ctx.file)).prepare('SELECT sum(reserve+credit+budget) n FROM ground_repairs').get().n,1100000);
});
test('#293 empty stands, seating limits, demand, declining condition and budget ceilings',()=>{
  const input={fans:1500,policy:'Standard',condition:100,capacity:5000,cap:2000};
  assert.equal(forecast({...input,fans:0}).gate,0);
  assert.equal(forecast({...input,condition:19}).attendance,0);
  assert.equal(forecast({...input,capacity:1000,condition:45}).attendance,700);
  assert.equal(forecast({...input,cap:1}).gate,1);
  const crowds=policies.map(p=>forecast({...input,policy:p.name}).attendance);
  assert.deepEqual(crowds,[1875,1680,1500,1185,810]);
});
test('#293 v1 same results and capacity give distinct yield and growth choices',()=>{
  const results=policies.map(({name:policy})=>{
    let fans=1500,condition=100,paid=0,crowd=0;
    for(let round=0;round<9;round++){
      const {attendance,gate}=forecast({fans,condition,policy,capacity:5000,cap:1666});
      fans+=growth(policy,[[1,0],[0,0],[0,1]][round%3],attendance);
      paid+=gate;crowd+=attendance;condition-=wear;
    }
    assert.equal(repairCost(2000,condition),2000);
    return [policy,crowd,fans,paid];
  });
  assert.deepEqual(results,[
    ['Community',22978,3330,4077],['Affordable',18913,2880,4939],['Standard',15543,2475,5603],
    ['Premium',11097,2025,5920],['Exclusive',6535,1440,5447]
  ]);
});

test('#294 signed follows and return visits count once, exclude staff and cannot change simulated demand',t=>{
  const {ctx,id,read}=world(t);
  const {act,find,advance}=ctx;
  const before=read().matchday;
  const visit=(key,choice)=>act(key,'groundVisit',{choice,handle:read().handle,week:String(read().community.week)},id);
  assert.throws(()=>visit(a,'follow'));
  visit(b,'visit');visit(b,'follow');
  assert.throws(()=>visit(b,'visit'));
  assert.throws(()=>visit(b,'follow'));
  assert.equal(read().community.visitors,1);
  assert.equal(read().community.followers,1);
  assert.equal(read().community.returns,0);
  advance(day);
  visit(b,'visit');
  assert.equal(read().community.returns,1);
  assert.equal(find(b,id).community.stamps,2);
  assert.equal(read().community.stamps,0);
  assert.deepEqual(read().matchday,before);
  assert.ok(!JSON.stringify(read().community).includes(addr(b)));
  visit(b,'unfollow');
  assert.equal(find(b,id).community.following,false);
  act(a,'appoint',{role:'manager',wallet:addr(m)},id);
  act(m,'join',{role:'manager'},id);
  assert.throws(()=>visit(m,'visit'));
  advance(7*day);
  assert.equal(read().community.visitors,0);
});
test('#294 a landmark stamp requires an eligible ground before the visit and remains private',t=>{
  const {ctx,id,read,build}=world(t);
  build();
  const visit=(key,choice)=>ctx.act(key,'groundVisit',{choice,handle:read().handle,week:String(read().community.week)},id);
  for(const key of [b,m,g,k])visit(key,'follow');
  assert.ok(read().community.prestige>=50);
  assert.equal(ctx.find(k,id).community.landmark,false);
  visit(x,'visit');
  ctx.restart();
  assert.equal(ctx.find(x,id).community.landmark,true);
  assert.equal(read().community.landmark,false);
  for(const key of [b,m,g,k])visit(key,'unfollow');
  ctx.advance(8*day);
  assert.ok(read().community.prestige<50);
  assert.equal(ctx.find(x,id).community.landmark,true);
});

test('#294 discovery keeps space for newcomers and rotates the top group',()=>{
  assert.deepEqual([1,3,7].map(visitorBadge),['Groundhopper','Returning supporter','Home end regular']);
  const clubs=Array.from({length:8},(_,i)=>({id:String(i),community:{canVisit:i!==0,week:0,visitors:8-i,prestige:95-i}}));
  assert.deepEqual(features(clubs).map(c=>c.id),['1','7']);
  clubs.forEach(c=>c.community.week++);
  assert.deepEqual(features(clubs).map(c=>c.id),['2','7']);
});
