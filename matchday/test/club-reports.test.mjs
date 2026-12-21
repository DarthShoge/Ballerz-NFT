import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {clubReports,matchReport} from '../src/club-reports.js';
import {clubs,fixtureRosters,matchTeams,validatePlan} from '../src/football.js';
import {computerPlan} from '../src/computer-manager.js';
import {clubStock} from '../src/starter-stock.js';
import {matchPlayer} from '../src/squad-cover.js';
import {simulateMatch} from '../src/match-engine.js';
import {recentForm,reportPath,formTable} from '../public/club-form.js';
import {transferOffice} from '../test-support/transfer-office.mjs';
import {setup,a,b,g,addr,activeClub,origin,day} from '../test-support/club-office.mjs';
import {officeApi} from '../src/club-office.js';
import {openStore} from '../src/local-store.js';
import {advanceLiveFixture} from '../src/live-fixture.js';

const teams=['home','away'].map(id=>({id,name:'Club '+id,squad:clubStock(id).map(matchPlayer)}));
const plans=teams.map(t=>({formation:'4-4-2',tactic:'balanced',xi:t.squad.slice(0,11).map(p=>p.id)}));
let seed=333;
const result=simulateMatch(matchTeams(plans,teams),()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296));

test('only actual players are rated, including substitutes, with minutes and figures relative to the viewing club',()=>{
  for(const side of [0,1]){
    const r=matchReport('fixture','league',1,teams,plans,result,side);
    assert.deepEqual(r.xi,plans[side].xi);
    assert.equal(r.name,teams[side].name);
    assert.equal(r.opponent,teams[1-side].name);
    assert.deepEqual(r.score,[result.score[side],result.score[1-side]]);
    assert.equal(r.stats.shots[0],result.stats.shots[side]);
    assert.equal(r.players.filter(p=>p.started).length,11);
    assert.ok(r.players.some(p=>!p.started));
    assert.ok(r.players.length<teams[side].squad.length);
    const replacements=r.changes.filter(e=>e.type==='substitution');
    assert.equal(replacements.length,r.players.filter(p=>!p.started).length);
    for(const item of replacements){
      assert.ok(r.players.some(p=>p.name===item.off));
      assert.ok(r.players.some(p=>p.name===item.player && !p.started));
      assert.ok(item.minute>0);
    }
    assert.ok(r.changes.every(e=>r.players.some(p=>p.name===e.player)));
    for(const line of r.players){
      const recorded=result.performances[side].find(p=>p.playerId===line.id);
      assert.equal(line.rating,recorded.rating);assert.equal(line.minutes,recorded.minutes);
      assert.equal(line.goals,recorded.goals);assert.equal(line.assists,recorded.assists);
      assert.equal(line.started,plans[side].xi.includes(line.id));
      assert.ok(!('condition' in line));
    }
    assert.ok(!JSON.stringify(r).includes(teams[1-side].squad[0].id));
  }
  for(const patch of [{playerId:teams[1].squad[0].id},{playerId:teams[0].squad[1].id},
    {name:'An alias'},{minutes:-1},{rating:99},{goals:1.1}]){
    const rows=result.performances[0],bad=[[{...rows[0],...patch},...rows.slice(1)],result.performances[1]];
    assert.throws(()=>matchReport('fixture','league',1,teams,plans,{...result,performances:bad},0));
  }
});

test('results are immutable, remain scoped to the right club and competition, and never estimate forfeits',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const reports=clubReports(db);
  const record=(id,type,at,data=result)=>reports.record(id,type,at,teams,plans,data,['home','away']);
  for(let i=0;i<8;i++)record('f'+i,'league',i);
  record('f1','cup',2);record('f1','friendly',55);
  assert.throws(()=>record('f1','cup',56));
  for(const kind of ['abandoned','double-abandonment'])
    assert.throws(()=>record('skip','league',63,{...result,kind}));
  for(const kind of ['forfeit','no-contest','double-forfeit'])
    assert.equal(record('skip','league',63,{...result,kind}),false);
  assert.throws(()=>reports.get('home','league','skip'));
  assert.throws(()=>reports.get('x','cup','f1'));
  assert.throws(()=>reports.get('home','friendly','f7'));
  assert.throws(()=>db.exec('DELETE FROM office_reports'),/immutable/);
  assert.throws(()=>db.exec("UPDATE office_reports SET doc='{}'"),/immutable/);
  const form=reports.form('home'),player=plans[0].xi[0];
  assert.equal(recentForm({form},player).length,7);
  assert.equal(recentForm({form},plans[1].xi[0]).length,0);
  assert.equal(form[0].kind,'friendly');
  assert.deepEqual(form.filter(r=>r.kind==='league').map(r=>r.at),[7,6,5,4,3]);
  assert.equal(reportPath('home','league','f1'),'/matches.html#club=home&kind=league&fixture=f1');
});

const get=(ctx,key,club,kind,fixture,extra='',options={})=>{
  const wallet=addr(key);
  return officeApi(new Request(origin+'/api/office/report?'+new URLSearchParams({club,kind,fixture})+extra,options),
    ctx.office,{wallet,epoch:ctx.office.version(wallet),origin});
};
function submit(ctx,key,club){
  const {sheet,version}=ctx.find(key,club.id).squad;
  ctx.act(key,'squadSheet',{fixture:sheet.fixture,version,xi:sheet.xi.map(p=>p.id).join(',')},club.id);
  return sheet.fixture;
}

test('opening cup report survives restart and rename, with only current club staff access',async t=>{
  const ctx=setup(t),c=activeClub(ctx,a,'Marsh Rovers');
  const fixture=submit(ctx,a,c);
  assert.equal((await get(ctx,a,c.id,'cup',fixture)).status,403);
  ctx.advance(2*day+1);
  const state=ctx.office.starters.admin({action:'play',id:fixture});
  ctx.restart();
  const res=await get(ctx,a,c.id,'cup',fixture);
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/no-store/);
  const {report}=await res.json();
  assert.deepEqual(report.score,state.result.score);
  assert.equal(report.name,c.name);
  ctx.register(a,'West Grove',c.id);
  assert.deepEqual((await (await get(ctx,a,c.id,'cup',fixture)).json()).report,report);
  assert.throws(()=>ctx.office.starters.admin({action:'play',id:fixture}));
  assert.equal(ctx.find(a,c.id).form.length,1);
  for(const extra of ['&club=x','&fixture=y','&kind=z','&wallet=other'])
    assert.equal((await get(ctx,a,c.id,'cup',fixture,extra)).status,403);
  assert.equal((await get(ctx,a,c.id,'cup',fixture,'',{method:'POST'})).status,403);
  assert.equal((await get(ctx,a,c.id,'league',fixture)).status,403);
  assert.equal((await get(ctx,b,c.id,'cup',fixture)).status,403);
  const stale=await officeApi(new Request(origin+'/api/office/report?club='+c.id+'&kind=cup&fixture='+fixture),
    ctx.office,{wallet:addr(a),epoch:ctx.office.version(addr(a))+1,origin});
  assert.equal(stale.status,403);
  assert.ok(!ctx.find(b,c.id).form);
  for(const [role,key] of [['manager',b],['guardian',g]]){
    ctx.act(a,'appoint',{role,wallet:addr(key)},c.id);
    ctx.act(key,'join',{role},c.id);
    assert.equal((await get(ctx,key,c.id,'cup',fixture)).status,role==='manager'?200:403);
  }
  ctx.act(a,'appoint',{role:'manager',wallet:''},c.id);
  assert.equal((await get(ctx,b,c.id,'cup',fixture)).status,403);
  ctx.act(g,'recover',{wallet:addr(b)},c.id);
  assert.equal((await get(ctx,a,c.id,'cup',fixture)).status,403);
});

test('home and away reports use the signed league lineups and exclude forfeits',async t=>{
  const {ctx,seller:home,buyer:away}=transferOffice(t,{fixture:true});
  const sides=[home.id,away.id],season={id:'transfer-season',year:1,exits:[]};
  const fixture=submit(ctx,a,home);
  submit(ctx,b,away);
  ctx.advance(41000);
  const game=ctx.office.starters.league.play(fixture,season);
  for(const [key,club,side] of [[a,home,0],[b,away,1]]){
    const res=await get(ctx,key,club.id,'league',fixture);
    assert.equal(res.status,200);
    const {report}=await res.json();
    assert.deepEqual(report.xi,game.plans[side].xi);
    assert.equal(report.away,side===1);
    assert.equal(report.score[0],game.result.score[side]);
    assert.deepEqual(report.players.filter(p=>p.started).map(p=>p.id).sort(),[...game.plans[side].xi].sort());
    assert.equal((await get(ctx,key,sides[1-side],'league',fixture)).status,403);
    assert.equal(ctx.find(key,club.id).form.filter(r=>r.kind==='league').length,1);
  }
  const now=ctx.view(a).now;
  ctx.office.starters.league.assign({id:'round-two',sides,deadline:now+5000,kickoff:now+10000},season);
  submit(ctx,a,home);
  ctx.advance(12000);
  assert.equal(ctx.office.starters.league.play('round-two',season).result.kind,'forfeit');
  assert.equal((await get(ctx,a,home.id,'league','round-two')).status,403);
});

for(const computer of [false,true])test('friendly ratings share the winning fixture write and stay separate · computer '+computer,async t=>{
  const ctx=setup(t),home=activeClub(ctx,a,'Pine Road'),away=activeClub(ctx,b,'Fen Park');
  const store=ctx.track(openStore(ctx.file));
  const host=()=>ctx.find(a,home.id),guest=()=>ctx.find(b,away.id);
  const params=other=>({opponent:other.id,handle:other.handle,revision:String(other.rev)});
  let id;
  if(computer)({id}=await (await ctx.fixture(a,'',{opponent:'computer',clubId:home.id})).json());
  else{
    ctx.act(a,'friendlyInvite',params(guest()),home.id);
    ctx.act(b,'friendlyAccept',{...params(host()),ticket:guest().friendlies[0].ticket},away.id);
    id=host().matches[0].id;
  }
  for(const [key,side] of computer?[[a,0]]:[[a,0],[b,1]]){
    const {defaults,friendlyRatingVersion,friendlyMovementVersion}=await (await ctx.fixture(key,'/'+id)).json();
    assert.equal(friendlyRatingVersion,1);
    assert.equal(friendlyMovementVersion,2);
    const ready=await ctx.fixture(key,'/'+id+'/ready',{...defaults[side],friendlyMovement:1,friendlyRatings:{version:99,movement:1}});
    assert.equal(ready.status,200);
    const view=await ready.json();
    assert.equal(view.friendlyRatingVersion,1);
    assert.equal(view.friendlyMovementVersion,2);
    assert.doesNotMatch(JSON.stringify(view),/"friendlyRatings"|"skillGains"|"trainingId"/);
    assert.ok(view.clubs.every(c=>c.squad.every(p=>p.assessment?.ranges?
      !p.attributes && Object.values(p.assessment.ranges).every(([lo,hi])=>lo<hi):
      Object.values(p.attributes).every(Number.isInteger))));
  }
  const row=store.read(id),state=JSON.parse(row.state),now=Date.now();
  assert.equal(state.friendlyRatings.version,1);
  assert.equal(state.friendlyRatings.movement,2);
  assert.ok(state.live.checkpoint.teams.every(t=>t.friendlyMovement===2));
  assert.ok(state.plans.every(p=>!Object.hasOwn(p,'friendlyMovement')));
  const changed=structuredClone(state);
  delete changed.friendlyRatings.movement;
  assert.equal(store.update(id,row.version,changed),false);
  for(const team of state.live.checkpoint.teams){
    for(const p of [...team.players,...team.bench])assert.deepEqual(p.attributes,state.friendlyRatings.sides[team.side][p.id]);
  }
  const tampered=structuredClone(state);
  tampered.friendlyRatings.sides[0][state.plans[0].xi[0]].passing=20;
  assert.equal(store.update(id,row.version,tampered),false);
  assert.equal(store.update(id,row.version,{...state,friendlyRatings:undefined}),false);
  if(computer){
    const [us,ai]=fixtureRosters(state);
    const identity=({name,id,position,number})=>({name,id,position,number});
    assert.deepEqual(ai.squad.map(identity),clubStock('eastport-practice').map(matchPlayer).map(identity));
    for(const p of ai.squad)for(const [k,n] of Object.entries(p.attributes)){
      assert.equal(n,Math.round(state.friendlyRatings.sides[1][p.id][k]));
    }
    assert.deepEqual(state.plans[1],{...computerPlan(ai),tactic:'balanced'});
    assert.ok(!validatePlan(ai,state.plans[1],us));
    assert.ok(!ai.squad.some(p=>us.squad.some(q=>q.id===p.id)));
    const legacy={...state};delete legacy.computerRoster;
    assert.deepEqual(fixtureRosters(legacy)[1],clubs[1]);
    assert.deepEqual(fixtureRosters({computerAway:true,computerRoster:ai})[1],clubs[1]);
  }else assert.equal(state.computerRoster,undefined);
  for(let i=0;i<100 && state.live;i++)advanceLiveFixture(state,now+i*60000,{fastForward:true});
  assert.ok(state.result);
  assert.equal(store.update(id,row.version-1,state),false);
  assert.equal(store.update(id,row.version,{...state,friendlyRatings:tampered.friendlyRatings}),false);
  assert.equal(store.update(id,row.version,{...state,computerRoster:{squad:[]}}),false);
  const altered=structuredClone(state);
  altered.plans[0].xi.reverse();
  assert.equal(store.update(id,row.version,altered),false);
  assert.equal(store.update(id,row.version,{...state,matchSeed:'changed'}),false);
  assert.equal(store.update(id,row.version,{...state,officeHome:{...state.officeHome,name:'changed'}}),false);
  const forged=structuredClone(state);
  forged.result.playerOfTheMatch.rating=0;
  assert.throws(()=>store.update(id,row.version,forged));
  assert.equal(store.read(id).version,row.version);
  assert.equal(host().form.length,0);
  assert.equal((await get(ctx,a,home.id,'friendly',id)).status,403);
  const db=new DatabaseSync(ctx.file);
  try{
    db.exec("CREATE TRIGGER interrupted BEFORE INSERT ON office_reports BEGIN SELECT RAISE(ABORT,'interrupted'); END");
    assert.throws(()=>store.update(id,row.version,state),/interrupted/);
    assert.equal(store.read(id).version,row.version);
    db.exec('DROP TRIGGER interrupted');
  }finally{db.close();}
  assert.equal(store.update(id,row.version,state),true);
  assert.equal(store.update(id,row.version,state),false);
  ctx.restart();
  assert.equal(host().form.length,1);assert.equal(host().form[0].kind,'friendly');
  assert.equal(guest().form.length,computer?0:1);
  const report=(await (await get(ctx,a,home.id,'friendly',id)).json()).report;
  assert.deepEqual(report.score,state.result.score);
  assert.ok(report.players.length>=11);
  assert.equal(report.eventVersion,1);
  const award=state.result.playerOfTheMatch;
  assert.equal(report.playerOfTheMatch.ours,award.side===0);
  assert.equal(report.playerOfTheMatch.id,award.side===0?award.playerId:undefined);
  const again=(await (await get(ctx,a,home.id,'friendly',id)).json()).report;
  assert.deepEqual(again,report);
  if(!computer){
    const visiting=(await (await get(ctx,b,away.id,'friendly',id)).json()).report;
    assert.equal(visiting.playerOfTheMatch.ours,!report.playerOfTheMatch.ours);
    assert.equal(visiting.playerOfTheMatch.id,award.side===1?award.playerId:undefined);
  }
  assert.equal((await (await ctx.fixture(a,'/'+id)).json()).clubReport,true);
  if(!computer)assert.equal((await (await ctx.fixture(b,'/'+id)).json()).clubReport,true);
  assert.equal(host().wallet.unrestricted,0);
  assert.equal(host().squad.history.length,0);
});

test('the scoring timeline comes from the match engine and withholds the other club’s player identities',()=>{
  const stronger=['a','b'].map(id=>({id,name:'Club '+id,
    squad:clubStock(id).map(p=>({...p,ability:520})).map(matchPlayer)}));
  const signed=stronger.map(t=>({formation:'4-4-2',tactic:'balanced',xi:t.squad.slice(0,11).map(p=>p.id)}));
  let n=333;
  const game=simulateMatch(matchTeams(signed,stronger),()=>((n=(Math.imul(n,1664525)+1013904223)>>>0)/4294967296));
  const goals=game.events.filter(e=>e.type==='goal');
  assert.ok(goals.length && goals.some(g=>g.assistId));
  for(const side of [0,1]){
    const report=matchReport('game','league',5,stronger,signed,game,side);
    assert.equal(goals.length,report.goals.length);
    for(const [i,e] of goals.entries()){
      const shown=report.goals[i];
      assert.equal(shown.minute,e.minute);
      const lookup=id=>stronger[side].squad.find(p=>p.id===id)?.name;
      assert.equal(shown.scorer,lookup(e.playerId));
      assert.equal(shown.assist,lookup(e.assistId));
    }
    assert.throws(()=>matchReport('game','cup',5,stronger,signed,{...game,score:[0,0]},side));
  }
});

test('a friendly created in preview stays separate even if activation precedes kickoff',async t=>{
  const ctx=setup(t),home=ctx.register(a,'Maple Bridge');
  const {id}=await (await ctx.fixture(a,'',{opponent:'computer',clubId:home.id})).json();
  ctx.act(a,'squadFree',{version:home.squad.version,offer:home.squad.free},home.id);
  const {defaults,friendlySquad}=await (await ctx.fixture(a,'/'+id)).json();
  assert.equal(friendlySquad,'preview');
  assert.equal((await ctx.fixture(a,'/'+id+'/ready',defaults[0])).status,200);
  const store=ctx.track(openStore(ctx.file));
  const row=store.read(id),state=JSON.parse(row.state),now=Date.now();
  for(let i=0;i<100 && state.live;i++)advanceLiveFixture(state,now+i*60000,{fastForward:true});
  assert.ok(state.result);
  assert.equal(store.update(id,row.version,state),true);
  assert.equal(ctx.find(a,home.id).form.length,0);
  assert.equal((await (await ctx.fixture(a,'/'+id)).json()).clubReport,undefined);
  assert.equal((await get(ctx,a,home.id,'friendly',id)).status,403);
});

test('neutral qualifiers never give temporary players a registered appearance',async t=>{
  const ctx=setup(t),home=ctx.register(a,'Stone Grove'),away=ctx.register(b,'Marsh Road');
  const season={id:'group',year:1,exits:[]},now=ctx.view(a).now;
  const fixture='trial-round';
  ctx.office.starters.league.assign({id:fixture,sides:[home.id,away.id],neutral:true,deadline:now+5000,kickoff:now+10000},season);
  for(const [key,c] of [[a,home],[b,away]]){
    const {sheet,version}=ctx.find(key,c.id).squad;
    ctx.act(key,'qualifierSheet',{fixture,version,tactic:'balanced',xi:sheet.xi.map(p=>p.id).join(',')},c.id);
  }
  ctx.advance(12000);
  const game=ctx.office.starters.league.play(fixture,season);
  assert.ok(game.result.engineVersion);
  for(const [key,c] of [[a,home],[b,away]]){
    assert.equal(ctx.find(key,c.id).form.length,0);
    assert.equal((await get(ctx,key,c.id,'league',fixture)).status,403);
  }
});

test('a failed away report rolls back both sides before a safe league retry',async t=>{
  const {ctx,seller,buyer,db}=transferOffice(t,{fixture:true});
  const fixture=submit(ctx,a,seller);
  submit(ctx,b,buyer);
  ctx.advance(41000);
  const play=()=>ctx.office.starters.league.play(fixture,{id:'transfer-season',exits:[]});
  const before=[ctx.find(a,seller.id).squad,ctx.find(b,buyer.id).squad];
  db.exec(`CREATE TRIGGER interrupt_away BEFORE INSERT ON office_reports
    WHEN json_extract(NEW.doc,'$.away')=1 BEGIN SELECT RAISE(ABORT,'away save interrupted'); END`);
  assert.throws(play,/away save interrupted/);
  assert.deepEqual([ctx.find(a,seller.id).squad,ctx.find(b,buyer.id).squad],before);
  for(const [key,c] of [[a,seller],[b,buyer]])
    assert.equal((await get(ctx,key,c.id,'league',fixture)).status,403);
  db.exec('DROP TRIGGER interrupt_away');
  ctx.restart();
  assert.ok(play().result.engineVersion);
  assert.throws(play);
  for(const [key,c] of [[a,seller],[b,buyer]]){
    const team=ctx.find(key,c.id);
    assert.equal(team.form.filter(g=>g.fixture===fixture).length,1);
    assert.equal(team.squad.history.filter(g=>g.fixture===fixture).length,1);
  }
});

test('squad form separates competitions and absent players and keeps transferred players out of the comparison',()=>{
  const players=['a','b','c'].map(id=>({id}));
  const game=(kind,...rows)=>({kind,players:rows.map(([id,minutes,rating])=>({id,minutes,rating}))});
  const club={squad:{players},form:[
    game('friendly',['c',90,10]),
    game('league',['a',93,7.2],['b',45,7],['departed',95,10]),
    game('league',['a',5,6.8],['b',47,7]),
    ...Array.from({length:3},()=>game('league')),
    game('league',['c',90,10])]};
  assert.deepEqual(formTable(club,'league'),[
    {player:players[0],apps:2,minutes:98,rating:7},
    {player:players[1],apps:2,minutes:92,rating:7},
    {player:players[2],apps:0,minutes:0,rating:null}]);
  assert.deepEqual(formTable(club,'friendly')[0],{player:players[2],apps:1,minutes:90,rating:10});
  assert.deepEqual(players.map(p=>p.id),['a','b','c']);
});
