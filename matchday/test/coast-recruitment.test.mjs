import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {ed25519} from '@noble/curves/ed25519';
import {weekMessage} from '../public/week-message.js';
import {friendlyAttributes} from '../src/friendly-ratings.js';
import {officeApi} from '../src/club-office.js';
import {trainingApi} from '../src/weekly-training.js';
import {advanceLiveFixture} from '../src/live-fixture.js';
import {readOffice,readScout,skillText} from '../public/player-ratings.js';
import {assessment,interval,grades} from '../src/scout-view.js';
import {quote} from '../public/staff-terms.js';
import {Keypair} from '@solana/web3.js';
import {openStore} from '../src/local-store.js';
import {a,b,addr,setup,origin} from '../test-support/club-office.mjs';
import {aiPlan,draw} from '../src/recruitment-pool.js';
import {signatureSkills,signingTier} from '../public/recruit-profiles.js';
import {poolRows} from '../public/pool-browser.js';
import {budget,choose,highSlots,poolFor,preset,shapes,spent,squad,validate} from '../public/recruitment-rules.js';

test('the squad emphasises each actual signing’s two specialist skills on the same scale as recruitment',()=>{
  const players=draw('identity').flat(2);
  for(const p of players){
    const entries=signatureSkills({...p,profile:p.role,draftAttributes:p.attributes});
    assert.deepEqual(entries.map(e=>e.key),p.keys.slice(0,2));
    assert.deepEqual(entries.map(e=>e.score),p.keys.slice(0,2).map(k=>Math.round(p.attributes[k]*5)));
    assert.equal(signingTier(p.cost),p.cost===0?'Standard':p.cost===100000?'Specialist':'Cornerstone');
  }
  assert.deepEqual(signatureSkills({profile:'Poacher'}),[]);
});

test('fixed club pools, variants, forecasts and equal BB rules for all nine opponents',()=>{
  for(let i=0;i<80;i++){
    const pool=draw('team'+i),all=pool.flat(2);
    assert.deepEqual(pool,draw('team'+i));
    assert.equal(new Set(all.map(p=>p.id)).size,162);
    assert.equal(new Set(all.map(p=>p.name)).size,162);
    assert.ok(all.every(p=>Object.values(p.attributes).every(n=>n>=1 && n<=20)));
    assert.equal(highSlots(pool).length,2);
    const picks=aiPlan(i);
    assert.ok(validate(picks));
    assert.equal(spent(picks),1000000);
  }
  for(const shape of shapes)for(const kind of ['free','spread','finish','back']){
    const p=preset(kind,shape);
    assert.ok(validate(p));
    assert.equal(spent(p),kind==='free'?0:budget);
  }
  assert.equal(choose(preset('finish'),11,4),null);
  assert.equal(choose(preset('free'),11,9),null);
  assert.equal(validate(new Array(18)),false);
});

function league(t){
  const ctx=setup(t),wallet=addr(a),payer=Keypair.generate();
  const store=ctx.track(openStore(ctx.file)),division=store.division({wallet,payer,recruitment:true});
  const {id,squad}=ctx.register(a,'Seaside Club');
  const api=(body,key=wallet,epoch=0)=>division.api(new Request(origin+'/api/division/draft',body===undefined?{}:
    {method:'POST',body:JSON.stringify(body)}),{wallet:key,epoch});
  return {ctx,wallet,store,payer,id,team:squad,api,read:async()=>(await api()).json()};
}

test('specialist orders are signed, once per week, owner-only and separate from club funds',async t=>{
  const {ctx,id,read}=league(t);
  const current=()=>ctx.find(a,id);
  const shop=()=>current().specialists;
  const offer=key=>shop().offers.find(o=>o.id===key);
  const book=key=>ctx.act(a,'squadSpecialist',offer(key).terms,id);
  assert.equal(shop(),undefined);
  ctx.act(a,'squadDraft',(await read()).params,id);
  const before=current();
  assert.equal(shop().offers.length,7);
  const terms=offer('silva').terms;
  for(const change of [{fee:'1'},{job:'other'},{end:'0'},{grade:'generational'}]){
    assert.throws(()=>ctx.act(a,'squadSpecialist',{...terms,...change},id));
  }
  assert.throws(()=>ctx.act(b,'squadSpecialist',terms,id));
  assert.throws(()=>book('reed'));
  assert.throws(()=>book('bellini'));
  assert.equal(shop().spent,0);
  const signed=ctx.signed(a,'squadSpecialist',terms,id);
  ctx.submit(a,signed);
  assert.throws(()=>ctx.submit(a,signed));
  assert.throws(()=>ctx.act(a,'squadSpecialist',terms,id));
  assert.throws(()=>book('silva'));
  assert.equal(shop().available,650);
  const report=offer('silva').report;
  assert.equal(report.players.length,2);
  assert.doesNotMatch(JSON.stringify(shop()),/profileSeed|attributes|signature|ability/);
  assert.equal(ctx.find(b,id)?.specialists,undefined);
  ctx.restart();
  assert.deepEqual(offer('silva').report,report);
  book('patel');
  book('santos');
  assert.equal(shop().available,0);
  assert.throws(()=>book('diallo'));
  assert.deepEqual(current().cash,before.cash);
  assert.deepEqual(current().squad.rolePlan,before.squad.rolePlan);
  assert.equal(current().squad.assistant,before.squad.assistant);
  const expired=offer('silva').terms;
  ctx.advance(shop().end-ctx.view(a).now);
  assert.equal(shop().available,1000);
  assert.equal(offer('silva').report,undefined);
  assert.throws(()=>ctx.act(a,'squadSpecialist',expired,id));
  book('silva');
  ctx.act(a,'handover',{wallet:addr(b)},id);
  assert.equal(shop(),undefined);
  ctx.act(b,'accept',{},id);
  const inherited=ctx.find(b,id).specialists;
  assert.equal(inherited.spent,350);
  assert.ok(inherited.offers.every(o=>!o.report));
  assert.ok(inherited.offers.every(o=>o.career.appointments===0));
});

test('specialist bundles reserve, release and settle at most once across restart and cancellation races',async t=>{
  const {ctx,id,read}=league(t);
  ctx.act(a,'squadDraft',(await read()).params,id);
  const shop=()=>ctx.find(a,id).specialists;
  const offer=key=>shop().offers.find(o=>o.id===key);
  const cap=n=>ctx.act(a,'squadStaffCap',{version:offer('silva').terms.version,week:String(shop().week),cap:String(n)},id);
  const sign=(key,changes={})=>ctx.act(a,'squadSpecialist',quote(offer(key),{term:'week',...changes}),id);
  const change=(key,operation)=>ctx.signed(a,'squadStaffChange',{version:offer(key).terms.version,
    week:String(shop().week),ref:offer(key).contract.id,operation},id);
  cap(350);
  assert.throws(()=>sign('silva'));
  assert.throws(()=>sign('diallo',{trait:'passing; pay me'}));
  assert.throws(()=>sign('diallo',{duty:'delegate'}));
  const unselected=draw(id).flat(2).find(p=>p.position==='FW' && !p.cost &&
    !ctx.find(a,id).squad.players.some(selected=>selected.id===p.id));
  sign('diallo',{duty:'prepare',position:'FW',role:unselected.role,trait:unselected.keys[0],budget:'0',age:'35'});
  assert.ok(offer('diallo').report.shortlist.length);
  for(const candidate of offer('diallo').report.shortlist){
    assert.equal(candidate.cost,0);
    assert.equal(candidate.role,unselected.role);
    assert.ok(candidate.traits.includes(unselected.keys[0]));
    assert.deepEqual(Object.keys(candidate).sort(),['age','cost','name','potentialStars','role','technical','traits']);
    assert.ok(candidate.technical>0 && candidate.technical<=5 && candidate.potentialStars.length===2);
  }
  assert.equal(shop().reserved,135);
  assert.equal(shop().spent,135);
  assert.throws(()=>cap(260));
  assert.throws(()=>ctx.submit(a,change('diallo','collect')));
  cap(1000);
  sign('silva');
  ctx.restart();
  ctx.advance(offer('silva').contract.due-ctx.view(a).now);
  const late=change('diallo','collect');
  ctx.submit(a,change('diallo','cancel'));
  assert.throws(()=>ctx.submit(a,late));
  assert.throws(()=>ctx.submit(a,change('diallo','collect')));
  assert.equal(shop().reserved,315);
  const cancel=change('silva','cancel'),collect=change('silva','collect');
  ctx.submit(a,collect);
  assert.throws(()=>ctx.submit(a,cancel));
  assert.throws(()=>ctx.submit(a,collect));
  assert.throws(()=>ctx.submit(a,change('silva','collect')));
  assert.equal(shop().spent,765);
  assert.equal(shop().reserved,0);
  assert.equal(shop().completed,3);
  assert.deepEqual(shop().service,{contracts:2,requested:4,completed:3,released:135,
    averageFee:255,modelCalls:0,automaticRetries:0});
  ctx.advance(shop().end-ctx.view(a).now);
  assert.equal(shop().spent,0);
  assert.equal(shop().archive[0].released,135);
  sign('silva');
  ctx.advance(shop().end-ctx.view(a).now);
  assert.equal(shop().archive.at(-1).released,315);
  assert.equal(shop().reserved,0);
});

test('signed scout packages follow verified qualifications and revoke exact access on cancellation',async t=>{
  const {ctx,id,read,wallet,store}=league(t);
  ctx.act(a,'squadDraft',(await read()).params,id);
  const current=()=>ctx.find(a,id);
  const shop=()=>current().specialists;
  const scout=()=>shop().offers.find(o=>o.id==='diallo');
  const hire=params=>ctx.act(a,'squadSpecialist',params,id);
  const db=ctx.track(new DatabaseSync(ctx.file));
  const visible=async()=>{
    const data=await (await officeApi(new Request(origin+'/api/office'),ctx.office,{wallet,epoch:0})).json();
    const p=data.clubs.find(c=>c.id===id).squad.players[0];
    assert.doesNotMatch(JSON.stringify(p),/"profileRatings"|"profileSeed"|"ceiling"|"attributes"|"forecastKey"/);
    return p.assessment;
  };
  const first=scout().terms;
  assert.throws(()=>hire({...first,coverage:'generational',qualification:'Senior',maximum:'500',fee:'500'}));
  assert.throws(()=>hire({...first,coverage:'good'}));
  assert.throws(()=>hire({...first,qualification:'Qualified'}));
  for(let week=0;week<8;week++){
    const offer=scout();
    assert.equal(offer.career.experience,week);
    assert.equal(offer.terms.coverage,week<3?'mid':'good');
    assert.equal(offer.terms.fee,'150');
    const order=week===1?quote(offer,{term:'job',coverage:'good'}):offer.terms;
    if(week===1)assert.equal(order.maximum,'300');
    hire(order);
    const report=await visible();
    assert.equal(report.grade,order.coverage);
    assert.equal(report.ranges.passing.length,2);
    const doc={fixture:'game'+week,club:id,kind:'division',at:ctx.view(a).now+1,opponent:'Rivals',score:[2,1],players:[]};
    db.prepare('INSERT INTO office_reports VALUES(?,?,?,?,?)').run(id,doc.fixture,doc.kind,doc.at,JSON.stringify(doc));
    ctx.advance(shop().end-ctx.view(a).now);
    assert.equal(current().squad.scoutGrade,'none');
    assert.throws(()=>hire(order));
  }
  assert.equal(scout().terms.qualification,'Senior');
  assert.equal(scout().terms.coverage,'good');
  assert.equal(quote(scout(),{term:'week',coverage:'generational'}).maximum,'900');
  hire(quote(scout(),{term:'job',coverage:'generational'}));
  ctx.restart();
  assert.equal(shop().spent,500);
  assert.deepEqual((await visible()).ranges.passing,[current().squad.players[0].profileRatings.passing]);
  const fixture=(await (await ctx.fixture(a,'',{clubId:id,opponent:'computer'})).json()).id;
  const match=async()=> (await (await ctx.fixture(a,'/'+fixture)).json()).clubs;
  const teams=await match();
  assert.ok(teams[0].squad.every(p=>p.assessment.ranges.passing.length===1));
  assert.ok(teams[1].squad.every(p=>p.assessment.ranges.passing.length===2));
  const initial=await (await ctx.fixture(a,'/'+fixture)).json();
  const live=await (await ctx.fixture(a,'/'+fixture+'/ready',initial.defaults[0])).json();
  assert.ok(live.clubs[0].squad.every(p=>p.assessment.grade==='generational'));
  const row=store.read(fixture),state=JSON.parse(row.state);
  for(let i=1;i<=40 && state.live;i++)advanceLiveFixture(state,state.live.startedAt+i*60000,{fastForward:true});
  assert.ok(state.result && store.update(fixture,row.version,state));
  assert.ok((await match())[0].squad.every(p=>p.assessment.ranges.passing.length===1));
  ctx.act(a,'squadStaffChange',{version:current().squad.version,week:String(shop().week),ref:scout().contract.id,operation:'cancel'},id);
  assert.equal(shop().spent,500);
  assert.equal((await visible()).ranges.passing.length,2);
  assert.ok((await match())[0].squad.every(p=>p.assessment.ranges.passing.length===2));
});

test('scout coverage survives assistant changes without transferring to the next owner',async t=>{
  const {ctx,id,read}=league(t);
  ctx.act(a,'squadDraft',(await read()).params,id);
  const current=()=>ctx.find(a,id);
  ctx.act(a,'squadSpecialist',current().specialists.offers.find(o=>o.id==='diallo').terms,id);
  const squad=current().squad;
  ctx.act(a,'squadAssistant',{version:squad.version,season:squad.recruitment.season,mode:'scout'},id);
  assert.equal(current().squad.scoutGrade,'mid');
  ctx.act(a,'handover',{wallet:addr(b)},id);
  assert.equal(current().squad.scoutGrade,'none');
  ctx.act(b,'accept',{},id);
  assert.equal(ctx.find(b,id).squad.scoutGrade,'none');
});

test('career context only counts final competitive results for this club during a signed appointment',async t=>{
  const {ctx,id,read}=league(t);
  ctx.act(a,'squadDraft',(await read()).params,id);
  const scout=()=>ctx.find(a,id).specialists.offers.find(o=>o.id==='diallo');
  const db=ctx.track(new DatabaseSync(ctx.file));
  ctx.act(a,'squadSpecialist',scout().terms,id);
  const at=ctx.view(a).now;
  const append=(fixture,club,kind,time,extra={})=>{
    const doc={fixture,club,kind,at:time,opponent:'Rivals',score:[2,1],players:[],...extra};
    db.prepare('INSERT INTO office_reports VALUES(?,?,?,?,?)').run(club,fixture,kind,time,JSON.stringify(doc));
  };
  append('earlier',id,'division',at-1);
  append('other','another','league',at+1);
  append('practice',id,'friendly',at+1);
  append('void',id,'cup',at+1,{ruling:'abandoned'});
  append('played',id,'division',at+1);
  assert.equal(scout().career.recent[0].results.wins,0);
  ctx.advance(2);
  assert.deepEqual(scout().career.recent[0].results,{wins:1,draws:0,losses:0});
  assert.equal(scout().career.experience,0);
  ctx.advance(86400000);
  ctx.restart();
  assert.equal(scout().career.experience,1);
  assert.equal(scout().career.recent[0].results.wins,1);
  assert.equal(ctx.find(a,id).specialists.offers.find(o=>o.id==='silva').career.experience,0);
});

test('named specialist training shares manual limits, respects rest and stops on revocation',async t=>{
  const {ctx,id,read,wallet}=league(t);
  ctx.act(a,'squadDraft',(await read()).params,id);
  const current=()=>ctx.find(a,id);
  const shop=()=>current().specialists;
  const offer=()=>shop().offers.find(o=>o.id==='patel');
  const training=()=>ctx.training.view(wallet).teams[0];
  const player=shop().targets[0].id;
  const hire=extra=>ctx.act(a,'squadSpecialist',quote(offer(),{term:'job',duty:'delegate',player,...extra}),id);
  const next=()=>ctx.advance(shop().end-ctx.view(a).now);
  assert.throws(()=>hire({player:'someone else'}));
  assert.throws(()=>hire({skill:'transfer'}));
  const day=1+Math.floor((ctx.view(a).now-shop().week)*7/86400000);
  hire({rest:String(day)});
  ctx.training.tick();
  assert.equal(training().staffWait,'Reserved rest day');
  assert.equal(training().plans.length,0);
  next();
  hire({});
  ctx.training.tick();
  assert.equal(training().available,5);
  assert.equal(training().plans[0].primary.mint,player);
  assert.equal(training().plans[0].specialist,true);
  ctx.act(a,'squadStaffChange',{version:current().squad.version,week:String(shop().week),
    ref:offer().contract.id,operation:'cancel'},id);
  ctx.advance(61000);ctx.training.tick();
  assert.equal(training().available,6);
  assert.equal(training().report[0].status,'released');
  next();
  hire({});
  ctx.training.tick();
  ctx.training.absence(player,shop().week,'protected rest');
  ctx.advance(61000);ctx.training.tick();
  assert.equal(training().report[0].status,'released');
  next();
  hire({});
  ctx.training.tick();ctx.restart();ctx.advance(61000);ctx.training.tick();ctx.training.tick();
  assert.equal(training().report[0].status,'completed');
  assert.equal(training().report[0].weight,100);
  assert.equal(training().available,5);
  assert.equal(training().plans.length,0);
  assert.equal(offer().career.trained,1);
  assert.equal(offer().career.experience,0);
  next();ctx.restart();
  assert.equal(offer().career.experience,1);
  assert.equal(offer().career.trained,1);
  assert.equal(offer().career.appointments,4);
  assert.ok(offer().career.recent[0].stars>=1);
  assert.doesNotMatch(JSON.stringify(offer().career),/ability|signature|player|mint|wallet|nonce|skillGain/);
});

test('specialist respects manual locks and free assistant cannot bypass the named rest day',async t=>{
  const {ctx,id,read,wallet}=league(t);
  ctx.act(a,'squadDraft',(await read()).params,id);
  const current=()=>ctx.find(a,id);
  const {week,now,epoch,teams:[team]}=ctx.training.view(wallet);
  const {name,mint,proof}=team.players[0];
  const order={origin,wallet,epoch,team:team.id,week,expires:now+90000,action:'book',id:randomUUID(),
    primary:{name,mint,proof,skill:'passing'},backup:null,repeat:false};
  ctx.training.submit(wallet,origin,{order,signature:
    Buffer.from(ed25519.sign(Buffer.from(weekMessage(order)),a.secretKey.slice(0,32))).toString('base64')});
  const hire=rest=>ctx.act(a,'squadSpecialist',quote(current().specialists.offers.find(o=>o.id==='patel'),
    {term:'job',duty:'delegate',player:mint,rest}),id);
  hire('0');ctx.training.tick();
  assert.equal(ctx.training.view(wallet).teams[0].staffWait,'Existing session protected');
  ctx.advance(61000);ctx.training.tick();
  assert.equal(ctx.training.view(wallet).teams[0].report[0].weight,100);
  ctx.advance(current().specialists.end-ctx.view(a).now);
  hire('1');
  ctx.act(a,'squadAssistant',{version:current().squad.version,season:current().squad.recruitment.season,mode:'training'},id);
  ctx.training.tick();
  const plans=ctx.training.view(wallet).teams[0].plans;
  assert.equal(plans.length,6);
  assert.ok(plans.every(p=>p.primary.mint!==mint));
});

test('private shortlist survives reopening without changing terms or trusting out-of-draw references',async t=>{
  const {ctx,api,id,read}=league(t);
  const {params,state}=await read();
  const order=pins=>({club:id,version:params.version,action:{type:'shortlist',pins}});
  for(const pins of [null,{},[1,1],[3.5],[-1],['1'],[162],Array.from({length:19},(_,i)=>i)]){
    assert.equal((await api(order(pins))).status,409);
  }
  const pins=[161,0,41],request=order(pins);
  assert.equal((await api(request,addr(b))).status,403);
  assert.equal((await api({...request,action:{...request.action,picks:state.picks}})).status,409);
  const race=await Promise.all([api(request),api(request)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  const after=await read();
  assert.deepEqual(after.state,{...state,pins});
  assert.notEqual(after.params.version,params.version);
  assert.deepEqual(after.params,{...params,version:after.params.version});
  assert.equal(ctx.find(a,id).squad.recruitment.pins,undefined);
  assert.throws(()=>ctx.act(a,'squadDraft',params,id));
  ctx.act(a,'squadDraft',after.params,id);
  assert.equal((await api({...request,version:after.params.version})).status,409);
  assert.equal(ctx.find(a,id).squad.recruitment.pins,undefined);
});
test('the full draft search ranks only shown attributes and honours both spending limits',()=>{
  const pool=draw('directory');
  const layout={slots:pool.map(t=>t[0][0].position),xi:Array.from({length:11},(_,i)=>i)};
  const picks=preset('finish'),data={pool,layout,picks,pins:[0,161]};
  const copy=structuredClone(data);
  const all=poolRows(data);
  assert.equal(all.length,162);
  assert.equal(new Set(all.map(r=>r.key)).size,162);
  assert.equal(all.filter(r=>r.selected).length,18);
  assert.deepEqual(poolRows(data,{pinned:true}).map(r=>r.key).sort((a,b)=>a-b),[0,161]);
  const fw=poolRows(data,{position:'FW',fee:'300000',sort:'finishing'});
  assert.equal(fw.length,4);
  assert.ok(fw.every((r,i)=>r.role==='Poacher' && (!i||fw[i-1].rank>=r.rank)));
  assert.deepEqual(poolRows(data,{sort:'constructor'}),[]);
  assert.equal(poolRows(data,{query:fw[0].name}).length,1);
  assert.equal(poolRows(data,{fits:true,fee:'300000'}).length,6);
  for(const row of all){
    assert.equal(row.canPick,!!choose(picks,row.i,row.n));
    assert.equal(row.attributes,undefined);
  }
  assert.deepEqual(data,copy);
});
test('draft cannot be reset, overdrawn, edited by another session or activated through a free squad',async t=>{
  const {ctx,store,wallet,payer,id,team,api,read}=league(t);
  assert.throws(()=>store.division({wallet,payer}));
  assert.throws(()=>ctx.act(a,'squadFree',{version:team.version,offer:team.free},id));
  assert.equal((await ctx.fixture(a,'',{clubId:id,opponent:'computer'})).status,403);
  assert.throws(()=>ctx.act(a,'squadPromote',{version:team.version,player:team.academy[0].id},id));
  assert.equal((await api(undefined,addr(b))).status,403);
  assert.equal((await api(undefined,wallet,7)).status,409);
  const initial=await read();
  assert.ok(initial.pool.flat(2).every(p=>!('band' in p || 'stage' in p || 'range' in p)));
  assert.ok(initial.pool.flat(2).every(p=>{
    const skills=p.cost?p.profileRatings:p.assessment.ranges;
    return skills.tenacity && !('ambition' in skills);
  }));
  const {version:prior,season}=initial.params;
  assert.equal((await api({club:id,version:prior,action:{type:'swap',pair:[0,1]}})).status,409);
  ctx.act(a,'squadAssistant',{version:prior,season,mode:'scout'},id);
  const {pool,params}=await read(),{version}=params;
  const high=highSlots(pool);
  const select={type:'select',shape:'4-4-2',picks:preset('free')};
  for(const action of [null,{},'play',{...select,picks:Array(18).fill(3)},
    {...select,picks:[6,6,6,...Array(15).fill(0)]},{...select,shape:'constructor'},
    {...select,price:0},{...select,picks:['1',...Array(17).fill(0)]},
    {type:'swap',pair:high},{type:'play',tactic:'constructor'},{type:'play',tactic:'press',score:[5,0]}]){
    assert.equal((await api({club:id,version,action})).status,409);
  }
  assert.equal((await api({club:'other',version,action:select})).status,409);
  assert.equal((await api({club:id,version,action:select,price:0})).status,409);
  assert.deepEqual((await read()).params,params);
  const to=pool.findIndex((_,i)=>!high.includes(i)),pair=[high[0],to],swap={type:'swap',pair};
  const moved=await (await api({club:id,version,action:swap})).json();
  assert.deepEqual(moved.state.swap,pair);
  assert.equal((await api({club:id,version:moved.params.version,action:swap})).status,409);
  const game={club:id,version:moved.params.version,action:{type:'play',tactic:'press'}};
  const responses=await Promise.all([api(game),api(game)]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  const after=await read();
  const {appearances,shots}=after.state.game;
  const trial=squad(poolFor(pool,pair),after.state.game.picks);
  assert.ok(appearances.length>=11&&appearances.length<=16);
  assert.equal(new Set(appearances.map(p=>p.playerId)).size,appearances.length);
  assert.equal(appearances.reduce((n,p)=>n+p.shots,0),shots[0]);
  for(const line of appearances){
    assert.ok(trial.some(p=>p.id===line.playerId));
    assert.deepEqual(Object.keys(line).sort(),['assists','chancesCreated','goals','minutes','playerId','rating','regains','saves','shots']);
    assert.ok(Number.isFinite(line.rating)&&line.rating>=0&&line.rating<=10);
  }
  assert.equal((await api({...game,version:after.params.version})).status,409);
  assert.deepEqual((await read()).state.game,after.state.game);
  const {params:final}=await (await api({club:id,version:after.params.version,action:select})).json();
  assert.throws(()=>ctx.act(a,'squadDraft',params,id));
  ctx.act(a,'squadDraft',final,id);
  const active=ctx.find(a,id).squad;
  assert.deepEqual(active.players.map(p=>p.range),squad(poolFor(pool,pair),select.picks).map(p=>p.range));
  assert.ok(active.players.every(p=>!p.grantClaimBB && p.kind==='club-bound'));
  assert.equal(active.recruitment.expiredBB,budget);
  assert.equal((await api()).status,409);
});

test('the season badge is a fixed design in the signed offer, separate from the pool, forecast and cost',async t=>{
  const {ctx,api,id,read}=league(t);
  const initial=await read(),version=initial.params.version;
  const change=badge=>({club:id,version,action:{type:'badge',badge}});
  for(const bad of ['constructor','<svg onload=alert()>','Alder Town',null,['Blue moon']]){
    assert.equal((await api(change(bad))).status,409);
  }
  assert.equal((await api(change('Blue moon'),addr(b))).status,403);
  assert.equal((await api(change('Blue moon'))).status,200);
  const after=await read();
  assert.deepEqual(after.pool,initial.pool);
  assert.deepEqual(after.state.picks,initial.state.picks);
  assert.equal(after.params.spendBB,initial.params.spendBB);
  assert.equal(after.params.badge,'Blue moon');
  assert.notEqual(after.params.offer,initial.params.offer);
  assert.equal((await api(change('Red sails'))).status,409);
  assert.throws(()=>ctx.act(a,'squadDraft',{...after.params,badge:'Red sails'},id));
  ctx.act(a,'squadDraft',after.params,id);
  ctx.restart();
  assert.equal(ctx.find(a,id).squad.recruitment.badge,'Blue moon');
});

test('owner signs exact offer once, grants stay with paid recruits and cannot issue sale authority',async t=>{
  const {ctx,api,id,team,wallet,read}=league(t);
  const picks=preset('finish','4-2-3-1');
  const {params}=await (await api({club:id,version:team.version,action:{type:'select',shape:'4-2-3-1',picks}})).json();
  assert.equal(params.spendBB,'1000000');
  for(const key of Object.keys(params))assert.throws(()=>ctx.act(a,'squadDraft',{...params,[key]:'bad'},id));
  assert.throws(()=>ctx.act(b,'squadDraft',params,id));
  const signed=ctx.signed(a,'squadDraft',params,id);
  const selected=squad((await read()).pool,picks);
  ctx.submit(a,signed);
  assert.throws(()=>ctx.submit(a,signed));
  assert.throws(()=>ctx.act(a,'squadDraft',params,id));
  ctx.restart();
  ctx.advance(7*86400000);
  const saved=ctx.find(a,id).squad;
  assert.equal(saved.recruitment.claims.reduce((sum,x)=>sum+x.fundedBB,0),budget);
  assert.equal(saved.recruitment.spentBB,budget);
  assert.equal(saved.recruitment.expiredBB,0);
  assert.equal(saved.players.length,18);assert.equal(saved.academy.length,12);
  const training=ctx.training.view(wallet).teams.find(x=>x.id==='office:'+id);
  assert.deepEqual(training.players.map(p=>p.playerId),selected.map(p=>p.id));
  for(const [i,p] of saved.players.entries()){
    assert.equal(p.id,selected[i].id);
    if(selected[i].cost)assert.deepEqual(p.attributes,selected[i].attributes);
    else for(const [key,value] of Object.entries(p.attributes)){
      const [low,high]=selected[i].assessment.ranges[key];
      assert.ok(value*5>=low && value*5<=high);
    }
    assert.equal(p.grantClaimBB??0,selected[i].cost);
    assert.throws(()=>ctx.office.starters.marketTitle(id,p.id));
    if(!p.grantClaimBB)continue;
    const [loss,even,profit]=p.resale;
    assert.equal(loss.independent.writtenOff,p.fee/2);
    assert.equal(loss.independent.sellerProceeds,0);
    assert.equal(loss.connected.carried,p.fee/2);
    assert.equal(loss.connected.writtenOff,0);
    assert.equal(even.independent.recovered,p.fee);
    assert.equal(profit.independent.sellerProceeds,p.fee/2);
  }
  assert.deepEqual(ctx.office.starters.marketPlayers(id,'test',saved),[]);
  assert.equal(saved.incoming,'eligible');
});

test('signing rollback, private development limits and seven daily training cycles',async t=>{
  const {ctx,api,team,id,wallet}=league(t);
  const db=ctx.track(new DatabaseSync(ctx.file));
  const action={type:'select',shape:'4-4-2',picks:preset('spread')};
  const {params}=await (await api({club:id,version:team.version,action})).json();
  const signed=ctx.signed(a,'squadDraft',params,id);
  db.exec(`CREATE TRIGGER interrupt_draft BEFORE INSERT ON coast_development
    WHEN (SELECT count(*) FROM coast_development)=4 BEGIN SELECT RAISE(ABORT,'interrupted'); END`);
  assert.throws(()=>ctx.submit(a,signed),/interrupted/);
  assert.equal(ctx.find(a,id).squad.active,false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM coast_development').get().n,0);
  db.exec('DROP TRIGGER interrupt_draft');
  ctx.submit(a,signed);
  const limits=db.prepare('SELECT * FROM coast_development ORDER BY player').all();
  assert.equal(limits.length,18);
  const before=ctx.find(a,id).squad;
  for(const {player,ceiling} of limits){
    const p=before.players.find(x=>x.id===player);
    assert.equal(p.range,undefined);
    const internal=ctx.office.starters.ensure(id).roster.find(x=>x.id===player);
    assert.ok(internal.range[0]<=ceiling && ceiling<=internal.range[1]);
    assert.equal(p.ceiling,undefined);
  }
  const [limit]=limits;
  db.prepare('INSERT INTO wage_mint_assessments VALUES(?,?,?,?)').run(limit.player,limit.ceiling,'at limit',1);
  for(let i=0;i<7;i++){
    ctx.training.tick();ctx.training.tick();
    ctx.advance(86400000);ctx.restart();
  }
  const after=ctx.find(a,id).squad;
  assert.deepEqual(db.prepare('SELECT * FROM coast_development ORDER BY player').all(),limits);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM training_progress').get().n,7*18);
  assert.equal(after.players.find(p=>p.id===limit.player).ability,limit.ceiling);
  assert.equal(after.players.filter(p=>p.ability===202).length,17);
  assert.equal(ctx.training.view(wallet).teams[0].players.some(p=>p.ceiling!==undefined),false);
  assert.deepEqual(after.recruitment,before.recruitment);
});

test('the drafted striker receives two signed fractional gains once, only for future fixtures',async t=>{
  const {ctx,api,team,id,wallet}=league(t);
  const {params}=await (await api({club:id,version:team.version,action:{type:'select',shape:'4-4-2',picks:preset('finish')}})).json();
  ctx.act(a,'squadDraft',params,id);
  const training=()=>ctx.training.view(wallet);
  const {week,now,teams}=training();
  const {mint,name,proof}=teams[0].players[9];
  const player=()=>ctx.find(a,id).squad.players[9];
  const before=player();
  const pending=ctx.office.starters.friendly(id,'open');
  for(let n=0;n<2;n++){
    const order={action:'book',origin,wallet,epoch:0,team:teams[0].id,id:randomUUID(),week,expires:now+90000,
      primary:{mint,name,proof,skill:'finishing'},backup:null,repeat:false};
    const signature=Buffer.from(ed25519.sign(Buffer.from(weekMessage(order)),a.secretKey.slice(0,32))).toString('base64');
    for(let i=0;i<2;i++)ctx.training.submit(wallet,origin,{order,signature});
  }
  assert.equal(training().teams[0].available,4);
  ctx.advance(61000);
  ctx.training.tick();ctx.training.tick();
  const report=training().teams[0].report;
  assert.deepEqual(report.map(r=>r.weight),[50,100]);
  assert.deepEqual(report.map(r=>r.skillGain),[60,120]);
  assert.ok(report.every(r=>r.drafted && r.playerId===before.id));
  const next=ctx.office.starters.friendly(id,'next');
  assert.equal(pending.ratings[before.id].finishing,before.attributes.finishing);
  assert.equal(next.ratings[before.id].finishing,before.attributes.finishing+0.18);
  ctx.restart();
  assert.equal(player().attributes.finishing,next.ratings[before.id].finishing);
  assert.equal(player().ability,before.ability);
  const base={position:'FW',ability:200};
  assert.deepEqual(friendlyAttributes(base),friendlyAttributes({...base,skillGains:{finishing:180}}));
});

test('assistant is owner-signed and revocable, without a forecast oracle or hidden limits in client responses',async t=>{
  const {ctx,api,id,read,wallet}=league(t);
  const draft=await read(),{version,season}=draft.params;
  const hire=mode=>({version,season,mode});
  const before=draft.pool.flat(2);
  assert.equal(before.length,162);
  assert.ok(before.every(p=>!('stage'in p||'band'in p||'range'in p)));
  assert.doesNotMatch(JSON.stringify(draft),/forecastKey|ceiling|signature/);
  for(const p of [hire('admin'),{...hire('both'),fee:'0'},{...hire('training'),season:'other'}])
    assert.throws(()=>ctx.act(a,'squadAssistant',p,id));
  assert.throws(()=>ctx.act(b,'squadAssistant',hire('both'),id));
  const signed=ctx.signed(a,'squadAssistant',hire('scout'),id);
  const changed=structuredClone(signed);changed.order.params.mode='both';
  assert.throws(()=>ctx.submit(a,changed));
  ctx.submit(a,signed);
  assert.throws(()=>ctx.submit(a,signed));
  const reported=await read();
  assert.ok(reported.pool.flat(2).every(p=>p.range.length===2 && !('ceiling'in p)));
  assert.equal(reported.params.offer,draft.params.offer);
  const high=highSlots(reported.pool);
  const pair=[high[0],reported.pool.findIndex((_,i)=>!high.includes(i))];
  assert.equal((await api({club:id,version:reported.params.version,action:{type:'swap',pair}})).status,200);
  const swapped=await read();
  ctx.act(a,'squadAssistant',{version:swapped.params.version,season,mode:'off'},id);
  const hidden=await read();
  assert.deepEqual(hidden.pool,draft.pool);
  assert.equal(hidden.state.swap,null);
  assert.equal(hidden.params.offer,swapped.params.offer);
  assert.equal((await api({club:id,version:hidden.params.version,action:{type:'swap',pair}})).status,409);
  ctx.act(a,'squadDraft',hidden.params,id);
  ctx.training.tick();
  assert.equal(ctx.training.view(wallet).teams[0].available,6);
  assert.ok(ctx.find(a,id).squad.players.every(p=>!('range'in p)));
});

test('assistant selects eligible XI and fills remaining training slots once, retaining manual bookings after dismissal',async t=>{
  const {ctx,read,wallet,id,store}=league(t);
  const {params}=await read();
  ctx.act(a,'squadDraft',params,id);
  const team=()=>ctx.find(a,id).squad;
  const appoint=mode=>ctx.act(a,'squadAssistant',{version:team().version,season:params.season,mode},id);
  const original=team().rolePlan;
  const excluded=original.xi[0];
  ctx.office.starters.admin({action:'suspended',club:id,players:[excluded]});
  const training=()=>ctx.training.view(wallet).teams[0];
  const {week,now,teams}=ctx.training.view(wallet);
  const {mint,name,proof}=teams[0].players[9];
  const order={action:'book',origin,wallet,epoch:0,team:teams[0].id,id:randomUUID(),week,expires:now+90000,
    primary:{mint,name,proof,skill:'finishing'},backup:null,repeat:true};
  const signature=Buffer.from(ed25519.sign(Buffer.from(weekMessage(order)),a.secretKey.slice(0,32))).toString('base64');
  ctx.training.submit(wallet,origin,{order,signature});
  appoint('both');
  assert.equal(team().assistant,'both');
  const preview=team().suggestedXI;
  assert.equal(preview.reasons.length,11);
  assert.ok(preview.reasons.every(r=>r.slot && r.strengths.length===2));
  assert.deepEqual(team().suggestedXI,preview);
  assert.doesNotMatch(JSON.stringify(ctx.view(a)),/forecastKey|"signature"|"delegation"/);
  const {id:fixture}=await (await ctx.fixture(a,'',{opponent:'computer',clubId:id})).json();
  const fixed=JSON.parse(store.read(fixture).state);
  assert.equal(fixed.plans[0],null);
  assert.equal(fixed.plans[1].tactic,'balanced');
  assert.equal(fixed.friendlyRatings.practice,true);
  assert.equal(new Set(fixed.officeSelection.xi).size,11);
  assert.deepEqual(fixed.officeSelection.xi,preview.xi);
  assert.ok(!fixed.officeSelection.xi.includes(excluded));
  ctx.training.tick();ctx.restart();ctx.training.tick();
  assert.equal(training().plans.filter(p=>p.assistant).length,5);
  assert.equal(training().plans.filter(p=>p.focus?.other && p.focus.other!==p.primary.skill).length,5);
  assert.equal(training().report.filter(r=>r.assistant && r.focus).length,5);
  assert.doesNotMatch(JSON.stringify(training()),/"delegation"|"signature"|"appointment"/);
  assert.equal(new Set(training().plans.map(p=>p.primary.mint)).size,6);
  assert.equal(training().available,0);
  assert.ok(team().players.every(p=>!p.assessment.sessions));
  ctx.advance(61000);ctx.training.tick();ctx.training.tick();
  assert.equal(team().players.filter(p=>p.assessment.sessions===1).length,6);
  for(const p of team().players){
    const [lo,hi]=p.assessment.ranges.passing;
    assert.ok(p.assessment.sessions?hi-lo<=14:hi-lo>=19);
  }
  assert.equal(training().report.filter(p=>p.status==='completed').length,6);
  ctx.advance(86400000);ctx.training.tick();
  assert.equal(training().available,0);
  appoint('off');ctx.advance(61000);ctx.training.tick();
  assert.equal(training().available,5);
  assert.equal(training().report.filter(p=>p.status==='completed').length,7);
  assert.equal(training().report.filter(p=>p.status==='released').length,5);
  assert.deepEqual(JSON.parse(store.read(fixture).state),fixed);
  assert.equal(team().assistant,'off');
  assert.equal(team().suggestedXI,undefined);
  assert.ok(team().players.every(p=>!p.range));
});

test('a manager can reclaim an assistant slot and keep it after restart',async t=>{
  const {ctx,read,wallet,id}=league(t);
  const {params}=await read();
  ctx.act(a,'squadDraft',params,id);
  const squad=()=>ctx.find(a,id).squad;
  ctx.act(a,'squadAssistant',{version:squad().version,season:params.season,mode:'training'},id);
  assert.equal(squad().suggestedXI,undefined);
  ctx.training.tick();
  const {week,now,teams:[team],epoch}=ctx.training.view(wallet);
  const {id:booking,primary}=team.plans[0];
  const submit=order=>ctx.training.submit(wallet,origin,{order,signature:
    Buffer.from(ed25519.sign(Buffer.from(weekMessage(order)),a.secretKey.slice(0,32))).toString('base64')});
  const common={origin,wallet,epoch,team:team.id,week,expires:now+90000};
  submit({...common,action:'stop',id:booking});
  ctx.restart();ctx.training.tick();
  assert.equal(ctx.training.view(wallet).teams[0].available,1);
  const manual={...common,action:'book',id:randomUUID(),primary,backup:null,repeat:false};
  assert.throws(()=>submit({...manual,focus:{other:'passing'}}));
  submit(manual);
  ctx.training.tick();
  const updated=ctx.training.view(wallet).teams[0];
  assert.equal(updated.available,0);
  assert.equal(updated.plans.filter(p=>p.assistant).length,5);
  assert.ok(updated.plans.some(p=>p.id===manual.id && !p.assistant && !p.focus));
});

test('only a generational bot sees 47, even after many matches and private sessions',()=>{
  const p={position:'MF',kind:'club-bound',profileRatings:{passing:47}};
  const shown=(grade,minutes,sessions)=>skillText({assessment:assessment(p,grade,minutes,sessions)},'passing');
  assert.deepEqual(grades.map(g=>shown(g)),['38–62','40–60','45–55','45–50','47']);
  assert.equal(shown('cheap',30,0),'45–55');
  assert.equal(shown('cheap',30,1),'45–50');
  for(const grade of grades.slice(0,-1))assert.equal(shown(grade,9000,200),'45–50');
  assert.throws(()=>shown('forged'));
});

test('a larger development gap widens both reports until the club has seen the player',()=>{
  const player={kind:'club-bound',position:'MF',profileRatings:{passing:47},range:[550,640]};
  const young=assessment({...player,ability:200},'cheap');
  const mature=assessment({...player,ability:520},'cheap');
  assert.deepEqual(young.ranges.passing,[38,62]);
  assert.deepEqual(mature.ranges.passing,[40,60]);
  assert.ok(young.potentialStars[0]<mature.potentialStars[0]);
  assert.ok(young.forecastRange[1]>mature.forecastRange[1]);
  const trained=assessment({...player,ability:200},'cheap',0,2);
  assert.deepEqual(trained.ranges.passing,[45,50]);
  assert.ok(trained.forecastRange[1]<young.forecastRange[1]);
  assert.deepEqual(assessment({...player,ability:200},'generational').ranges.passing,[47]);
});

test('manager commands cannot upgrade a coach, and changing or revoking duties rechecks grade',async t=>{
  const {ctx,id,read,wallet}=league(t);
  const admin=grade=>ctx.office.starters.admin({action:'scout-grade',grade,club:id});
  const appoint=(mode,extra={})=>{
    const team=ctx.find(a,id).squad;
    ctx.act(a,'squadAssistant',{version:team.version,season:team.recruitment.season,mode,...extra},id);
  };
  assert.throws(()=>admin('generational'));
  assert.throws(()=>appoint('scout',{grade:'generational'}));
  appoint('scout');
  assert.throws(()=>admin('forged'));
  for(const grade of grades.slice(1)){
    admin(grade);
    const {pool}=await read();
    const p=pool[0][0][0];
    assert.equal(p.assessment.grade,grade);
    const raw=draw(id,ctx.office.starters.ensure(id).forecastKey)[0][0][0];
    const band=p.assessment.ranges.passing;
    assert.ok(band[0]<=raw.attributes.passing*5 && band.at(-1)>=raw.attributes.passing*5);
    assert.equal(band.length,grade==='generational'?1:2);
    assert.doesNotMatch(JSON.stringify(p),/"profileSeed"|"forecastKey"|"ceiling"|"attributes"/);
  }
  appoint('selection');
  ctx.act(a,'squadDraft',(await read()).params,id);
  const readSkill=async()=>{
    const data=await (await officeApi(new Request(origin+'/api/office'),ctx.office,{wallet,epoch:0})).json();
    return data.clubs.find(c=>c.id===id).squad.players[0].assessment;
  };
  const exact=await readSkill();
  assert.equal(exact.grade,'generational');
  assert.deepEqual(exact.ranges.passing,[ctx.find(a,id).squad.players[0].profileRatings.passing]);
  const fixture=(await (await ctx.fixture(a,'',{clubId:id,opponent:'computer'})).json()).id;
  const match=async()=> (await (await ctx.fixture(a,'/'+fixture)).json()).clubs;
  const teams=await match();
  assert.ok(teams[0].squad.every(p=>p.assessment.ranges.passing.length===1));
  assert.ok(teams[1].squad.every(p=>p.assessment.ranges.passing.length===2));
  appoint('off');
  ctx.restart();
  assert.equal((await readSkill()).grade,'none');
  assert.ok((await match())[0].squad.every(p=>p.assessment.ranges.passing.length===2));
  appoint('scout');
  assert.equal((await readSkill()).grade,'cheap');
});

test('an unscouted developing goalkeeper has distinct bounded skill estimates',()=>{
  const p={kind:'club-bound',position:'GK',ability:200,range:[550,640],
    profileRatings:{handling:47,reflexes:57,kicking:67,oneOnOnes:77}};
  const raw=assessment(p);
  assert.deepEqual(raw.ranges,{handling:[36,64],reflexes:[46,74],kicking:[56,84],oneOnOnes:[66,94]});
  assert.deepEqual(assessment(p,'none',90).ranges.handling,[39,61]);
  assert.deepEqual(assessment(p,'none',0,2).ranges.handling,[45,55]);
  assert.ok(raw.potentialStars[0]<raw.potentialStars[1]);
  for(let value=1;value<=100;value++){
    const player={...p,profileRatings:{handling:value}};
    let prev=[0,101];
    for(const grade of grades.slice(0,-1)){
      const [lo,hi]=assessment(player,grade).ranges.handling;
      assert.ok(lo<=value && value<=hi && hi-lo<=28 && lo<hi);
      assert.ok(prev[0]<=lo && hi<=prev[1] && hi-lo<prev[1]-prev[0]);
      prev=[lo,hi];
    }
  }
});

test('scouting intervals contain every fractional skill and narrow without exposing a point',()=>{
  for(let i=100;i<=10000;i++){
    const value=i/100;
    let prev=[0,101];
    for(let level=0;level<=3;level++){
      const [lo,hi]=interval(value,level);
      assert.ok(lo>=prev[0] && hi<=prev[1] && lo<=value && value<=hi && hi-lo>=3);
      assert.ok(hi-lo<prev[1]-prev[0]);
      prev=[lo,hi];
    }
  }
});

test('free recruits keep private skills across draft, club, practice, live play and replay',async t=>{
  const {ctx,id,wallet,read,store}=league(t);
  const office=async()=> (await officeApi(new Request(origin+'/api/office'),ctx.office,{wallet,epoch:0})).json();
  const hidden=p=>{
    assert.doesNotMatch(JSON.stringify(p),/"(?:profileSeed|attributes|draftAttributes|ratings100|profileRatings|skillGains|passingAlias|defending|forecastKey|ceiling)"\s*:(?!\[)/);
    assert.ok(p.assessment.ranges.passing);
    assert.ok(Object.values(p.assessment.ranges).every(([lo,hi])=>hi>lo && hi-lo<=28));
    for(const k of ['passing','finishing','stamina','defending'])assert.ok(!(k in p));
  };
  const draft=await read();
  for(const p of draft.pool.flat(2)){
    if(!p.cost)hidden(p);
    else assert.ok(p.profileRatings.passing);
    for(const k of ['technical','potential'])assert.ok(p.assessment[k]>=1 && p.assessment[k]<=5);
  }
  const raw=ctx.office.starters.ensure(id);
  const privateDraw=draw(id,raw.forecastKey);
  assert.notDeepEqual(privateDraw[0][0][0].attributes,draw(id)[0][0][0].attributes);
  const width=p=>p.assessment.ranges.passing[1]-p.assessment.ranges.passing[0];
  const unscouted=draft.pool[0][0][0];
  ctx.act(a,'squadAssistant',{version:draft.params.version,season:draft.params.season,mode:'scout'},id);
  const scouted=await read();
  assert.ok(width(scouted.pool[0][0][0])<width(unscouted));
  assert.deepEqual(scouted.pool,(await read()).pool);
  ctx.act(a,'squadDraft',scouted.params,id);
  const get=async()=> (await office()).clubs.find(c=>c.id===id).squad.players;
  const players=await get();
  players.forEach(hidden);
  assert.ok(players.every(p=>p.abilityRange && !('ability' in p)));
  const training=await (await trainingApi(new Request(origin+'/api/training'),ctx.training,{wallet})).json();
  assert.ok(training.teams[0].players.every(p=>p.abilityRange && !('ability' in p)));
  assert.doesNotMatch(JSON.stringify(training),/"profileSeed"|"draftAttributes"|"forecastKey"/);
  const client=readOffice(await office()).clubs.find(c=>c.id===id).squad.players;
  assert.equal(skillText(client[0],'passing'),players[0].assessment.ranges.passing.join('–'));
  assert.ok(readScout(unscouted).attributes.passing);
  const {id:fixture}=await (await ctx.fixture(a,'',{clubId:id,opponent:'computer'})).json();
  const checkMatch=async(path='',body)=>{
    const data=await (await ctx.fixture(a,'/'+fixture+path,body)).json();
    assert.doesNotMatch(JSON.stringify(data),/"profileSeed"|"draftAttributes"|"ratings100"|"skillGains"|"forecastKey"/);
    for(const [i,club] of data.clubs.entries())for(const p of club.squad){
      hidden(p);
      assert.ok(!data.profiles?.[i]?.[p.id]);
    }
    return data;
  };
  const first=await checkMatch();
  await checkMatch('/ready',first.defaults[0]);
  const row=store.read(fixture),state=JSON.parse(row.state);
  for(let i=1;i<=40 && state.live;i++)advanceLiveFixture(state,state.live.startedAt+i*60000,{fastForward:true});
  assert.ok(state.result);
  assert.ok(store.update(fixture,row.version,state));
  await checkMatch();
  const after=await get();
  assert.ok(after.some((p,i)=>p.assessment.minutes>0 && width(p)<width(players[i])));
  assert.ok(after.some((p,i)=>!p.assessment.minutes && width(p)===width(players[i])));
  ctx.restart();
  assert.deepEqual(await get(),after);
});

test('frozen ownership releases assistant bookings and a new owner inherits no delegation',async t=>{
  const {ctx,id,read,wallet}=league(t);
  const {params}=await read();
  ctx.act(a,'squadDraft',params,id);
  const hire={version:ctx.find(a,id).squad.version,season:params.season,mode:'both'};
  ctx.act(a,'squadAssistant',hire,id);
  ctx.training.tick();
  assert.equal(ctx.training.view(wallet).teams[0].plans.length,6);
  ctx.act(a,'handover',{wallet:addr(b)},id);
  assert.throws(()=>ctx.act(a,'squadAssistant',{...hire,version:ctx.find(a,id).squad.version},id));
  ctx.advance(61000);ctx.training.tick();
  ctx.act(b,'accept',{},id);
  ctx.restart();ctx.training.tick();
  assert.equal(ctx.find(b,id).squad.assistant,'off');
  const restored=ctx.training.view(addr(b)).teams[0];
  assert.equal(restored.available,6);
  assert.equal(restored.plans.length,0);
  assert.ok(restored.report.every(r=>r.status==='released'));
});
