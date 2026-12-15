import test from 'node:test';
import assert from 'node:assert/strict';
import {a,b,setup,day} from '../test-support/club-office.mjs';
import {homeState} from '../public/manager-context.js';
import {clubMessage} from '../public/club-message.js';

function pending(t){
  const ctx=setup(t);
  ctx.act(a,'reserve',{name:'Arsenal FC'});
  const {hold:h,suggestion:name,suggestedHandle:handle}=ctx.view(a);
  const params={ticket:h.ticket,previousName:h.name,previousHandle:h.handle,expires:h.expires,name,handle};
  return {ctx,h,params,replace:patch=>ctx.act(a,'replaceReservation',{...params,...patch})};
}

test('a replacement explicitly withdraws one review, then still needs a separate registration and team approval',t=>{
  const {ctx,h,params}=pending(t);
  const state=()=>homeState(ctx.view(a)).state;
  assert.equal(state(),'review');
  const order=ctx.signed(a,'replaceReservation',params);
  assert.ok(clubMessage(order.order).includes('Withdraw the name review for @'+h.handle+' and reserve @'+params.handle));
  ctx.submit(a,order);
  ctx.restart();
  assert.throws(()=>ctx.submit(a,order),/Already/);
  assert.throws(()=>ctx.act(a,'replaceReservation',params));
  assert.throws(()=>ctx.office.resolve(h.ticket,'approved','Late review'));
  const {hold,clubs,now}=ctx.view(a);
  assert.equal(hold.handle,params.handle);assert.equal(hold.name,params.name);
  assert.equal(hold.ticket,null);assert.equal(hold.expires,now+600000);
  assert.equal(clubs.length,0);
  assert.equal(state(),'reserved');
  assert.throws(()=>ctx.act(a,'confirm',h));
  ctx.act(a,'confirm',hold);
  assert.equal(state(),'choose');
  const [{id,squad}]=ctx.view(a).clubs;
  assert.equal(squad.active,false);
  assert.throws(()=>ctx.act(a,'reserve',{name:'New name'}));
  assert.throws(()=>ctx.act(a,'confirm',hold));
  ctx.act(a,'squadFree',{version:squad.version,offer:squad.free},id);
  ctx.restart();
  assert.equal(state(),'lineup');
  assert.equal(ctx.view(a).clubs[0].id,id);
  assert.equal(ctx.find(a,id).squad.players.length,18);
  assert.equal(ctx.find(a,id).squad.academy.length,12);
});

test('stale, altered, cross-wallet, reserved, unavailable or protected alternatives preserve the open review',t=>{
  const {ctx,h,params,replace}=pending(t);
  ctx.register(b,'Cinder Row');
  const stale=ctx.signed(a,'replaceReservation',params);
  assert.throws(()=>ctx.submit(b,stale));
  assert.throws(()=>ctx.act(b,'replaceReservation',params,ctx.view(b).clubs[0].id));
  assert.throws(()=>ctx.submit(a,stale,'https://unrelated.example'));
  assert.throws(()=>ctx.submit(a,{...stale,order:{...stale.order,params:{...params,name:'Other',handle:'other'}}}));
  for(const patch of [{ticket:'x'},{previousName:'Other'},{previousHandle:'other'},{expires:h.expires+1},
    {handle:'different'},{name:'Ballerz',handle:'ballerz'},{name:'Club ID Start',handle:'club-id-start'},
    {name:'Cinder Row',handle:'cinder-row'},{ticket:''},{extra:true},{name:'Mixed\nscript'}]){
    assert.throws(()=>replace(patch));
    assert.deepEqual(ctx.view(a).hold,h);
    assert.equal(ctx.office.queue().length,1);
  }
  ctx.office.resolve(h.ticket,'approved','Reviewer approved the pending name');
  assert.throws(()=>ctx.submit(a,stale));
  assert.equal(ctx.view(a).hold.name,h.name);
  assert.equal(ctx.view(a).hold.ticket,null);
});

test('moderation deadlines, rename holds and the five-reservation hourly limit apply across both routes',t=>{
  const {ctx,h,replace}=pending(t);
  ctx.advance(day);
  assert.throws(()=>replace({}));
  assert.equal(ctx.view(a).hold,undefined);
  assert.throws(()=>ctx.office.resolve(h.ticket,'approved','Late approval'));
  for(let i=0;i<4;i++){
    ctx.act(a,'reserve',{name:'Riverbank '+i});
    ctx.act(a,'release',ctx.view(a).hold);
  }
  const review=()=>ctx.act(a,'reserve',{name:'Arsenal FC'});
  review();
  const fields=()=>{
    const {hold:old}=ctx.view(a);
    return {ticket:old.ticket,previousName:old.name,previousHandle:old.handle,expires:old.expires,
      name:'Shore Tram',handle:'shore-tram'};
  };
  assert.throws(()=>ctx.act(a,'replaceReservation',fields()),/Hourly/);
  ctx.advance(3600001);
  ctx.act(a,'replaceReservation',fields());
  ctx.act(a,'confirm',ctx.view(a).hold);
  const [{id}]=ctx.view(a).clubs;
  ctx.act(a,'reserve',{name:'Arsenal FC'},id);
  assert.throws(()=>ctx.act(a,'replaceReservation',fields(),id));
  assert.throws(()=>ctx.act(a,'replaceReservation',fields()));
  assert.equal(ctx.find(a,id).name,'Shore Tram');
  assert.equal(ctx.view(a).hold.club,id);
});
