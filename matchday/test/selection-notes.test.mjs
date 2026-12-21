import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../src/local-store.js';
import {fixtureApi} from '../src/fixtures.js';
import {a,b,m,addr,setup,origin,activeClub} from '../test-support/club-office.mjs';
import {compareLines,roleBrief,carryDecision,savedSelection} from '../public/selection-review.js';

async function trial(t){
  const ctx=setup(t);
  const {id:club}=activeClub(ctx,a,'Hazel Vale');
  const other=activeClub(ctx,b,'East Shore');
  const create=async()=>(await (await ctx.fixture(a,'',{clubId:club,opponent:'computer'})).json()).id;
  const id=await create();
  const store=ctx.track(openStore(ctx.file));
  const call=(body,key=a,source=club,game=id,epoch=ctx.office.version(addr(key)))=>store.selectionNotes(
    new Request(origin+'/api/selection?'+new URLSearchParams({club:source,fixture:game}),
      body===undefined?{}:{method:'POST',body:JSON.stringify(body)}),{wallet:addr(key),epoch});
  const match=async(action='',body)=>(await fixtureApi(new Request(origin+'/api/fixtures/'+id+action,{
    headers:{authorization:'Bearer club'},method:action?'POST':'GET',body:JSON.stringify(body)
  }),store,{wallet:addr(a),playtest:true})).json();
  const model=await match();
  const {formation,tactic,xi}=model.defaults[0];
  const players=model.clubs[0].squad;
  const alternative=players.find(p=>p.position==='FW' && !xi.includes(p.id)).id;
  const chosen=players.find(p=>p.position==='FW' && xi.includes(p.id)).id;
  const {version,revision}=await (await call()).json();
  const body={version,revision,chosen,alternative,reason:'Try a quicker forward',plan:{xi,formation,tactic,defensiveFormation:null}};
  return {ctx,id,club,other,create,call,match,body,model};
}
test('recover only the saved XI and preset for this open fixture with all eleven still available',async t=>{
  const {call,body,model}=await trial(t);
  const data=await (await call(body)).json();
  const saved=savedSelection(data,model,model);
  assert.deepEqual(saved,body.plan);
  assert.notEqual(saved.xi,data.note.plan.xi);
  data.note.plan.markingTargets={};
  assert.deepEqual(savedSelection(data,model,model),body.plan);
  for(const change of [{club:'other'},{fixture:'other'},{finished:true},{locked:true},
    {available:data.available.filter(p=>p!==body.chosen)},{note:null}]){
    assert.equal(savedSelection({...data,...change},model,model),null);
  }
  for(const change of [{xi:Array(11).fill(body.chosen)},{tactic:'unknown'},{formation:'other'},
    {defensiveFormation:'other'}]){
    const note={...data.note,plan:{...body.plan,...change}};
    assert.equal(savedSelection({...data,note},model,model),null);
  }
  assert.equal(savedSelection(data,{...model,teamSheetLocked:true},model),null);
});
test('the current planning draft follows the registered player to selection and training only for their own club',async t=>{
  const {ctx,call,body,club,match,model}=await trial(t);
  const {formation,tactic,xi}=body.plan;
  const promise={id:body.chosen,role:'rotation',start:3};
  ctx.act(a,'squadPlan',{version:body.version,formation,tactic,xi:xi.join(','),promises:[promise]},club);
  assert.deepEqual((await (await call()).json()).roleDrafts,[promise]);
  assert.equal((await call(undefined,b)).status,409);
  const read=wallet=>ctx.training.view(addr(wallet)).teams.find(t=>t.id==='office:'+club);
  assert.deepEqual(read(a).players.find(p=>p.playerId===promise.id).roleDraft,{role:'rotation',start:3});
  assert.equal(read(b),undefined);
  await match('/ready',model.defaults[0]);
  assert.equal((await (await call()).json()).roleDrafts,undefined);
});
test('private notes require a matching manager, current club, registered pair, valid XI and open sheet',async t=>{
  const {call,body,club,other,ctx,id,model}=await trial(t);
  assert.equal((await call(body)).status,200);
  for(const args of [[undefined,b],[undefined,b,other.id],[undefined,a,other.id],[undefined,m],
    [undefined,a,club,id,100],[body],[{...body,revision:1,chosen:body.alternative}],
    [{...body,revision:1,version:'stale'}],[{...body,revision:1,reason:'x'.repeat(181)}],
    [{...body,revision:1,reason:'test\nline'}],[{...body,revision:1,extra:true}],
    [{...body,revision:1,plan:{...body.plan,xi:Array(11).fill(body.chosen)}}],
    [{...body,revision:1,alternative:model.clubs[1].squad[0].id}]]){
    const res=await call(...args);
    assert.equal(res.status,409);
    assert.ok(!(await res.text()).includes(body.reason));
  }
  const note=await (await call()).json();
  assert.equal(note.revision,1);
  assert.equal(note.note.reason,body.reason);
  assert.ok(!JSON.stringify(ctx.view(a)).includes(body.reason));
  assert.ok(!JSON.stringify(ctx.view(b)).includes(body.reason));
  assert.ok(!JSON.stringify(await (await ctx.fixture(a,'/'+id)).json()).includes(body.reason));
  assert.equal(ctx.find(a,club).squad.version,body.version);
});
test('locked history compares the draft against recorded appearances even if the manager changed the XI',async t=>{
  const {ctx,call,body,match,create,club,id,model}=await trial(t);
  assert.equal((await call(body)).status,200);
  const plan={...model.defaults[0],xi:body.plan.xi.map(p=>p===body.chosen?body.alternative:p)};
  let view=await match('/ready',plan);
  assert.ok(view.live);
  assert.equal((await call({...body,revision:1})).status,409);
  const live=await (await call()).json();
  assert.ok(live.locked && !live.evidence);
  for(let i=0;i<24&&!view.result;i++)view=await match('/fast-forward');
  assert.ok(view.result);
  ctx.restart();
  const report=ctx.office.report(addr(a),club,'friendly',id);
  const saved=await (await call()).json();
  assert.deepEqual(saved.evidence.map(line=>line.started),[false,true]);
  assert.deepEqual(saved.evidence[1].appearance,report.players.find(p=>p.id===body.alternative));
  assert.deepEqual(await (await call()).json(),saved);
  const next=await (await call(undefined,a,club,await create())).json();
  assert.equal(next.previous.fixture,id);
  assert.equal(next.note,null);
  assert.equal(next.previous.reason,body.reason);
  assert.equal(ctx.find(a,club).squad.version,body.version);
});
test('revoking and reappointing a manager never restores private notes from a prior appointment',async t=>{
  const {ctx,call,body,club,id}=await trial(t);
  const appoint=()=>{
    ctx.act(a,'appoint',{role:'manager',wallet:addr(m)},club);
    ctx.act(m,'join',{role:'manager'},club);
  };
  appoint();
  const epoch=ctx.office.version(addr(m));
  const {version}=await (await call(undefined,m)).json();
  assert.equal((await call({...body,version},m)).status,200);
  assert.equal((await (await call()).json()).note,null);
  ctx.act(a,'appoint',{role:'manager',wallet:''},club);
  assert.equal((await call(undefined,m)).status,409);
  appoint();
  assert.equal((await call(undefined,m,club,id,epoch)).status,409);
  assert.equal((await (await call(undefined,m)).json()).note,null);
});
test('availability is rechecked after the fixture opens, even with a fresh version',async t=>{
  const {ctx,call,body,club}=await trial(t);
  ctx.office.starters.admin({club,action:'injury',players:[body.alternative]});
  const current=await (await call()).json();
  assert.ok(!current.available.includes(body.alternative));
  assert.equal((await call(body)).status,409);
  assert.equal((await call({...body,version:current.version})).status,409);
});
test('comparisons reflect real roles, current availability and missing appearances',async t=>{
  const {body,model}=await trial(t);
  const {plan,chosen,alternative}=body;
  const pair=[chosen,alternative].map(id=>model.clubs[0].squad.find(p=>p.id===id));
  const lines=compareLines(pair,[{players:[{id:chosen,minutes:30,rating:7.9}]}]);
  assert.deepEqual(lines.slice(-2),[['Minutes',30,'—'],['Avg. rating','7.9','—']]);
  assert.equal(lines[0][1],pair[0].assessment.ranges.finishing.join('–'));
  const roles=roleBrief(model,{...plan,defensiveFormation:'4-2-3-1'},chosen);
  assert.equal(roles[1].shape,'4-2-3-1');
  assert.ok(roles.every(r=>r.role.description));
  assert.equal(carryDecision(plan,alternative,body,[]),null);
  assert.deepEqual(carryDecision(plan,alternative,body,[alternative]),{out:chosen,player:alternative});
});
