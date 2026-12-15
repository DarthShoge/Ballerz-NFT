import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {DatabaseSync} from 'node:sqlite';
import {marketTerms} from '../public/market-terms.js';
import {digest} from '../src/starter-stock.js';
import {fundedReceipts} from '../integration/starter-receipts.mjs';
import {clubMessage} from '../public/club-message.js';
import {openStore} from '../src/local-store.js';
import {clubMetadata} from '../src/club-vault.js';
import {cleanName,handleFor,screening} from '../src/club-names.js';
import {homeState,trainingTeam,inboxTasks} from '../public/manager-context.js';
import {linkedSquad,linkedTraining,squadPath,trainingPath} from '../public/squad-links.js';
import {ledgerFor,ledgerRows} from '../public/club-finances.js';
import {clubCalendar} from '../public/club-calendar.js';
import {selectXI,shapeLines} from '../public/team-sheet.js';
import {GAME_WEEK_MS} from '../src/world-clock.js';
import {fixtureApi} from '../src/fixtures.js';
import {clubs,defaultPlan,orderedXI} from '../src/football.js';

const origin='http://localhost:4173',day=86400000;
const [a,b,g,m,k,x]=Array.from({length:6},()=>Keypair.generate());
const addr=key=>String(key.publicKey);
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'office-')),file=join(dir,'db');
  let now=1711111111000;
  const make=()=>openStore(file,()=>now);
  let store=make();
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
  const view=key=>store.office.view(addr(key));
  const find=(key,id)=>view(key).clubs.find(c=>c.id===id);
  function signed(key,action,params={},id=''){
    if(action==='confirm')params={handle:params.handle,name:params.name,expires:params.expires};
    if(action==='release')params={handle:params.handle,expires:params.expires};
    const wallet=addr(key),epoch=store.office.version(wallet);
    const order={origin,wallet,epoch,action,id,rev:find(key,id)?.rev??0,params:{...params},nonce:randomBytes(24).toString('hex'),expires:now+90000};
    const signature=Buffer.from(ed25519.sign(Buffer.from(clubMessage(order)),key.secretKey.slice(0,32))).toString('base64');
    return {order,signature};
  }
  const submit=(key,data,site=origin)=>store.office.submit(addr(key),site,data);
  const act=(key,...args)=>submit(key,signed(key,...args));
  function register(key,name,id=''){
    act(key,'reserve',{name},id);
    act(key,'confirm',view(key).hold,id);
    return view(key).clubs.find(c=>c.role==='owner');
  }
  function fixture(key,path='',data){
    return fixtureApi(new Request(origin+'/api/fixtures'+path,{headers:{authorization:'Bearer club'},
      method:data?'POST':'GET',body:JSON.stringify(data)}),store,{wallet:addr(key)});
  }
  return {file,view,find,signed,submit,act,register,fixture,advance:ms=>{now+=ms;},
    restart(){store.close();store=make();},get office(){return store.office;},get training(){return store.training;}};
}
test('starter IDs survive promotion, roster selection and training links without matching by name',t=>{
  const ctx=setup(t),{act,find,register,view,restart}=ctx;
  const {id}=register(a,'River Club');
  const squad=()=>find(a,id).squad;
  act(a,'squadFree',{version:squad().version,offer:squad().free},id);
  const player=squad().academy[1];
  const target=path=>new URLSearchParams(path.split('#')[1]);
  const params=target(squadPath(id,player.id));
  assert.equal(linkedSquad(view(a),params).player,undefined);
  assert.equal(linkedSquad(view(b),params),null);
  act(a,'squadPromote',{version:squad().version,player:player.id},id);
  restart();
  const p=linkedSquad(view(a),params).player;
  assert.equal(p.id,player.id);
  assert.equal(p.trainingId,player.id);
  const link=target(trainingPath(id,p.trainingId));
  const teams=ctx.training.view(addr(a)).teams;
  assert.equal(linkedTraining(teams,link).player.playerId,player.id);
  assert.equal(linkedTraining(ctx.training.view(addr(b)).teams,link),null);
  link.set('player',player.name);
  assert.equal(linkedTraining(teams,link),null);
  link.set('player',player.id);link.set('club','missing');
  assert.equal(linkedTraining(teams,link),null);
});

test('club friendlies pin eligible developed players across preview, kickoff and a restart',async t=>{
  const ctx=setup(t),{act,register,fixture,find,restart,advance}=ctx;
  const {id}=register(a,'Field Park');
  const squad=()=>find(a,id).squad;
  const start=async()=>'/'+(await (await fixture(a,'',{opponent:'computer',clubId:id,
    officeHome:{squad:clubs[0].squad}})).json()).id;
  const read=async path=>(await fixture(a,path)).json();
  const preview=await start();
  assert.equal((await read(preview)).friendlySquad,'preview');
  assert.equal(squad().active,false);
  act(a,'squadFree',{version:squad().version,offer:squad().free},id);
  const gk=squad().players.find(p=>p.position==='GK');
  const omitted=squad().players.find(p=>p.position==='DF');
  ctx.office.starters.admin({action:'suspended',club:id,players:[omitted.id]});
  for(let i=0;i<3;i++){
    ctx.training.tick();
    if(i<2)advance(GAME_WEEK_MS);
  }
  const developed=squad().players.find(p=>p.id===gk.id);
  assert.equal(developed.ability,gk.ability+1);
  assert.equal(ctx.training.view(addr(a)).teams[0].players.find(p=>p.mint===gk.id).ability,developed.ability);
  const path=await start(),data=await read(path);
  assert.equal(data.clubs[0].id,id);
  assert.equal(data.friendlySquad,'first team');
  assert.equal(data.clubs[0].squad.length,17);
  assert.ok(!data.clubs[0].squad.some(p=>p.id===omitted.id));
  assert.deepEqual(data.clubs[0].squad[0].attributes,developed.attributes);
  assert.ok(data.clubs[0].squad.every(p=>p.id.startsWith('bound-'+id+'-')));
  const plan=data.defaults[0];
  assert.equal((await fixture(a,path+'/ready',defaultPlan(clubs[0]))).status,400);
  const before=await fixture(a,path+'/preview',{plan,phase:'inPossession',zone:'attack'});
  assert.deepEqual((await before.json()).players.map(p=>p.id),plan.xi);
  const live=await (await fixture(a,path+'/ready',plan)).json();
  assert.deepEqual(new Set(live.live.teams[0].players.map(p=>p.id)),new Set(plan.xi));
  restart();
  assert.deepEqual((await read(path)).clubs,data.clubs);
  assert.equal((await fixture(b,path)).status,403);
  assert.equal(squad().sheet.receipt,undefined);
});
test('manager home resumes the signed reservation and registration after restarts and expires once',t=>{
  const {act,view,advance,restart,register,signed,submit}=setup(t);
  const home=key=>homeState(view(key));
  assert.equal(home(a).state,'new');
  act(a,'reserve',{name:'Orchard Fields'});
  restart();
  assert.equal(home(a).state,'reserved');
  assert.equal(home(b).state,'new');
  advance(600001);
  assert.equal(home(a).state,'new');
  restart();
  assert.equal(view(a).notices.filter(n=>n.body.includes('expired')).length,1);
  assert.equal(view(b).notices.length,0);
  act(a,'reserve',{name:'Arsenal FC'});
  assert.equal(home(a).state,'review');
  act(a,'release',view(a).hold);
  act(a,'reserve',{name:'Orchard Fields'});
  const confirm=signed(a,'confirm',view(a).hold);
  submit(a,confirm);
  const id=home(a).club.id;
  restart();
  assert.throws(()=>submit(a,confirm));
  assert.throws(()=>act(a,'reserve',{name:'Second Club'}));
  assert.equal(home(a).state,'choose');
  assert.equal(home(a).club.id,id);
  assert.equal(home(a).clubs.length,1);
  act(a,'reserve',{name:'Orchard City'},id);
  assert.equal(home(a).state,'rename');
  advance(600001);
  assert.equal(home(a).title,'Orchard Fields');
  assert.match(view(a).notices[0].body,/did not change/);
  assert.equal(register(a,'Orchard City',id).id,id);
  assert.equal(home(a).title,'Orchard City');
});

test('manager home ignores stale club choices after access changes',t=>{
  const {act,view,register,restart}=setup(t);
  const own=register(a,'Park Hill'),other=register(b,'Cedar Fields'),third=register(k,'Oak Hill');
  const select=id=>homeState(view(a),id);
  assert.equal(select(other.id).club.id,own.id);
  act(b,'appoint',{role:'manager',wallet:addr(a)},other.id);
  assert.equal(select(other.id).club.id,own.id);
  act(a,'join',{role:'manager'},other.id);
  restart();
  assert.equal(select().club.id,own.id);
  assert.equal(select(third.id).club.id,own.id);
  assert.equal(select(other.id).club.role,'manager');
  const teams=[{id:'registered:'+other.id},{id:'office:'+own.id},{id:'office:'+other.id}];
  assert.equal(trainingTeam(teams,select(other.id).club.id),'office:'+other.id);
  assert.equal(trainingTeam(teams,third.id),undefined);
  assert.equal(select(other.id).state,'waiting');
  act(b,'appoint',{role:'manager',wallet:''},other.id);
  assert.equal(select(other.id).club.id,own.id);
  act(b,'appoint',{role:'coach',wallet:addr(m)},other.id);
  assert.equal(homeState(view(m)).state,'invitation');
  act(m,'join',{role:'coach'},other.id);
  assert.equal(homeState(view(m)).state,'staff');
  assert.equal(homeState(view(m)).club.wallet,undefined);
});
test('Unicode policy, lookalikes and distinct footballers with the same name',()=>{
  assert.equal(handleFor('  Ｈíllside   Town '),'hillside-town');
  for(const name of ['ABC\u200dTown','ABC\u202e','<script>','2026','...'])assert.throws(()=>cleanName(name));
  for(const name of ['Arsenаl','Arsen4l FC','Man Utd','UEFA','FIFA','Ballerz','Arsenel','Support'])
    assert.ok(screening(name,'ordinary'),name);
  assert.equal(screening('Newcastle Vale','fair-united'),null);
  const copy=structuredClone(clubs[0]),plan=defaultPlan(copy);
  for(const player of copy.squad)player.name='Alex Smith';
  const team=orderedXI(copy,plan);
  assert.equal(new Set(team.map(p=>p.id)).size,11);
  assert.deepEqual(team.map(p=>p.id),plan.xi);
});
test('generated holds, competing normalized claims, expiry, cooldown and immutable metadata identity',t=>{
  const {act,register,view,advance}=setup(t);
  const candidate=view(a).suggestion;
  act(a,'reserve',{name:candidate});
  const h=view(a).hold;
  assert.throws(()=>act(b,'reserve',{name:candidate.toUpperCase()}));
  advance(600000);
  assert.throws(()=>act(a,'confirm',h));
  const c=register(b,candidate);
  assert.equal(c.metadata,clubMetadata(c).toString('hex'));
  const changed=register(b,'Híllside AFC',c.id);
  assert.equal(changed.id,c.id);assert.notEqual(changed.metadata,c.metadata);
  assert.equal(changed.aliases[0].name,c.name);
  assert.throws(()=>act(x,'reserve',{name:'Hillside afc'}));
  assert.throws(()=>act(a,'reserve',{name:candidate}));
  advance(7*day);
  assert.notEqual(register(a,candidate).id,c.id);
  assert.throws(()=>register(a,'Another Club'));
});
test('private operator decisions, one appeal, abandoned reviews and reports',t=>{
  const {office,view,act,advance}=setup(t);
  act(a,'reserve',{name:'Arsenal FC'});
  const h=view(a).hold;
  assert.throws(()=>act(a,'confirm',h));
  assert.throws(()=>act(b,'approve',{ticket:h.ticket}));
  office.resolve(h.ticket,'rejected','Protected name');
  act(a,'appeal',{ticket:h.ticket,evidence:'Rights evidence'});
  const ticket=view(a).hold.ticket;
  assert.throws(()=>office.resolve(ticket,'upheld','Wrong kind'));
  office.resolve(ticket,'approved','Test rights accepted');
  assert.throws(()=>office.resolve(ticket,'approved','Duplicate approval'));
  act(a,'confirm',view(a).hold);
  const c=view(a).clubs[0];
  act(b,'report',{evidence:'Private report'},c.id);
  assert.ok(!JSON.stringify(view(a)).includes('Private report'));
  assert.ok(!JSON.stringify(view(x)).includes(addr(a)));
  office.resolve(office.queue()[0].ticket,'upheld','Evidence verified');
  const renamed=view(a).clubs[0];
  assert.equal(c.id,renamed.id);assert.equal(renamed.role,'owner');
  assert.match(renamed.handle,/^club-id-/);
  act(b,'reserve',{name:'FIFA Association'});
  advance(day);
  assert.equal(view(b).hold,undefined);assert.equal(office.queue().length,0);
  act(b,'reserve',{name:'Ballerz'});
  const prev=view(b).hold.ticket;
  office.resolve(prev,'rejected','Reserved name');
  act(b,'appeal',{ticket:prev,evidence:'One appeal'});
  office.resolve(view(b).hold.ticket,'rejected','No evidence');
  assert.throws(()=>act(b,'appeal',{ticket:prev,evidence:'Second appeal'}));
});
test('rate limits, cross-origin, replay, tampering, signature and expiry checks fail closed',t=>{
  const {act,signed,submit,advance,view}=setup(t);
  const req=signed(a,'reserve',{name:'Redvale FC'});
  assert.throws(()=>act(a,'reserve',{name:'Redvale FC',operator:true}),/Invalid/);
  assert.throws(()=>act(a,'constructor'),/Invalid/);
  assert.throws(()=>submit(a,req,'http://other'));
  assert.throws(()=>submit(b,req));
  assert.throws(()=>submit(a,{...req,signature:req.signature+'='}));
  const forged=structuredClone(req);forged.order.params.name='Other FC';
  assert.throws(()=>submit(a,forged));
  submit(a,req);act(a,'release',view(a).hold);
  assert.throws(()=>submit(a,req),/Already/);
  for(let i=0;i<4;i++){act(a,'reserve',{name:'Redvale FC'});act(a,'release',view(a).hold);}
  assert.throws(()=>act(a,'reserve',{name:'Redvale FC'}),/Hourly/);
  const late=signed(a,'reserve',{name:'Redvale FC'});
  advance(3600000);
  assert.throws(()=>submit(a,late),/expired/);
  act(a,'reserve',{name:'Redvale FC'});
});
test('sporting authority follows appointments and ownership, never the fixture URL',async t=>{
  const {act,register,fixture,find,view}=setup(t);
  const {id}=register(a,'Westport Rovers');
  const settings={clubId:id,opponent:'computer'};
  assert.equal((await fixture(x,'',settings)).status,403);
  assert.equal((await fixture(a,'',{...settings,opponent:'human'})).status,403);
  for(const [role,key] of [['coach',k],['manager',m]]){
    act(a,'appoint',{role,wallet:addr(key)},id);
    assert.equal(find(key,id).role,'spectator');
    assert.throws(()=>act(x,'join',{role},id));
    act(key,'join',{role},id);
  }
  act(k,'recommend',{focus:'Finishing'},id);
  assert.throws(()=>act(m,'recommend',{focus:'Passing'},id));
  assert.throws(()=>act(k,'appoint',{role:'manager',wallet:addr(x)},id));
  const response=await fixture(m,'',settings);
  assert.equal(response.status,201);
  const path='/'+(await response.json()).id;
  for(const key of [k,x]){
    assert.equal((await fixture(key,path)).status,403);
    assert.equal((await fixture(key,path+'/ready',{})).status,403);
    assert.equal(find(key,id).matches,undefined);
  }
  assert.equal((await fixture(m,path+'/join',{})).status,403);
  const state=await (await fixture(m,path)).json();
  assert.equal((await fixture(m,path+'/ready',state.defaults[0])).status,200);
  register(a,'Newport Rovers',id);
  assert.equal((await (await fixture(a,path)).json()).clubs[0].name,'Newport Rovers');
  act(a,'appoint',{role:'manager',wallet:''},id);
  assert.equal((await fixture(m,path)).status,403);
  act(a,'handover',{wallet:addr(b)},id);
  assert.throws(()=>act(x,'accept',{},id));
  act(b,'accept',{},id);
  assert.equal((await fixture(a,path)).status,403);
  assert.equal((await fixture(b,path)).status,200);
  assert.equal(find(b,id).matches[0].id,path.slice(1));
  for(const key of [m,k,a,b])assert.ok(view(key).epoch>0);
});
test('guardian supersedes a pending handover, owner veto and restart-safe recovery',t=>{
  const {act,register,view,find,restart,advance,signed,submit}=setup(t);
  const {id}=register(a,'Dale City');
  const appoint=wallet=>act(a,'appoint',{role:'guardian',wallet},id);
  for(const invalid of [addr(a),'11111111111111111111111111111111','bad'])assert.throws(()=>appoint(invalid));
  appoint(addr(g));act(g,'join',{role:'guardian'},id);
  assert.throws(()=>act(a,'appoint',{role:'coach',wallet:addr(g)},id));
  assert.throws(()=>act(x,'recover',{wallet:addr(b)},id));
  act(a,'appoint',{role:'manager',wallet:addr(x)},id);
  act(a,'appoint',{role:'manager',wallet:''},id);
  assert.equal(view(x).epoch,0);
  assert.throws(()=>act(x,'join',{role:'manager'},id));
  const stale=signed(a,'handover',{wallet:addr(x)},id);
  act(a,'handover',{wallet:addr(x)},id);
  act(g,'recover',{wallet:addr(b)},id);
  assert.throws(()=>act(x,'accept',{},id));
  assert.throws(()=>act(a,'reserve',{name:'Blocked FC'},id));
  assert.throws(()=>appoint(addr(k)));
  assert.match(view(a).notices[0].body,/Recovery/);
  act(a,'challenge',{},id);
  assert.throws(()=>submit(a,stale),/changed/);
  assert.throws(()=>act(g,'recover',{wallet:addr(b)},id));
  appoint(addr(g));act(g,'join',{role:'guardian'},id);act(g,'recover',{wallet:addr(b)},id);
  restart();advance(3*day-1);
  assert.throws(()=>act(b,'accept',{},id));
  assert.equal(find(x,id).pending,undefined);
  advance(1);act(b,'accept',{},id);
  assert.equal(find(a,id).role,'spectator');assert.equal(find(b,id).role,'owner');
  assert.throws(()=>act(b,'accept',{},id));
});

test('name review cannot replace a renamed or frozen identity and moderator notes stay scoped',t=>{
  const {office,act,register,view}=setup(t);
  const {id}=register(a,'Waterside FC');
  const report=()=>act(b,'report',{evidence:'Prior registration'},id);
  report();
  const [first]=office.queue();
  register(a,'Harbour Town',id);
  assert.throws(()=>office.resolve(first.ticket,'upheld','Old identity'),/changed/);
  office.resolve(first.ticket,'dismissed','Voluntary rename');
  report();
  act(a,'handover',{wallet:addr(x)},id);
  const [second]=office.queue();
  assert.throws(()=>office.resolve(second.ticket,'upheld','Appears protected'),/frozen/);
  act(a,'challenge',{},id);
  office.resolve(second.ticket,'dismissed','Evidence inadequate');
  assert.ok(!JSON.stringify(view(x)).includes('Evidence inadequate'));
  report();assert.throws(report,/Hourly/);
  assert.equal(view(a).clubs[0].name,'Harbour Town');
});

test('private founder position follows signed recovery across restart without a second award',t=>{
  const h=setup(t),{act,register,find,restart,advance}=h;
  const {id}=register(a,'Willow Founders');
  act(a,'founderApply',{route:'credential'},id);
  const {admin}=h.office.admission;
  const [review]=admin({action:'queue'});
  admin({...review,action:'verify',person:'a'.repeat(64),controller:'b'.repeat(64)});
  const first=find(a,id).founder;
  assert.equal(first.rank,1);
  act(a,'appoint',{role:'guardian',wallet:addr(g)},id);
  act(g,'join',{role:'guardian'},id);
  assert.ok(!find(g,id).founder);
  assert.throws(()=>act(g,'founderApply',{route:'manual'},id));
  act(g,'recover',{wallet:addr(b)},id);
  advance(3*day);act(b,'accept',{},id);restart();
  assert.equal(find(b,id).founder.rank,1);
  assert.equal(find(b,id).founder.applied,first.applied);
  assert.ok(!find(a,id)?.founder);
  assert.throws(()=>act(b,'founderApply',{route:'manual'},id));
});

test('inbox actions resume the current reservation, owner appeal and invited club without relying on notice text',()=>{
  const owner={id:'one',role:'owner'},invited={id:'two',name:'River Club',invited:'coach'};
  const data={clubs:[owner,invited],appeals:[{club:'old',handle:'other'},{club:'one',handle:'current'}]};
  assert.deepEqual(inboxTasks(data).map(x=>x.href),['/club.html#rename-one','/club.html#club-two']);
  assert.equal(inboxTasks({...data,hold:{club:'one',handle:'ready'}})[0].label,'@ready');
  assert.equal(inboxTasks({clubs:[],hold:{club:'',handle:'ready',ticket:'test'}})[0].href,'/club.html#registration');
  assert.deepEqual(inboxTasks({clubs:[],appeals:data.appeals}),[]);
  assert.equal(inboxTasks({clubs:[{...invited,pending:{target:true}}]}).length,1);
});

test('dashboard separates provider spending, historical awards and current owner liquidity, including stale checks',t=>{
  const {act,register,find,view}=setup(t);
  const {id}=register(a,'Bay Shore');
  act(a,'appoint',{role:'manager',wallet:addr(m)},id);act(m,'join',{role:'manager'},id);
  const owner=find(a,id),manager=find(m,id);
  assert.equal(manager.cash,undefined);
  assert.equal(ledgerFor(find(x,id),view(x).now),null);
  assert.ok(!ledgerFor(owner,view(a).now).snapshot.some(([k])=>k==='Available to withdraw'));
  owner.wallet={unrestricted:8000,restricted:500,reserved:2000,accrued:1000,receipts:[
    {amount:8000,restricted:false,purpose:'appearance',source:'initial',signature:'paid',reference:'game-1'},
    {amount:500,restricted:true,purpose:'founderKit',source:'initial',signature:'kit',reference:'kit-1'}]};
  const cash={balance:4000,reserved:1000,committed:2000,arrears:0,status:'eligible',expires:15,
    available:1000,receipts:[{amount:4000,after:4000,signature:'cash-out'}]};
  const ledger=(extra={},now=1000)=>ledgerFor({...owner,cash:{...cash,...extra}},now);
  assert.equal(ledger().snapshot.at(-1)[1],1000);
  const [rewards,providers,withdrawals]=ledger().groups;
  assert.deepEqual(ledgerRows(rewards,'GAME-1').map(row=>row.signature),['paid']);
  assert.equal(ledgerRows(rewards,'kit').length,0);
  assert.equal(ledgerRows(providers,'kit')[0].title,'Founder Kit');
  assert.equal(ledgerRows(withdrawals,'cash-out')[0].amount,'4,000 test BB');
  const limited=ledgerFor({...manager,cash},1);
  assert.equal(limited.groups.length,2);assert.equal(limited.snapshot.length,0);
  assert.equal(ledgerFor({...owner,frozen:true},1),null);
  for(const state of [ledger({},15000),ledger({pending:true}),ledger({arrears:1}),ledger({reason:'Reconcile'}),ledger({status:'blocked'})])
    assert.ok(!state.snapshot.some(([k])=>k==='Available to withdraw'));
});

test('club calendar uses only the selected club, deduplicates the live date and orients results to its side',()=>{
  const game={id:'fixture',sides:['a','b'],deadline:50,kickoff:60,previous:45};
  const club={id:'b',name:'East',role:'manager',squad:{history:[],sheet:{fixture:'fixture',
    opponent:'West',kickoff:60,deadline:50,receipt:{xi:[]}}},matches:[{id:'friendly'}]};
  const data={now:49,clubs:[{id:'a',name:'West'},club],league:{
    qualifiers:[{id:'qual',sides:['a','b'],neutral:true,deadline:15,kickoff:20,final:{score:[0,2]}}],
    games:[{...game,id:'future',deadline:70},{...game,id:'private',sides:['a','c']},game]}};
  const read=()=>clubCalendar(data,club);
  assert.deepEqual(read().upcoming.map(g=>g.fixture),['fixture','future']);
  assert.equal(read().upcoming[0].action,'Revise team sheet');
  assert.equal(read().upcoming[0].venue,'Away');
  assert.equal(read().upcoming[0].rearranged,true);
  assert.equal(read().upcoming[1].action,null);
  assert.equal(read().results[0].score,'2 – 0');
  assert.equal(read().results[0].venue,'Neutral');
  assert.equal(read().friendlies[0].id,'friendly');
  data.now=50;
  assert.equal(read().upcoming[0].action,'View locked sheet');
  club.squad.history.push({fixture:'fixture',side:1,result:{score:[3,0],kind:'forfeit'}});
  assert.equal(read().results.length,2);
  assert.equal(read().results[0].score,'0 – 3');
  assert.equal(read().upcoming.length,1);
  assert.equal(clubCalendar(data,{...club,frozen:true}),null);
  assert.equal(clubCalendar(data,{...club,role:'coach'}),null);
  assert.equal(clubCalendar(data,null),null);
});

test('competitive tactics bind every available formation, owner, version and exact signed lineup through kickoff',t=>{
  const ctx=setup(t),{act,register,find,signed,submit,restart,advance}=ctx;
  const {id}=register(a,'Lea Valley');
  const squad=()=>find(a,id).squad;
  act(a,'squadFree',{version:squad().version,offer:squad().free},id);
  act(a,'appoint',{role:'manager',wallet:addr(m)},id);act(m,'join',{role:'manager'},id);
  const {sheet,version}=squad();
  assert.equal(sheet.formations.length,14);
  assert.equal(sheet.styles.length,11);
  const params=layout=>({version,fixture:sheet.fixture,formation:layout.id,tactic:'press',
    xi:selectXI(sheet,layout).map(p=>p.id).join(',')});
  const chosen=sheet.formations.find(f=>f.id==='4-3-3');
  const args=params(chosen);
  const xi=args.xi.split(',');
  [xi[2],xi[3]]=[xi[3],xi[2]];
  args.xi=xi.join(',');
  for(const changes of [{formation:'__proto__'},{formation:'5-3-2'},{tactic:'constructor'},{tactic:'unknown'},
    {fixture:'other'},{xi:args.xi.replace(xi[1],xi[2])},{xi:args.xi.replace(xi[0],'unknown')},{cover:'free'}])
    assert.throws(()=>act(a,'squadTactics',{...args,...changes},id));
  assert.throws(()=>act(x,'squadTactics',args,id));
  const {formation,...neutral}=args;
  assert.throws(()=>act(a,'qualifierSheet',neutral,id));
  const request=signed(m,'squadTactics',args,id);
  const altered=structuredClone(request);altered.order.params.tactic='counter';
  assert.throws(()=>submit(m,altered));
  submit(m,request);restart();
  assert.throws(()=>submit(m,request));
  assert.throws(()=>act(a,'squadTactics',args,id));
  const saved=squad().sheet.receipt;
  assert.deepEqual(saved.xi,xi);
  for(const layout of sheet.formations){
    const players=selectXI(sheet,layout,xi);
    assert.equal(shapeLines(layout.id).reduce((x,y)=>x+y),11);
    assert.equal(new Set(players.map(p=>p.id)).size,11);
    assert.deepEqual(players.map(p=>p.position),layout.positions);
  }
  assert.equal(saved.formation,'4-3-3');
  assert.equal(saved.tactic,'press');
  const admin=cmd=>ctx.office.starters.admin(cmd);
  admin({action:'injury',club:id,players:[xi[2]]});
  const after=squad().sheet;
  const revised=selectXI(after,chosen,xi).map(p=>p.id);
  assert.equal(revised.filter((x,i)=>x!==xi[i]).length,1);
  const due=squad().version;
  advance(2*day);
  assert.throws(()=>act(a,'squadTactics',{...args,version:due},id));
  const state=admin({action:'play',id:sheet.fixture});
  const [plan]=state.plans;
  assert.equal(plan.formation,'4-3-3');assert.equal(plan.tactic,'press');
  assert.notEqual(plan.xi[2],xi[2]);
  assert.equal(plan.xi.filter((x,i)=>x!==xi[i]).length,1);
  const [history]=squad().history;
  assert.deepEqual(history.plan,plan);assert.deepEqual(history.receipt,saved);
  assert.equal(history.opponent,'Riverside XI');
  assert.ok(!find(x,id).squad);
  assert.throws(()=>admin({action:'play',id:sheet.fixture}));
  assert.equal(squad().history.length,1);
});

test('a different shape cannot request stand-ins but late shortages follow the accepted shape',t=>{
  const ctx=setup(t),{register,act,find,advance}=ctx;
  const {id}=register(a,'Bay Meadow');
  const squad=()=>find(a,id).squad;
  act(a,'squadFree',{version:squad().version,offer:squad().free},id);
  const {sheet,version}=squad();
  const layout=sheet.formations.find(f=>f.id==='4-3-3');
  const players=selectXI(sheet,layout);
  const args={version,fixture:sheet.fixture,formation:layout.id,tactic:'counter',xi:players.map(p=>p.id).join(',')};
  act(a,'squadTactics',args,id);
  ctx.office.starters.admin({action:'injury',club:id,players:players.slice(-2).map(p=>p.id)});
  const late=squad();
  assert.ok(!late.sheet.formations.some(f=>f.id===layout.id));
  assert.equal(late.sheet.cover.need,0);
  assert.throws(()=>act(a,'squadTactics',{...args,version:late.version},id),/formation/);
  advance(2*day);
  const state=ctx.office.starters.admin({action:'play',id:sheet.fixture});
  assert.equal(state.kickoffCover[0].need,1);
  assert.equal(state.plans[0].xi.filter(x=>x.startsWith('ai-')).length,1);
  assert.equal(new Set(state.plans[0].xi).size,11);
});

test('only current club authority signs roster and exact competition sheet, independent of a friendly',async t=>{
  const {register,view,find,signed,submit,act,fixture,restart}=setup(t);
  const {id}=register(a,'Cedar Meadow');
  const squad=()=>find(a,id).squad;
  const free={version:squad().version,offer:squad().free};
  assert.ok(!find(x,id).squad);
  assert.throws(()=>act(x,'squadFree',free,id));
  act(a,'appoint',{role:'manager',wallet:addr(m)},id);act(m,'join',{role:'manager'},id);
  assert.throws(()=>act(m,'squadFree',free,id));
  assert.throws(()=>act(m,'squadPromote',{version:squad().version,player:squad().academy[0].id},id));
  const friendly=await fixture(a,'',{opponent:'computer',clubId:id});
  assert.equal(friendly.status,201);
  assert.ok(!squad().active && !squad().sheet);
  act(a,'squadFree',free,id);
  assert.throws(()=>act(a,'squadFree',free,id));
  const s=squad();
  assert.ok(!s.sheet.receipt);
  const args={fixture:s.sheet.fixture,version:s.version,xi:s.sheet.xi.map(x=>x.id).join(',')};
  assert.throws(()=>act(a,'squadSheet',{...args,fixture:'wrong'},id));
  assert.throws(()=>act(a,'squadSheet',{...args,xi:args.xi.replace(s.sheet.xi[0].id,s.sheet.xi[1].id)},id));
  const request=signed(m,'squadSheet',args,id);
  const stale=signed(a,'squadSheet',args,id);
  submit(m,request);restart();
  assert.throws(()=>submit(m,request));assert.throws(()=>submit(a,stale));
  assert.ok(squad().sheet.receipt.receivedAt<squad().sheet.deadline);
  assert.equal(view(a).clubs[0].wallet.unrestricted,0);
});

function activeClub(ctx,owner,name){
  const {id,squad}=ctx.register(owner,name);
  ctx.act(owner,'squadFree',{version:squad.version,offer:squad.free},id);
  return ctx.find(owner,id);
}

function planFor(squad){
  const xi=squad.sheet.xi.map(p=>p.id);
  [xi[1],xi[2]]=[xi[2],xi[1]];
  return {version:squad.version,formation:'4-4-2',tactic:'press',xi:xi.join(','),
    promises:[{id:xi[0],role:'regular',start:3}]};
}

test('signed club plans are private, capacity checked and persisted separately from locked selections',async t=>{
  const ctx=setup(t),{act,find,fixture,signed,submit,restart}=ctx;
  const {id,squad}=activeClub(ctx,a,'New River');
  const foreign=activeClub(ctx,b,'Lower Vale');
  const plan=planFor(squad),player=plan.promises[0];
  const otherKeeper=squad.players.find(p=>p.position==='GK'&&p.id!==player.id);
  const read=()=>find(a,id).squad;
  assert.throws(()=>act(x,'squadPlan',plan,id));
  for(const patch of [
    {formation:'3-5-2'},{formation:'constructor'},{tactic:'__proto__'},
    {xi:plan.xi.replace(player.id,foreign.squad.players[0].id)},
    {xi:plan.xi.replace(player.id,plan.xi.split(',')[1])},
    {promises:[{...player,minutes:5}]},{promises:[{...player,start:0}]},
    {promises:[{...player,id:foreign.squad.players[0].id}]},
    {promises:[{...player,role:'development'}]},
    {promises:[player,{...player,start:5}]},{promises:[player,{...player,id:otherKeeper.id}]}
  ])assert.throws(()=>act(a,'squadPlan',{...plan,...patch},id));
  assert.equal(read().rolePlan,null);
  act(a,'appoint',{role:'manager',wallet:addr(m)},id);act(m,'join',{role:'manager'},id);
  const msg=signed(m,'squadPlan',plan,id);
  const changed=structuredClone(msg);changed.order.params.promises[0].start++;
  assert.throws(()=>submit(m,changed),/signature/);
  submit(m,msg);restart();
  assert.throws(()=>submit(m,msg));
  assert.throws(()=>act(a,'squadPlan',plan,id));
  assert.equal(find(x,id).squad,undefined);
  assert.deepEqual(read().rolePlan.promises,[player]);
  assert.ok(!read().sheet.receipt);
  const match=await (await fixture(m,'',{opponent:'computer',clubId:id})).json();
  const model=async()=> (await fixture(m,'/'+match.id)).json();
  assert.equal((await model()).defaults[0].xi.join(','),plan.xi);
  assert.equal((await model()).defaults[0].tactic,'press');
  assert.ok(!JSON.stringify(await model()).includes('promises'));
  const sheet={version:read().version,fixture:squad.sheet.fixture,xi:plan.xi,formation:'4-4-2',tactic:'balanced'};
  act(a,'squadTactics',sheet,id);
  const receipt=read().sheet.receipt;
  act(m,'squadPlan',{...plan,version:read().version,tactic:'counter',promises:[]},id);
  assert.deepEqual(read().sheet.receipt,receipt);
  assert.equal((await model()).defaults[0].tactic,'press');
  ctx.office.starters.admin({action:'injury',club:id,players:[player.id]});
  assert.equal(read().rolePlan,null);
  assert.equal(read().planStale,true);
  assert.throws(()=>act(m,'squadPlan',{...plan,version:read().version},id));
  assert.ok((await model()).clubs[0].squad.some(p=>p.id===player.id));
  const late=signed(m,'squadPlan',{...plan,version:read().version},id);
  act(a,'appoint',{role:'manager',wallet:''},id);
  assert.throws(()=>submit(m,late));
  assert.equal((await fixture(m,'/'+match.id)).status,403);
});

test('a club friendly needs two independent clubs, binds the invitation, and never discloses the opposing draft',async t=>{
  const ctx=setup(t),{act,find,fixture,signed,submit,advance}=ctx;
  const home=activeClub(ctx,a,'Grove Lane'),away=activeClub(ctx,b,'Red Ford');
  const params=c=>({opponent:c.id,handle:c.handle,revision:String(c.rev)});
  const invite=()=>act(a,'friendlyInvite',params(away),home.id);
  const host=()=>find(a,home.id),guest=()=>find(b,away.id);
  const reply=()=>({...params(home),ticket:guest().friendlies[0].ticket});
  assert.throws(()=>act(x,'friendlyInvite',params(away),home.id));
  assert.throws(()=>act(a,'friendlyInvite',params(home),home.id));
  assert.throws(()=>act(a,'friendlyInvite',{...params(away),handle:'fake'},home.id));
  invite();assert.throws(invite);
  assert.equal(find(x,home.id).friendlies,undefined);
  const ticket=reply().ticket;
  assert.throws(()=>act(a,'friendlyAccept',{...params(away),ticket},home.id));
  assert.throws(()=>act(x,'friendlyAccept',reply(),away.id));
  act(a,'friendlyDismiss',{...params(away),ticket},home.id);
  invite();assert.throws(()=>act(b,'friendlyAccept',{...reply(),ticket},away.id));
  act(b,'friendlyDismiss',reply(),away.id);
  invite();advance(day);
  assert.equal(guest().friendlies.length,0);
  act(b,'squadPlan',planFor(away.squad),away.id);
  invite();const accept=signed(b,'friendlyAccept',reply(),away.id);
  submit(b,accept);ctx.restart();assert.throws(()=>submit(b,accept));
  assert.equal(guest().friendlies.length,0);
  assert.equal(host().matches.length,1);
  assert.equal(guest().matches[0].visitor,true);
  const path='/'+host().matches[0].id;
  assert.equal(guest().matches[0].id,host().matches[0].id);
  assert.equal((await fixture(x,path)).status,403);
  assert.equal((await fixture(a,path+'/join',{})).status,403);
  const first=await (await fixture(a,path)).json(),second=await (await fixture(b,path)).json();
  assert.deepEqual([first.side,second.side],[0,1]);
  assert.equal(first.joined && second.joined,true);
  assert.equal(first.defaults[1].tactic,'balanced');
  assert.equal(second.defaults[1].tactic,'press');
  assert.equal(first.clubs[1].name,away.name);
  assert.equal(second.clubs[0].name,home.name);
  assert.ok(first.clubs.every(c=>c.squad.length===18 && c.squad.every(p=>!('wage' in p))));
  assert.equal((await fixture(b,path+'/ready',first.defaults[0])).status,400);
  assert.equal((await fixture(b,path+'/ready',second.defaults[1])).status,200);
  assert.equal((await (await fixture(a,path)).json()).plans[1],null);
  const started=await (await fixture(a,path+'/ready',first.defaults[0])).json();
  assert.ok(started.live);
  assert.equal(started.computerAway,false);
  assert.ok(!started.schedule);
  assert.equal(guest().wallet.unrestricted,0);
  act(b,'appoint',{role:'manager',wallet:addr(a)},away.id);
  act(a,'join',{role:'manager'},away.id);
  assert.equal((await fixture(a,path)).status,403);
  assert.throws(()=>act(a,'friendlyInvite',params(guest()),home.id));
});

test('market read, signed shortlist and listing commands require an active authorized club',t=>{
  const ctx=setup(t),{act,signed,submit}=ctx;
  const {id,squad}=ctx.register(a,'Silk Road');
  const read=key=>ctx.office.transfers(addr(key),id);
  assert.throws(()=>read(a));
  act(a,'squadFree',{version:squad.version,offer:squad.free},id);
  for(const [role,key] of [['manager',m],['coach',k],['guardian',g]]){
    act(a,'appoint',{role,wallet:addr(key)},id);
    act(key,'join',{role},id);
  }
  for(const key of [b,k,g])assert.throws(()=>read(key));
  const {version,eligible,options}=read(m);
  assert.deepEqual(eligible,[]);
  assert.equal(options.length,32);
  const p=squad.pool[0];
  const follow={version,player:p.id,name:p.name};
  const list={...marketTerms({...squad.players[0],mint:addr(x)},ctx.find(a,id),10,read(a).now+30000),version};
  for(const key of [a,m,g,k,b])assert.throws(()=>act(key,'marketList',list,id));
  for(const key of [g,k,b])assert.throws(()=>act(key,'marketFollow',follow,id));
  assert.throws(()=>act(m,'marketFollow',{...follow,name:'Wrong'},id));
  assert.throws(()=>act(a,'marketFollow',{...follow,price:'1'},id));
  const delayed=signed(a,'marketFollow',follow,id),message=signed(m,'marketFollow',follow,id);
  submit(m,message);ctx.restart();
  assert.throws(()=>submit(m,message),/Already/);
  assert.throws(()=>submit(a,delayed),/market changed/);
  assert.deepEqual(read(a).tracked,[p.id]);
  act(a,'marketForget',{version:read(a).version,player:p.id},id);
  assert.deepEqual(read(m).tracked,[]);
  const stale=signed(m,'marketFollow',{...follow,version:read(m).version},id);
  act(a,'handover',{wallet:addr(b)},id);
  assert.throws(()=>read(a));assert.throws(()=>read(m));assert.throws(()=>submit(m,stale));
  act(b,'accept',{},id);
  assert.throws(()=>read(a));assert.throws(()=>read(m));
  assert.deepEqual(read(b).tracked,[]);
});

// Exercise real club registration, founder control, starter allocation and
// signed approvals. Only the finalized treasury journal is a local fixture.
function tradingClubs(t){
  const ctx=setup(t),{act,office,find,view}=ctx;
  const db=new DatabaseSync(ctx.file);
  const buyer=activeClub(ctx,b,'Vale Stars'),seller=ctx.register(a,'Ridge Lane');
  const admit=cmd=>office.admission.admin(cmd);
  const admin=cmd=>office.starters.admin(cmd);
  try{
    for(const [c,key,tag] of [[buyer,b,'a'],[seller,a,'b']]){
      act(key,'founderApply',{route:'manual'},c.id);
      const item=admit({action:'queue'}).find(row=>row.club===c.id);
      admit({...item,action:'verify',person:tag.repeat(64),controller:tag.repeat(64)});
      for(const [purpose,unit,amount] of [['founderStarter',250000,5000000],['founderKit',5000,250000],['prize',1000,2700000]]){
        const id=c.id+purpose;
        db.prepare("INSERT INTO treasury_postings VALUES('test',?,?)").run(id,JSON.stringify({
          id,club:c.id,source:'initial',purpose,unit,amount,action:'open',network:'test',fee:0,rent:0,funder:'pilot'}));
      }
    }
    const starts=view(a).now+5*day;
    for(const [c,key,seat] of [[buyer,b,'home'],[seller,a,'away']]){
      const {token}=admit({action:'invite',starts,seat,round:'market'});
      act(key,'founderAccept',{token,version:office.admission.view(c.id).version},c.id);
    }
    const id='deals',secret='market-test';
    admin({action:'open',id,year:1,seed:'a'.repeat(64),commit:digest('reveal',secret),
      entries:[{club:buyer.id,tier:'lower'},{club:seller.id,tier:'upper'}]});
    ctx.advance(2*day);
    admin({action:'publish',id,secret});
    const team=()=>find(a,seller.id).squad;
    admin({action:'catalogue',titles:Object.fromEntries(team().offer.map(p=>[p.id,addr(Keypair.generate())]))});
    const {draw,quote,version,offer}=team();
    act(a,'squadApprove',{version,round:id,order:draw.orderHash,fee:String(quote.fee),wages:String(quote.wage)},seller.id);
    const post=fundedReceipts(db,seller.id);
    for(const p of offer){post(p,false);post(p,true);}
    admin({action:'confirm',club:seller.id});
  }finally{db.close();}
  const market=(key=a)=>ctx.office.transfers(addr(key),key===a?seller.id:buyer.id);
  const player=find(a,seller.id).squad.players[0];
  const command=(key,action,params)=>act(key,action,{version:market(key).version,...params},key===a?seller.id:buyer.id);
  const terms=marketTerms(player,seller,150000,market().now+day);
  const list=()=>{command(a,'marketList',terms);return market(b).listings[0].listing;};
  const update=(sql,...args)=>{
    const db=new DatabaseSync(ctx.file);
    try{db.prepare(sql).run(...args);}finally{db.close();}
  };
  return {ctx,seller,buyer,market,player,terms,list,command,update};
}

test('both owners bind exact terms, cannot settle a transfer by negotiation and cannot replay cancelled approvals',t=>{
  const {ctx,seller,buyer,market,player,terms,list,command}=tradingClubs(t);
  const {act,signed,submit}=ctx;
  assert.equal(market().eligible.length,18);
  const initial=market().version;
  for(const change of [{price:'0'},{price:'010'},{price:'-3'},{price:'1.1'},{price:'1e6'},{price:'9007199254740991'},
    {until:String(market().now)},{until:String(Number(terms.until)+1)},{wage:'0'},{grant:'0'},{handle:buyer.handle},
    {seller:buyer.id},{name:'Someone else'},{mint:addr(x)},{player:'starter-9000'}]){
    assert.throws(()=>command(a,'marketList',{...terms,...change}));
  }
  assert.equal(market().version,initial);
  const pending=signed(a,'marketList',{...terms,version:initial},seller.id);
  const listing=list();
  assert.throws(()=>submit(a,pending),/market changed/);
  assert.throws(list);
  const interest={listing,...terms};
  const sale=market().listings[0];
  assert.equal(sale.estimate.recovered,150000);
  assert.equal(sale.estimate.sellerProceeds,0);
  assert.equal(sale.estimate.writtenOff,player.fee-150000);
  assert.equal(sale.total,150000+player.wage);
  const publicData=JSON.stringify(market(b));
  for(const value of [addr(a),'controller','skillGains','range','promises','rolePlan','estimate'])assert.ok(!publicData.includes(value));
  assert.throws(()=>command(a,'marketInterest',interest));
  assert.throws(()=>command(b,'marketCancel',{listing}));
  assert.throws(()=>command(b,'marketInterest',{...interest,price:'1'}));
  const bid=signed(b,'marketInterest',{...interest,version:market(b).version},buyer.id);
  const changed=structuredClone(bid);changed.order.params.wage='1';
  assert.throws(()=>submit(b,changed),/signature/);
  submit(b,bid);ctx.restart();assert.throws(()=>submit(b,bid));
  assert.throws(()=>command(b,'marketInterest',interest));
  const {interest:ref,buyerHandle}=market().listings[0].interests[0];
  const selection={...interest,interest:ref,buyer:buyer.id,buyerHandle};
  assert.throws(()=>command(b,'marketSelect',selection));
  assert.throws(()=>command(a,'marketSelect',{...selection,buyerHandle:'fake'}));
  assert.throws(()=>command(a,'marketSelect',{...selection,interest:'wrong'}));
  assert.throws(()=>command(a,'marketSelect',{...selection,price:'1'}));
  command(a,'marketSelect',selection);
  assert.equal(market(b).listings[0].interests[0].chosen,true);
  assert.equal(ctx.find(a,seller.id).market.sales[0].player,player.id);
  assert.equal(ctx.find(b,buyer.id).market.requests[0].selected,true);
  assert.equal(ctx.find(g,seller.id).market,undefined);
  assert.throws(()=>command(a,'marketSelect',selection));
  assert.throws(()=>command(a,'marketWithdraw',{listing,interest:ref}));
  command(b,'marketWithdraw',{listing,interest:ref});
  assert.equal(market().listings[0].selected,false);
  command(b,'marketInterest',interest);
  assert.throws(()=>command(a,'marketSelect',selection));
  command(a,'marketCancel',{listing});
  assert.deepEqual(market(b).listings,[]);
  assert.notEqual(list(),listing);
  assert.throws(()=>command(b,'marketInterest',interest));
  assert.equal(ctx.find(a,seller.id).squad.players[0].mint,player.mint);
  assert.ok(!ctx.find(b,buyer.id).squad.players.some(p=>p.mint===player.mint));
  ctx.advance(day);
  assert.deepEqual(market().listings,[]);
});

test('live market rechecks connected clubs, wages, delivery, registration, retirement and pending control',t=>{
  const {ctx,seller,buyer,market,player,terms,list,command,update}=tradingClubs(t);
  const {act,office}=ctx;
  update('INSERT OR REPLACE INTO world_clock VALUES(1,?)',market().now-52*day);
  update('CREATE TABLE IF NOT EXISTS wage_closings(club TEXT,year INTEGER,due TEXT,paid TEXT,arrears TEXT,carry TEXT,slot INTEGER,checkedAt INTEGER,PRIMARY KEY(club,year))');
  update("INSERT INTO wage_closings VALUES(?,1,'4','0','4','0',1,0)",seller.id);
  const listing=list(); // Outgoing sales remain available.
  const interest=()=>command(b,'marketInterest',{...terms,listing});
  interest();
  const {interest:ref,buyerHandle}=market().listings[0].interests[0];
  const choose=()=>command(a,'marketSelect',{...terms,listing,buyer:buyer.id,interest:ref,buyerHandle});
  update("INSERT INTO wage_closings VALUES(?,1,'4','3','1','0',1,0)",buyer.id);
  assert.throws(choose);
  assert.equal(market().listings[0].interests.length,0);
  assert.throws(interest);
  update("UPDATE wage_closings SET paid='4',arrears='0' WHERE club=?",buyer.id);
  interest();
  update("UPDATE founder_entries SET controller=(SELECT controller FROM founder_entries WHERE club=?) WHERE club=?",seller.id,buyer.id);
  assert.equal(market(b).listings[0].canRespond,false);
  assert.deepEqual(market().listings[0].interests,[]);
  assert.throws(interest);
  update("UPDATE founder_entries SET controller=original WHERE club=?",buyer.id);
  act(a,'appoint',{role:'manager',wallet:addr(m)},seller.id);
  act(m,'join',{role:'manager'},seller.id);
  const manager=office.transfers(addr(m),seller.id);
  assert.equal(manager.listings.length,1);
  assert.throws(()=>act(m,'marketCancel',{listing,version:manager.version},seller.id));
  assert.throws(()=>act(m,'marketList',{...terms,version:manager.version},seller.id));
  act(b,'appoint',{role:'coach',wallet:addr(m)},buyer.id);
  act(m,'join',{role:'coach'},buyer.id);
  assert.throws(interest);
  act(b,'appoint',{role:'coach',wallet:addr(g)},buyer.id);
  act(g,'join',{role:'coach'},buyer.id);
  interest();
  const remove="UPDATE starter_teams SET doc=json_set(doc,'$.retiring',json_array(?)) WHERE club=?";
  update(remove,player.id,seller.id);
  assert.deepEqual(market().listings,[]);
  assert.throws(list);
  update("UPDATE starter_teams SET doc=json_set(doc,'$.retiring',json_array()) WHERE club=?",seller.id);
  list();
  update("INSERT INTO sporting_players VALUES(?,?,'network','bb','sponsor')",player.id,player.mint);
  assert.deepEqual(market(b).listings,[]);
  assert.throws(list);
  update('DELETE FROM sporting_players WHERE mint=?',player.mint);
  list();
  update('DELETE FROM starter_titles WHERE player=?',player.id);
  assert.deepEqual(market(b).listings,[]);
  assert.throws(list);
  update('INSERT INTO starter_titles VALUES(?,?)',player.id,player.mint);
  const active=list();
  command(b,'marketInterest',{...terms,listing:active});
  act(b,'handover',{wallet:addr(k)},buyer.id);
  assert.deepEqual(market().listings[0].interests,[]);
  act(b,'challenge',{},buyer.id);
  assert.deepEqual(market(b).listings[0].interests,[]);
  act(a,'handover',{wallet:addr(x)},seller.id);
  assert.deepEqual(market(b).listings,[]);
  act(a,'challenge',{},seller.id);
  assert.deepEqual(market().listings,[]);
});
