import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {ed25519} from '@noble/curves/ed25519';
import {weekMessage} from '../public/week-message.js';
import {friendlyAttributes} from '../src/friendly-ratings.js';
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
    assert.deepEqual(p.attributes,selected[i].attributes);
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
  assert.doesNotMatch(JSON.stringify(ctx.view(a)),/forecastKey|"signature"|"delegation"/);
  const {id:fixture}=await (await ctx.fixture(a,'',{opponent:'computer',clubId:id})).json();
  const fixed=JSON.parse(store.read(fixture).state);
  assert.equal(fixed.plans[0],null);
  assert.equal(fixed.plans[1].tactic,'balanced');
  assert.equal(fixed.friendlyRatings.practice,true);
  assert.equal(new Set(fixed.officeSelection.xi).size,11);
  assert.ok(!fixed.officeSelection.xi.includes(excluded));
  ctx.training.tick();ctx.restart();ctx.training.tick();
  assert.equal(training().plans.filter(p=>p.assistant).length,5);
  assert.equal(new Set(training().plans.map(p=>p.primary.mint)).size,6);
  assert.equal(training().available,0);
  ctx.advance(61000);ctx.training.tick();ctx.training.tick();
  assert.equal(training().report.filter(p=>p.status==='completed').length,6);
  ctx.advance(86400000);ctx.training.tick();
  assert.equal(training().available,0);
  appoint('off');ctx.advance(61000);ctx.training.tick();
  assert.equal(training().available,5);
  assert.equal(training().report.filter(p=>p.status==='completed').length,7);
  assert.equal(training().report.filter(p=>p.status==='released').length,5);
  assert.deepEqual(JSON.parse(store.read(fixture).state),fixed);
  assert.equal(team().assistant,'off');
  assert.ok(team().players.every(p=>!p.range));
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
