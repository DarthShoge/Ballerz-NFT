import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {clubMessage} from '../public/club-message.js';
import {openStore} from '../src/local-store.js';
import {clubMetadata} from '../src/club-vault.js';
import {cleanName,handleFor,screening} from '../src/club-names.js';
import {homeState,trainingTeam} from '../public/manager-context.js';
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
  return {view,find,signed,submit,act,register,fixture,advance:ms=>{now+=ms;},
    restart(){store.close();store=make();},get office(){return store.office;}};
}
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
