import test from 'node:test';
import assert from 'node:assert/strict';
import {clubs,defaultPlan,matchTeams,orderedXI} from '../src/football.js';
import {optionsFor} from '../src/role-selection.js';
import {planRestart} from '../src/restart-shape.js';
import {advanceMatch,checkpointMatch,restoreMatch,startMatch} from '../src/match-engine.js';
import {orderTouchline} from '../src/live-fixture.js';
import {setup,a,b,g,activeClub} from '../test-support/club-office.mjs';
import {openStore} from '../src/local-store.js';

const plans=clubs.map(club=>defaultPlan(club));
const rng=()=>0.47;

for(const side of [0,1])test('restart takers follow the player, pitch direction and availability, side '+side,()=>{
  const {teams}=startMatch(matchTeams(plans),rng),team=teams[side];
  const choose=(kind,depth)=>planRestart(teams,{side,kind,location:{x:side?105-depth:depth,y:kind==='corner'?0:34}}).taker;
  for(const [kind,depth] of [['free-kick',70],['corner',105],['penalty',94]]){
    delete team.setPieces;
    const automatic=choose(kind,depth);
    const deep=choose('free-kick',69.99);
    const other=team.players.find(p=>p.position!=='GK' && p!==automatic && p!==deep);
    team.setPieces={[kind]:other.id};
    assert.equal(choose(kind,depth),other);
    assert.equal(choose('free-kick',69.99),deep);
    for(const unavailable of ['dismissed','replaced','injured']){
      other[unavailable]=true;
      assert.equal(choose(kind,depth),automatic);
      delete other[unavailable];
    }
    const position=other.position;
    other.position='GK';
    assert.equal(choose(kind,depth),automatic);
    other.position=position;
  }
});

test('a change during the run-up survives restoration and applies from the next restart',()=>{
  for(const [kind,x] of [['free-kick',80],['corner',105],['penalty',94]]){
    const first=plans[0].xi[2],second=plans[0].xi[3];
    const game=startMatch(matchTeams([{...plans[0],setPieces:{[kind]:first}},plans[1]]),rng);
    game.restart={kind,side:0,location:{x,y:kind==='corner'?0:34}};
    advanceMatch(game,1);
    assert.equal(game.restart.setup.takerId,first);
    const live={checkpoint:JSON.parse(JSON.stringify(checkpointMatch(game)))};
    const assign=id=>orderTouchline(live,0,{kind:'tactics',setPieces:{[kind]:id}});
    assert.equal(assign(second),null);
    const once=JSON.stringify(live);
    assert.equal(assign(second),null);
    assert.equal(JSON.stringify(live),once);
    const restored=restoreMatch(JSON.parse(once).checkpoint,rng);
    const restart=restored.restart;
    advanceMatch(restored,restart.setup.readyAt);
    const kick=restored.actions.at(-1);
    assert.deepEqual([kick.type,kick.outcome,kick.playerId],['restart',kind,first]);
    assert.equal(planRestart(restored.teams,restart).taker.id,second);
    live.checkpoint.teams[0].players.find(p=>p.id===first).replaced=true;
    assert.match(assign(first),/outfield/);
    assert.equal(assign(null),null);
    assert.deepEqual(live.checkpoint.teams[0].setPieces,{});
  }
});

test('club match APIs validate the whole plan, private takers, live edits, swaps and substitutions',async t=>{
  const ctx=setup(t),home=activeClub(ctx,a,'Holt City'),away=activeClub(ctx,b,'Fields Park');
  const store=ctx.track(openStore(ctx.file));
  const params=c=>({opponent:c.id,handle:c.handle,revision:String(c.rev)});
  ctx.act(a,'friendlyInvite',params(ctx.find(b,away.id)),home.id);
  ctx.act(b,'friendlyAccept',{...params(ctx.find(a,home.id)),ticket:ctx.find(b,away.id).friendlies[0].ticket},away.id);
  const id=ctx.find(a,home.id).matches[0].id;
  const read=async key=>(await ctx.fixture(key,'/'+id)).json();
  const ready=(key,plan)=>ctx.fixture(key,'/'+id+'/ready',plan);
  const edit=(key,data)=>ctx.fixture(key,'/'+id+'/touchline',{kind:'tactics',...data});
  const {clubs:rosters,defaults}=await read(a);
  const base=defaults[0],formation=base.formation,defensiveFormation=formation==='5-3-2'?'4-4-2':'5-3-2';
  const players=orderedXI(rosters[0],base);
  const [keeper,one,two]=players;
  const bench=rosters[0].squad.find(p=>!base.xi.includes(p.id) && p.position===one.position);
  const opponent=defaults[1].xi[2];
  const invalid=[null,[],true,'corner',{extra:one.id},{constructor:one.id},
    JSON.parse('{"__proto__":"bad"}'),...[keeper.id,bench.id,opponent,'',42,{},[one.id]].map(corner=>({corner}))];
  for(const setPieces of [...invalid,{corner:null}])assert.equal((await ready(a,{...base,setPieces})).status,400);
  const setPieces={penalty:two.id,'free-kick':two.id,corner:one.id};
  const opts=optionsFor(formation,defensiveFormation,1);
  const roles=Object.fromEntries(Object.entries(opts).map(([phase,choices])=>[phase,choices[1].id]));
  const plan={...base,defensiveFormation,playerRoles:{[one.id]:roles},setPieces,
    playerInstructions:{[one.id]:{pressing:'more'}},transition:'counter',duties:{[one.id]:'attack'}};
  for(const override of [{xi:base.xi.map(p=>p===two.id?one.id:p)},{formation:'0-0-10'},
    {playerRoles:{[one.id]:{inPossession:'keeper'}}},{playerInstructions:{[bench.id]:{pressing:'more'}}}]){
    assert.equal((await ready(a,{...plan,...override})).status,400);
  }
  assert.equal((await ready(g,plan)).status,403);
  assert.equal((await ready(a,plan)).status,200);
  assert.equal((await ready(a,{...plan,setPieces:{corner:one.id,...setPieces}})).status,200);
  assert.equal((await ready(a,base)).status,409);
  assert.equal((await read(b)).plans[0],null);
  assert.equal((await ready(b,{...defaults[1],setPieces:{corner:opponent}})).status,200);
  const live=(await read(a)).live;
  assert.deepEqual(live.setPieces,setPieces);
  assert.deepEqual((await read(b)).live.setPieces,{corner:opponent});
  assert.ok(live.teams.every(team=>!('setPieces' in team)));
  assert.equal(live.teams[0].transition,'counter');
  assert.equal(live.teams[0].defensiveFormation,defensiveFormation);
  const player=live.teams[0].players.find(p=>p.id===one.id);
  assert.deepEqual(player.roles,roles);
  assert.equal(player.instructions.pressing,'more');
  assert.equal(player.duty,'attack');
  const row=()=>store.read(id);
  const before=row().version;
  for(const choices of invalid)assert.equal((await edit(a,{setPieces:choices,transition:'hold'})).status,400);
  assert.equal((await edit(g,{setPieces})).status,403);
  assert.equal((await edit(b,{setPieces})).status,400);
  assert.equal(row().version,before);
  const patch={setPieces:{penalty:null,corner:two.id},playerInstructions:{[one.id]:{pressing:'less'}}};
  for(let i=0;i<2;i++)assert.equal((await edit(a,patch)).status,200);
  const after=(await read(a)).live;
  assert.deepEqual(after.setPieces,{corner:two.id,'free-kick':two.id});
  assert.equal(after.teams[0].players.find(p=>p.id===one.id).instructions.pressing,'less');
  assert.equal(JSON.parse(row().state).live.checkpoint.timeline.filter(e=>e.type==='tactics').length,1);
  const other=after.teams[0].players.find(p=>p.id===two.id);
  const swap={kind:'swap-positions',firstId:one.id,secondId:two.id,firstDestination:other.slot,secondDestination:player.slot};
  assert.equal((await edit(a,swap)).status,200);
  assert.deepEqual((await read(a)).live.setPieces,after.setPieces);
  const sub={kind:'substitution',outgoingId:two.id,incomingId:bench.id};
  assert.equal((await edit(a,{...sub,incomingId:opponent})).status,400);
  for(let i=0;i<2;i++)assert.equal((await edit(a,sub)).status,200);
  assert.deepEqual((await read(a)).live.teams[0].pendingSubstitution,{outgoingId:two.id,incomingId:bench.id});
});
