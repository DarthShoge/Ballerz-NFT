import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {matchReport} from '../src/club-reports.js';
import {reconcile} from '../test-support/match-reconciliation.mjs';
import {clubs,defaultPlan,fixtureRosters} from '../src/football.js';
import {clubStock} from '../src/starter-stock.js';
import {matchPlayer} from '../src/squad-cover.js';
import {formationSlots} from '../src/match-formations.js';
import {tacticalPreview} from '../src/tactical-preview.js';
import {friendlyAttributes,friendlyPlan,friendlySetup,playingRosters,rateSquad} from '../src/friendly-ratings.js';
import {startLiveFixture,advanceLiveFixture} from '../src/live-fixture.js';
import {openStore} from '../src/local-store.js';
import {a,b,activeClub,setup} from '../test-support/club-office.mjs';
import {benchmark,settings} from '../scripts/benchmark-clubs.mjs';

test('fixed friendly scale rewards ability across positions without flattening elite players',()=>{
  const squad=clubStock('trial');
  for(const pos of ['GK','DF','MF','FW']){
    const p=squad.find(player=>player.position===pos);
    let previous;
    for(let ability=0;ability<=1000;ability++){
      const ratings=friendlyAttributes({...p,ability});
      for(const [key,v] of Object.entries(ratings)){
        assert.ok(v>=1 && v<=20);
        if(previous)assert.ok(v>previous[key]);
      }
      previous=ratings;
    }
    const base=friendlyAttributes(p);
    const untrained=friendlyAttributes({...p,profile:null});
    assert.equal(base.passing,untrained.passing+2);
    assert.deepEqual(friendlyAttributes({...p,skillGains:{passing:999}}),base);
    assert.deepEqual(friendlyAttributes({...p,skillGains:{passing:1000}}),{...base,passing:base.passing+1});
    assert.equal(friendlyAttributes({...p,skillGains:{passing:20000}}).passing,20);
    assert.ok(Object.values(friendlyAttributes({...p,kind:'stand-in',ability:0})).every(v=>v===1));
  }
  for(const ability of [-1,3.5,1001,null,'200'])assert.throws(()=>friendlyAttributes({...squad[0],ability}));
  assert.throws(()=>friendlyAttributes({...squad[0],position:'unknown'}));
  assert.throws(()=>friendlyPlan({squad:[]}));
});

function trial(){
  const players=['home','away'].map(id=>clubStock(id));
  const [home,away]=players.map((list,i)=>({id:'team-'+i,name:'Test '+i,active:true,squad:list.map(matchPlayer)}));
  return {officeClub:home.id,officeHome:home,officeAway:away,awayClub:away.id,
    matchSeed:1234,plans:[defaultPlan(home),defaultPlan(away)],
    friendlyRatings:{version:1,sides:players.map(rateSquad)}};
}
function finish(state){
  for(let i=1;i<100 && state.live;i++)advanceLiveFixture(state,1+i*60000,{fastForward:true});
  return state.result;
}

test('live resumption preserves the exact match, including ratings on the bench',()=>{
  const state=trial(),before=structuredClone(state);
  const teams=playingRosters(state);
  assert.deepEqual(state,before);
  assert.notDeepEqual(teams,fixtureRosters(state));
  startLiveFixture(state,1);
  const game=state.live.checkpoint;
  for(const team of game.teams)for(const p of [...team.players,...team.bench])
    assert.deepEqual(p.attributes,state.friendlyRatings.sides[team.side][p.id]);
  for(let step=0;step<10 && state.live.halfTimeUntil===null;step++)
    advanceLiveFixture(state,1+step*60000,{fastForward:true});
  assert.ok(state.live.halfTimeUntil>0);
  const restored=JSON.parse(JSON.stringify(state));
  const report=finish(state);
  assert.ok(report.stats.substitutions.every(n=>n>0));
  assert.deepEqual(JSON.parse(JSON.stringify(report)),JSON.parse(JSON.stringify(finish(restored))));
  assert.deepEqual(state.friendlyRatings,before.friendlyRatings);
  for(const patch of [{schedule:{competition:'league'}},{friendlyRatings:{version:2}},{officeAway:null}])
    assert.throws(()=>playingRosters({...before,...patch}));
  before.friendlyRatings.sides.reverse();
  assert.throws(()=>playingRosters(before),/Missing friendly player/);
});

test('an old unplayed club fixture opens after restart with its original squad values',async t=>{
  const ctx=setup(t),club=activeClub(ctx,a,'Orchard Lane');
  const {id}=await (await ctx.fixture(a,'',{opponent:'computer',clubId:club.id})).json();
  const store=ctx.track(openStore(ctx.file)),state=JSON.parse(store.read(id).state);
  delete state.friendlyRatings;
  state.plans[1].tactic='counter';
  const db=ctx.track(new DatabaseSync(ctx.file));
  db.prepare('UPDATE fixtures SET state=? WHERE id=?').run(JSON.stringify(state),id);
  ctx.restart();
  const data=await (await ctx.fixture(a,'/'+id)).json();
  assert.equal(data.friendlyRatingVersion,undefined);
  assert.equal((await ctx.fixture(b,'/'+id)).status,403);
  assert.equal((await ctx.fixture(a,'/'+id+'/ready',data.defaults[0])).status,200);
  const started=JSON.parse(store.read(id).state);
  assert.equal(started.plans[1].tactic,'counter');
  for(const team of started.live.checkpoint.teams)for(const p of team.players){
    const frozen=(team.side?state.computerRoster:state.officeHome).squad.find(x=>x.id===p.id);
    assert.deepEqual(p.attributes,frozen.attributes);
    const shown=data.clubs[team.side].squad.find(x=>x.id===p.id);
    assert.equal(shown.attributes,undefined);
    assert.ok(shown.assessment.ranges.passing);
  }
});

test('the replay controls isolate the rating change from the pressing plan',()=>{
  const run=model=>benchmark(['starter','ai','baseline','1',model]).next().value;
  const control=run('original'),adjusted=run('ratings'),current=run('friendly');
  assert.equal(control.seed,current.seed);
  assert.equal(control.away.style,'counter');
  assert.equal(adjusted.away.style,'counter');
  assert.equal(current.away.style,'press');
  assert.notDeepEqual(control.home,adjusted.home);
  assert.deepEqual(run('friendly'),current);
  assert.throws(()=>settings(['carrying','ai','baseline','1','friendly']));
  assert.throws(()=>settings(['starter','ai','baseline','1','custom']));
  const mirrored=benchmark(['gap','mirror','baseline','1','friendly']).next().value;
  assert.equal(mirrored.home.style,'press');
  assert.equal(mirrored.away.style,'balanced');
});

test('wide support follows both attacking shapes, respects a hold duty and never moves an opposing line',()=>{
  const first=trial();
  const prior=playingRosters(first);
  const current=playingRosters({...first,friendlyRatings:friendlySetup(...first.friendlyRatings.sides)});
  for(const side of [0,1])for(const formation of ['4-4-2','4-5-1','4-3-3','4-2-3-1']){
    const plan=defaultPlan(prior[side],formation);
    const preview=(teams,phase='inPossession',instructions=plan)=>
      tacticalPreview({side,plan:instructions,phase,zone:'midfield'},teams).players;
    const before=preview(prior),after=preview(current);
    const slots=formationSlots[formation];
    assert.equal(after.length,11);
    for(const p of after){
      const slot=slots[p.slotIndex];
      const old=before.find(q=>q.id===p.id);
      const delta=p.x-old.x;
      const mid=['LM','RM'].includes(slot),forward=['LW','RW'].includes(slot);
      if(!mid && !forward){assert.equal(delta,0);continue;}
      assert.ok(Math.abs(delta-(mid?17:-9))<0.00001,slot+' '+delta);
      const hold={...plan,duties:{[p.id]:'hold'}};
      const x=teams=>preview(teams,'inPossession',hold).find(q=>q.id===p.id).x;
      assert.equal(x(current),x(prior));
    }
    assert.deepEqual(preview(current,'outOfPossession'),preview(prior,'outOfPossession'));
  }
});

test('movement stays with the fixture across save and restore, outside competitive or forged plans',()=>{
  const prior=trial(),current=structuredClone(prior);
  current.friendlyRatings=friendlySetup(...current.friendlyRatings.sides);
  prior.plans[0].friendlyMovement=2;
  startLiveFixture(prior,1);
  assert.ok(prior.live.checkpoint.teams.every(team=>!team.friendlyMovement));
  for(const movement of [null,1,3,'2',{},false])
    assert.throws(()=>playingRosters({...current,friendlyRatings:{...current.friendlyRatings,movement}}),/Unexpected/);
  assert.throws(()=>playingRosters({...current,schedule:{competition:'league'}}),/Unexpected/);
  startLiveFixture(current,1);
  assert.ok(current.live.checkpoint.teams.every(t=>t.friendlyMovement===2));
  advanceLiveFixture(current,60001,{fastForward:true});
  const copy=JSON.parse(JSON.stringify(current));
  const final=finish(current);
  assert.deepEqual(JSON.parse(JSON.stringify(final)),JSON.parse(JSON.stringify(finish(copy))));
  assert.notDeepEqual(final.actions,finish(prior).actions);
});

test('an unplayed friendly with original ratings keeps its movement through a server restart',async t=>{
  const ctx=setup(t),club=activeClub(ctx,a,'Chapel Town');
  const {id}=await (await ctx.fixture(a,'',{opponent:'computer',clubId:club.id})).json();
  const db=ctx.track(new DatabaseSync(ctx.file));
  db.prepare("UPDATE fixtures SET state=json_remove(state,'$.friendlyRatings.movement') WHERE id=?").run(id);
  ctx.restart();
  const view=await (await ctx.fixture(a,'/'+id)).json();
  assert.equal(view.friendlyRatingVersion,1);
  assert.equal(view.friendlyMovementVersion,undefined);
  const path='/'+id+'/preview';
  const query={plan:view.defaults[0],phase:'inPossession',zone:'midfield'};
  assert.deepEqual(await (await ctx.fixture(a,path,query)).json(),
    await (await ctx.fixture(a,path,{...query,friendlyMovement:2,plan:{...query.plan,friendlyMovement:2}})).json());
  assert.equal((await ctx.fixture(a,'/'+id+'/ready',{...query.plan,friendlyMovement:2})).status,200);
  const game=JSON.parse(db.prepare('SELECT state FROM fixtures WHERE id=?').get(id).state);
  assert.ok(game.live.checkpoint.teams.every(t=>!t.friendlyMovement));
});

test('fresh seed blocks compare support to the original friendly without changing the computer plan',()=>{
  const run=model=>benchmark(['starter','ai','validation','1',model]).next().value;
  const original=run('friendly'),support=run('support');
  assert.equal(support.seed,90001*1234);
  assert.equal(support.seed,original.seed);
  assert.equal(support.away.style,'press');
  assert.equal(support.away.formation,original.away.formation);
  assert.deepEqual(run('support'),support);
  assert.notDeepEqual(support.home,original.home);
});

test('an original friendly still stops at six and keeps one real goal after the movement update',()=>{
  const roster=['trial','eastport-practice'].map(id=>clubStock(id));
  const home={id:'trial',name:'Trial',active:true,squad:roster[0].map(matchPlayer)};
  const away={...clubs[1],squad:roster[1].map(matchPlayer)};
  const state={officeClub:home.id,officeHome:home,computerAway:true,computerRoster:away,
    friendlyRatings:{version:1,sides:roster.map(rateSquad)},matchSeed:111250036};
  const teams=playingRosters(state);
  state.plans=[defaultPlan(home,'4-4-2','press'),friendlyPlan(teams[1])];
  startLiveFixture(state,1);
  const result=finish(state);
  assert.equal(result.kind,'abandoned');
  assert.deepEqual(result.stoppage[1],{active:6,dismissed:3});
  assert.deepEqual(result.abandonmentEligible,[true,false]);
  assert.deepEqual(result.score,[3,0]);
  assert.deepEqual(result.playedScore,[1,0]);
  const report=matchReport('natural','friendly',1,teams,state.plans,result,0);
  assert.equal(report.goals.length,1);
  assert.equal(report.playerOfTheMatch,undefined);
  reconcile(result);
});
