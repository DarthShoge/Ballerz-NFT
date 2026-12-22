import test from 'node:test';
import assert from 'node:assert/strict';
import {a,b,addr,setup} from '../test-support/club-office.mjs';
import {defaults,validIdentity} from '../public/identity-rules.js';
import {matchesClub} from '../public/identity-editor.js';

const design=()=>({...defaults('valley'),initials:'VFC',nickname:'Swifts',country:'ENG',city:'York',emblem:3});

test('#289 invalid designs and tampered registration cannot consume a reservation',t=>{
  const {act,signed,submit,view,advance}=setup(t);
  act(a,'reserve',{name:'Valley Town'});
  const {name,handle,expires}=view(a).hold;
  const params={name,handle,expires,identity:design()};
  for(const patch of [{country:'ZZ'},{nickname:'Arsenal'},{emblem:99},{motto:'<svg>'},{initials:'a\n'},
    {shape:'Other'},{primary:'#abc'},{Home:{...design().Home,owner:'fake'}},{wallet:addr(a)}]){
    assert.throws(()=>act(a,'foundClub',{...params,identity:{...design(),...patch}}));
    assert.equal(view(a).hold.handle,handle);
  }
  const proof=signed(a,'foundClub',params);
  proof.order.params.identity.Away.shirt='#123456';
  assert.throws(()=>submit(a,proof),/signature/);
  advance(600001);
  assert.throws(()=>act(a,'foundClub',params),/expired/);
  assert.equal(view(a).clubs.length,0);
});

test('#289 #291 signed club identity survives restart and rename, existing fixtures retain the old strip',async t=>{
  const {act,view,signed,submit,find,register,fixture,restart}=setup(t);
  act(a,'reserve',{name:'Valley Town'});
  const {name,handle,expires}=view(a).hold;
  const proof=signed(a,'foundClub',{name,handle,expires,identity:design()});
  submit(a,proof);
  assert.throws(()=>submit(a,proof));
  const {id,foundedAt}=view(a).clubs[0];
  const create=async()=>'/'+(await (await fixture(a,'',{opponent:'computer',clubId:id})).json()).id;
  const read=async path=>(await (await fixture(a,path)).json()).clubs[0];
  const original=await create();
  restart();
  const visitor=find(b,id);
  assert.equal(visitor.wallet,undefined);
  assert.equal(visitor.squad,undefined);
  assert.deepEqual(visitor.identity,design());
  for(const q of ['england','vfc','swifts','york'])assert.ok(matchesClub(visitor,q));
  register(a,'Valley Rovers',id);
  assert.equal(find(a,id).foundedAt,foundedAt);
  assert.deepEqual(find(a,id).identity,design());
  const identity={...design(),initials:'VR'};
  act(a,'styleClub',{identity},id);
  assert.deepEqual((await read(original)).identity,design());
  assert.equal((await read(await create())).shortName,'VR');
});

test('#289 legacy setup preserves name, squad and funds, owner only, blocked during handover',t=>{
  const {act,register,find,signed,submit}=setup(t);
  const old=register(a,'River Park'),id=old.id,params={identity:design()};
  assert.equal(old.identity,undefined);
  assert.ok(validIdentity(defaults('abc')));
  assert.throws(()=>act(b,'styleClub',params,id));
  const stale=signed(a,'styleClub',params,id);
  act(a,'styleClub',params,id);
  assert.throws(()=>submit(a,stale),/changed/);
  const current=find(a,id);
  for(const key of ['name','metadata','squad','cash'])assert.deepEqual(current[key],old[key]);
  act(a,'handover',{wallet:addr(b)},id);
  assert.throws(()=>act(a,'styleClub',params,id));
});
