import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {defaultPlan,fixtureRosters} from '../src/football.js';
import {clubStock} from '../src/starter-stock.js';
import {matchPlayer} from '../src/squad-cover.js';
import {friendlyAttributes,friendlyPlan,playingRosters,rateSquad} from '../src/friendly-ratings.js';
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
  for(const team of started.live.checkpoint.teams)for(const p of team.players)
    assert.deepEqual(p.attributes,data.clubs[team.side].squad.find(x=>x.id===p.id).attributes);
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
