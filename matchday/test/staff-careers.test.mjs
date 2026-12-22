import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ed25519} from '@noble/curves/ed25519';
import {setup,a,b,m,g,addr,origin,activeClub} from '../test-support/club-office.mjs';
import {inboxTasks} from '../public/manager-context.js';
import {responseTerms} from '../public/staff-welfare.js';
import {evaluateOffer,negotiationTerms} from '../public/staff-negotiation.js';
import {hireTerms,career,candidates,capacity,payrollCap} from '../public/staff-market-rules.js';
import {buildTerms} from '../public/facility-rules.js';
import {skillFor} from '../public/development-rules.js';
import {weekMessage} from '../public/week-message.js';
import {GAME_WEEK_MS as week} from '../src/world-clock.js';

const hour=3600000;
function club(ctx,key,name){
  const {id,squad}=activeClub(ctx,key,name);
  const site=()=>ctx.find(key,id).facilities;
  const staff=()=>site().staff;
  const act=(action,p)=>ctx.act(key,action,p,id);
  const build=kind=>act('facilityUpgrade',buildTerms(site(),kind));
  const offer=who=>staff().offers.find(x=>x.id===who);
  const terms=who=>hireTerms(offer(who),staff());
  const hire=who=>act('hireStaff',terms(who));
  const approach=(who,wage=offer(who).wage)=>negotiationTerms(offer(who),site(),wage);
  build('coaching');build('youth');
  return {id,squad,site,staff,act,build,offer,terms,hire,approach};
}

function book(ctx,id,player,skill){
  const wallet=addr(a),{teams,week,epoch}=ctx.training.view(wallet);
  const team=teams.find(x=>x.id==='office:'+id);
  const {mint,name,proof}=team.players.find(p=>p.playerId===player);
  const order={action:'book',origin,wallet,epoch,team:team.id,id:randomUUID(),week,expires:ctx.clock()+90000,
    primary:{mint,name,proof,skill},backup:null,repeat:false};
  const signature=Buffer.from(ed25519.sign(Buffer.from(weekMessage(order)),a.secretKey.slice(0,32))).toString('base64');
  ctx.training.submit(wallet,origin,{order,signature});
}
test('#322 #323 matching gains count once per player/week and follow staff to a new club',t=>{
  const ctx=setup(t),one=club(ctx,a,'Hawk Field'),two=club(ctx,b,'Lake Town');
  ctx.advance(8*hour);
  one.hire('coaching-0');
  const hire=one.staff().contracts[0],players=one.squad.players.slice(1,4).map(p=>p.id);
  book(ctx,one.id,players[0],'crossing');
  one.act('staffClinic',{coach:hire.name,goal:'Crossing',contract:hire.contract,revision:'0',
    version:one.squad.version,players:players.join(',')});
  book(ctx,one.id,players[1],'passing');
  ctx.advance(61000);ctx.training.tick();
  assert.equal(one.offer(hire.id).points,0);
  for(const p of players)book(ctx,one.id,p,'crossing');
  book(ctx,one.id,players[2],'crossing');
  assert.equal(one.offer(hire.id).points,0);
  ctx.advance(61000);ctx.training.tick();ctx.restart();ctx.training.tick();
  const improved=one.staff().contracts[0];
  assert.equal(improved.points,3);
  assert.deepEqual(one.site().people[hire.id].links.map(x=>x.strength),[70,70,70]);
  assert.equal(one.site().people[hire.id].request,'raise');
  assert.equal(ctx.find(b,one.id).facilities.people,undefined);
  assert.equal(improved.level,2);
  assert.equal(improved.wage,hire.wage);
  assert.equal(improved.skills.length,2);
  assert.equal(two.offer(hire.id).wage,hire.wage+100);
  assert.ok(!JSON.stringify(two.staff()).includes(players[0]));
  ctx.advance(hire.ends-ctx.clock());
  assert.throws(()=>two.hire(hire.id),/level 2/);
  two.build('coaching');ctx.advance(12*hour);two.hire(hire.id);
  assert.equal(two.staff().contracts[0].points,3);
  assert.equal(two.staff().contracts[0].wage,hire.wage+100);
});

test('#322 a scouted graduate must improve the recommended skill, even after the scout leaves',t=>{
  const ctx=setup(t),one=club(ctx,a,'Vale Club');
  ctx.advance(8*hour);one.hire('youth-0');
  const s=one.staff().contracts[0],player=one.squad.academy[1].id,version=one.squad.version;
  one.act('staffScout',{contract:s.contract,scout:s.name,player,hours:String(s.hours),version});
  ctx.advance(s.hours*hour);
  const {goal,mentor}=one.site().youth.observations[0].report;
  one.act('facilityPlan',{kind:'youth',player,mentor,goal,version,revision:'0'});
  ctx.advance(24*hour);
  one.act('squadPromote',{version,player});
  assert.equal(one.offer(s.id).points,0);
  ctx.advance(s.ends-ctx.clock()+hour);
  book(ctx,one.id,player,'passing');
  ctx.advance(61000);ctx.training.tick();
  assert.equal(one.offer(s.id).points,0);
  book(ctx,one.id,player,skillFor(goal));
  ctx.advance(61000);ctx.training.tick();ctx.restart();
  assert.equal(one.offer(s.id).points,3);
  assert.equal(one.offer(s.id).hours,s.hours-1);
  ctx.advance(week);book(ctx,one.id,player,skillFor(goal));
  ctx.advance(61000);ctx.training.tick();
  assert.equal(one.offer(s.id).points,3);
});

test('#331 staff build distinct bonds, change managers, retain player links at renewal and keep them private',t=>{
  const ctx=setup(t),one=club(ctx,a,'Ridge Club');
  ctx.advance(8*hour);
  one.hire('coaching-0');one.hire('youth-0');
  const [p,s]=one.staff().contracts;
  const coach=()=>one.site().people[p.id];
  const scout=()=>one.site().people[s.id];
  one.act('appoint',{role:'manager',wallet:addr(m)});
  ctx.act(m,'join',{role:'manager'},one.id);
  const player=one.squad.players[1].id;
  const assign=()=>ctx.act(m,'staffClinic',{coach:p.name,contract:p.contract,goal:'Crossing',players:player,
    version:one.squad.version,revision:one.site().coaching.revision},one.id);
  assign();assign();
  assert.equal(coach().trust,55);
  assert.equal(coach().links[0].strength,50);
  assert.equal(scout().trust,50);
  assert.equal(ctx.find(b,one.id).facilities.people,undefined);
  const meet=responseTerms(p,coach(),'meet');
  assert.throws(()=>one.act('staffResponse',meet));
  ctx.act(m,'staffResponse',meet,one.id);
  assert.equal(coach().trust,65);
  assert.throws(()=>ctx.act(m,'staffResponse',responseTerms(p,coach(),'meet'),one.id));
  one.act('appoint',{role:'manager',wallet:''});
  assert.equal(coach().trust,50);
  assert.equal(coach().links[0].player,player);
  ctx.advance(2*week);
  one.act('negotiateStaff',one.approach(p.id));
  ctx.advance(week);ctx.restart();
  assert.equal(coach().links[0].strength,50);
  assert.equal(scout(),undefined);
});

test('#332 request exact wages, verify owner, reject altered terms and protect an active bid',t=>{
  const ctx=setup(t),one=club(ctx,a,'Red Pier'),two=club(ctx,b,'Town Pier');
  ctx.advance(8*hour);
  const who='coaching-0',rate=evaluateOffer(one.offer(who),one.site(),350).minimum;
  one.act('negotiateStaff',one.approach(who,rate));
  const member=()=>one.staff().contracts[0],status=()=>one.site().people[who];
  const reply=choice=>responseTerms(member(),status(),choice);
  assert.throws(()=>one.act('staffResponse',reply('raise')));
  ctx.advance(week);
  assert.equal(status().request,'raise');
  const inbox=key=>inboxTasks(ctx.view(key)).filter(x=>x.href.includes('staff&requests'));
  assert.equal(inbox(a).length,1);
  assert.equal(inbox(b).length,0);
  assert.ok(status().happiness<50);
  one.act('appoint',{role:'manager',wallet:addr(m)});ctx.act(m,'join',{role:'manager'},one.id);
  const terms=reply('raise');
  assert.throws(()=>ctx.act(m,'staffResponse',terms,one.id));
  for(const key of Object.keys(terms))assert.throws(()=>one.act('staffResponse',{...terms,[key]:'invalid'}));
  one.act('staffResponse',terms);
  assert.throws(()=>one.act('staffResponse',terms));
  assert.equal(member().wage,350);
  assert.equal(inbox(a).length,0);
  assert.equal(one.staff().available,payrollCap-350);
  assert.equal(status().request,'');
  ctx.advance(week);
  assert.equal(status().request,'release');
  two.act('negotiateStaff',two.approach(who));
  assert.equal(status().locked,true);
  assert.throws(()=>one.act('staffResponse',reply('release')),/existing offer/);
  ctx.advance(week);
  assert.equal(two.staff().contracts[0].id,who);
  assert.equal(two.site().people[who].trust,50);
});

test('#332 raises cannot spend reserved payroll and are blocked during handover',t=>{
  const ctx=setup(t),one=club(ctx,a,'City Lane');
  ctx.advance(8*hour);
  for(const hours of [12,24,48,96]){
    one.build('coaching');
    if(hours===12 || hours===48)one.build('youth');
    ctx.advance(hours*hour);
  }
  for(const id of ['coaching-9','coaching-8','coaching-5'])one.hire(id);
  const id='youth-0',rate=evaluateOffer(one.offer(id),one.site(),275).minimum;
  one.act('negotiateStaff',one.approach(id,rate));
  ctx.advance(week);
  const state=one.site().people[id];
  assert.equal(state.request,'raise');
  assert.equal(state.canRaise,false);
  const reply=responseTerms(one.staff().contracts.at(-1),state,'raise');
  assert.throws(()=>one.act('staffResponse',reply),/payroll/);
  one.act('handover',{wallet:addr(b)});
  assert.throws(()=>one.act('staffResponse',reply));
  assert.equal(one.staff().available,250-rate);
});

test('#333 release requires a request, freezes during handover and immediately ends assignment rights',t=>{
  const ctx=setup(t),one=club(ctx,a,'Farm Vale');
  ctx.advance(8*hour);one.hire('youth-0');
  const scout=one.staff().contracts[0];
  const reply=choice=>responseTerms(scout,one.site().people[scout.id],choice);
  assert.throws(()=>one.act('staffResponse',reply('release')));
  ctx.advance(2*week);
  one.act('handover',{wallet:addr(b)});
  assert.throws(()=>one.act('staffResponse',reply('release')));
  one.act('challenge',{});
  one.act('staffResponse',reply('release'));
  ctx.restart();
  assert.equal(one.staff().available,payrollCap);
  assert.throws(()=>one.act('staffScout',{contract:scout.contract,scout:scout.name,hours:'5',
    version:one.squad.version,player:one.squad.academy[1].id}));
  one.hire(scout.id);
  assert.equal(one.staff().service[scout.id],scout.weeks);
});

test('#333 a declined pay review can escalate while a timely check-in eases underuse',t=>{
  const ctx=setup(t),one=club(ctx,a,'Valley Hall');
  ctx.advance(8*hour);
  const id='coaching-1',rate=evaluateOffer(one.offer(id),one.site(),425).minimum;
  one.act('negotiateStaff',one.approach(id,rate));
  one.hire('youth-1');
  const [coach,scout]=one.staff().contracts;
  const state=p=>one.site().people[p.id];
  ctx.advance(week);
  one.act('staffResponse',responseTerms(coach,state(coach),'decline'));
  assert.equal(state(coach).trust,35);
  assert.equal(state(coach).request,'');
  ctx.advance(week);
  assert.equal(state(coach).request,'release');
  assert.equal(state(scout).request,'release');
  one.act('staffResponse',responseTerms(scout,state(scout),'meet'));
  assert.equal(state(scout).request,'');
  assert.equal(state(scout).canMeet,false);
  ctx.advance(week);
  assert.equal(state(scout).request,'release');
});

test('#325 continuous service beats a modest raise and increases across renewals',t=>{
  const ctx=setup(t),one=club(ctx,a,'East Road'),two=club(ctx,b,'Dales Park');
  ctx.advance(8*hour);one.hire('coaching-0');
  const person=one.staff().contracts[0];
  ctx.advance(2*week);
  const fit=evaluateOffer(person,one.site(),person.wage);
  assert.equal(fit.traits.name,'Loyal');
  assert.equal(fit.service,3);
  two.act('negotiateStaff',two.approach(person.id,400));
  one.act('negotiateStaff',one.approach(person.id));
  ctx.advance(week);
  assert.equal(two.staff().decisions[0].outcome,'Declined');
  assert.match(one.staff().decisions[0].reason,/loyalty/);
  assert.equal(one.staff().contracts[0].wage,350);
  assert.ok(evaluateOffer(person,one.site(),350).loyalty>fit.loyalty);
});

test('#325 a prestigious club can win with lower wages and cannot sign stale prestige',t=>{
  const ctx=setup(t),one=club(ctx,a,'Hall Green'),two=club(ctx,b,'Sunny Gate');
  ctx.advance(8*hour);one.hire('coaching-1');
  const id='coaching-1';
  ctx.advance(3*week);
  const stale=two.approach(id);
  const {community,handle}=ctx.find(b,two.id);
  for(const key of [m,g,a])ctx.act(key,'groundVisit',{choice:'follow',week:String(community.week),handle},two.id);
  assert.throws(()=>two.act('negotiateStaff',stale));
  one.act('negotiateStaff',one.approach(id,430));
  two.act('negotiateStaff',two.approach(id,425));
  ctx.advance(week);
  assert.equal(two.staff().contracts[0].id,id);
  assert.match(one.staff().decisions[0].reason,/prestige/);
});

test('#325 scout values completed youth sites and negotiates a minimum wage',t=>{
  const ctx=setup(t),one=club(ctx,a,'Central Town'),two=club(ctx,b,'Harbour Bay');
  ctx.advance(8*hour);
  const id='youth-0',fit=evaluateOffer(one.offer(id),one.site(),275);
  assert.equal(fit.traits.name,'Developer');
  assert.throws(()=>one.act('negotiateStaff',one.approach(id,fit.minimum-1)),/Counteroffer/);
  one.act('negotiateStaff',one.approach(id,fit.minimum));
  assert.equal(one.staff().contracts[0].wage,fit.minimum);
  two.build('coaching');
  ctx.advance(2*week);
  two.build('youth');
  const stale=two.approach(id);
  assert.equal(stale.facility,'1');
  ctx.advance(18*hour);
  assert.throws(()=>two.act('negotiateStaff',stale));
  one.act('negotiateStaff',one.approach(id,280));
  two.act('negotiateStaff',two.approach(id,275));
  ctx.advance(6*hour);
  assert.equal(two.staff().contracts[0].id,id);
  assert.match(two.staff().decisions[0].reason,/facilities/);
});

test('#326 last-week approaches reserve posts and a revised wage beats rival and renewal at expiry',t=>{
  const ctx=setup(t),one=club(ctx,a,'High Road'),two=club(ctx,b,'Beech End'),three=club(ctx,g,'Wood Hills');
  ctx.advance(8*hour);one.hire('coaching-0');
  const p=one.staff().contracts[0];
  ctx.advance(2*week-1);
  assert.throws(()=>two.act('negotiateStaff',{...two.approach(p.id),starts:String(p.ends)}));
  ctx.advance(1);
  two.act('appoint',{role:'manager',wallet:addr(m)});ctx.act(m,'join',{role:'manager'},two.id);
  const order=two.approach(p.id);
  assert.equal(order.starts,String(p.ends));
  assert.throws(()=>ctx.act(m,'negotiateStaff',order,two.id));
  for(const k of ['starts','wage','weeks','candidate','prestige','facility','asking'])assert.throws(()=>two.act('negotiateStaff',{...order,[k]:'0'}));
  assert.throws(()=>two.hire(p.id));
  const rival=ctx.signed(g,'negotiateStaff',three.approach(p.id),three.id);
  const renewal=ctx.signed(a,'negotiateStaff',one.approach(p.id),one.id);
  ctx.submit(g,rival);ctx.submit(a,renewal);
  two.act('negotiateStaff',order);
  assert.throws(()=>two.act('negotiateStaff',order));
  two.act('negotiateStaff',two.approach(p.id,600));
  assert.equal(two.staff().bids.length,1);
  assert.equal(three.staff().bids[0].wage,p.wage);
  assert.equal(three.staff().bids.length,1);
  assert.throws(()=>two.hire('coaching-1'),/filled/);
  assert.equal(two.staff().available,payrollCap);
  assert.equal(two.staff().bids[0].starts,p.ends);
  assert.equal(two.staff().contracts.length,0);
  const clinic={contract:p.contract,coach:p.name,goal:'Crossing',revision:'0',
    version:two.squad.version,players:two.squad.players[1].id};
  assert.throws(()=>two.act('staffClinic',clinic));
  ctx.restart();ctx.advance(week-1);
  assert.equal(one.staff().contracts.length,1);
  ctx.advance(1);
  assert.equal(one.staff().contracts.length,0);
  assert.equal(two.staff().available,payrollCap-600);
  assert.equal(three.staff().decisions[0].outcome,'Declined');
  assert.equal(three.staff().bids.length,0);
  assert.equal(two.staff().decisions[0].outcome,'Accepted');
  assert.match(two.staff().decisions[0].reason,/wages/);
  clinic.contract=two.staff().contracts[0].contract;
  assert.equal(two.staff().contracts[0].ends,p.ends+p.weeks*week);
  two.act('staffClinic',clinic);
});

test('#324 promised wages block an overlapping hire and survive a change of owner',t=>{
  const ctx=setup(t),one=club(ctx,a,'Town Moor'),two=club(ctx,b,'Briar End');
  ctx.advance(8*hour);
  for(const hours of [12,24,48,96]){
    two.build('coaching');ctx.advance(hours*hour);
  }
  one.hire('youth-0');
  ctx.advance(2*week);
  two.hire('coaching-9');two.hire('coaching-8');
  two.act('negotiateStaff',two.approach('youth-0'));
  assert.equal(two.staff().available,1200);
  assert.throws(()=>two.hire('coaching-5'),/budget/);
  two.act('handover',{wallet:addr(g)});
  ctx.act(g,'accept',{},two.id);
  ctx.restart();
  assert.equal(ctx.find(g,two.id).facilities.staff.bids[0].id,'youth-0');
  ctx.advance(week);
  assert.equal(ctx.find(g,two.id).facilities.staff.available,925);
});

test('#323 #324 reputation caps, renewal and future payroll overlap',t=>{
  for(const p of candidates){
    const top=career(p,100);
    assert.equal(top.level,5);
    assert.equal(top.next,null);
    assert.ok(!top.hours || top.hours>=1);
  }
  const ctx=setup(t),one=club(ctx,a,'Long Road');
  ctx.advance(8*hour);one.hire('coaching-0');
  ctx.advance(2*week);
  const p=one.staff().contracts[0];
  one.act('negotiateStaff',one.approach(p.id));
  assert.equal(one.staff().available,payrollCap-p.wage);
  assert.equal(one.staff().windows[p.id],p.ends);
  const projection=capacity(candidates[2],{...one.staff(),contracts:[],bids:[],
    incoming:[{...p,starts:p.ends,ends:p.ends+week,wage:4900}]});
  assert.equal(projection.available,100);
  ctx.advance(week);
  assert.equal(one.staff().contracts.length,1);
  assert.equal(one.staff().contracts[0].starts,p.ends);
  assert.equal(one.staff().incoming.length,0);
});
