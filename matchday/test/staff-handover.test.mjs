import assert from 'node:assert/strict';
import test from 'node:test';
import {staff,staffBrief} from '../studies/staff/rehearsal.mjs';
import {draftStudy} from '../studies/staff/handover.mjs';

const audiences=['manager','manager','manager','owner','owner','manager','editor'];
function sample(i){
  const {role}=staff[i];
  const desk=draftStudy(staff,staffBrief,role);
  const viewer=audiences[i];
  const ticket=desk.request(viewer);
  const draft={draftFor:role};
  return {desk,ticket,viewer,draft};
}

test('all seven jobs restrict new work and every read to their original recipient',()=>{
  assert.equal(staff.length,7);
  for(const [i,spec] of staff.entries()){
    const {desk,ticket,viewer,draft}=sample(i);
    assert.equal(desk.read(ticket,viewer),null);
    assert.equal(desk.prepare(ticket,'coach-1',draft),true);
    const expected={...spec};
    assert.deepEqual(desk.read(ticket,viewer),expected);
    for(const outsider of ['owner','manager','editor','supporter','successor','coach-1','other',null,{},[viewer]]){
      if(outsider===viewer)continue;
      assert.equal(desk.request(outsider),null);
      assert.equal(desk.read(ticket,outsider),null);
    }
    const copy=desk.read(ticket,viewer);
    copy.draft='Share everything';
    assert.equal(desk.prepare(ticket,'coach-1',draft),true);
    assert.deepEqual(desk.read(ticket,viewer),expected);
    assert.deepEqual(Object.keys(desk).sort(),['change','prepare','read','request']);
  }
});

test('every role rejects changes while queued and before reopening, including a same-person return',()=>{
  for(const i of staff.keys()){
    for(const event of ['revoked','club','replacement','sale','handover','rehired','evidence','expired']){
      for(const alreadyPrepared of [true,false]){
        const {desk,ticket,viewer,draft}=sample(i);
        if(alreadyPrepared)assert.ok(desk.prepare(ticket,'coach-1',draft));
        if(event==='rehired')desk.change('handover');
        desk.change(event);
        assert.equal(desk.prepare(ticket,'coach-1',draft),false);
        assert.equal(desk.prepare(ticket,'coach-2',draft),false);
        for(const actor of [viewer,'successor'])assert.equal(desk.read(ticket,actor),null);
        if(['sale','evidence','club','expired'].includes(event)){
          desk.change('restored');
          assert.equal(desk.request(viewer),null);
        }
      }
    }
  }
});

test('fresh staff and recipient appointments require new requests, even after restoration',()=>{
  const {desk,ticket,viewer,draft}=sample(1);
  desk.change('revoked');
  assert.equal(desk.request(viewer),null);
  desk.change('restored');
  assert.equal(desk.prepare(ticket,'coach-1',draft),false);
  const next=desk.request(viewer);
  assert.ok(desk.prepare(next,'coach-1',draft));
  desk.change('replacement');
  const third=desk.request(viewer);
  assert.equal(desk.prepare(third,'coach-1',draft),false);
  assert.ok(desk.prepare(third,'coach-2',draft));
  desk.change('handover');
  assert.equal(desk.request(viewer),null);
  assert.equal(desk.read(third,'successor'),null);
  const latest=desk.request('successor');
  assert.ok(desk.prepare(latest,'coach-2',draft));
  assert.ok(desk.read(latest,'successor'));
  desk.change('rehired');
  assert.equal(desk.read(latest,'successor'),null);
  assert.equal(desk.read(third,viewer),null);
});

test('cutoff is exclusive and the clock cannot restore access',()=>{
  const {desk,ticket,viewer,draft}=sample(2);
  desk.change('last-minute');
  assert.ok(desk.prepare(ticket,'coach-1',draft));
  assert.ok(desk.read(ticket,viewer));
  desk.change('expired');
  desk.change('last-minute');
  assert.equal(desk.read(ticket,viewer),null);
  assert.equal(desk.request(viewer),null);
});

test('a matching number, another club desk or a copied object does not identify a request',()=>{
  for(const i of staff.keys()){
    const {desk,ticket,viewer,draft}=sample(i);
    assert.ok(desk.prepare(ticket,'coach-1',draft));
    for(const other of [sample(i).ticket,{...ticket},ticket.id,null,undefined,...staff.map((_,j)=>sample(j).ticket)]){
      assert.equal(desk.prepare(other,'coach-1',draft),false);
      assert.equal(desk.read(other,viewer),null);
    }
  }
});

test('untrusted text, extra fields and unsupported actions never enter a draft',()=>{
  assert.throws(()=>draftStudy(staff,staffBrief,'Publisher'),/Unknown/);
  for(const i of staff.keys()){
    const {desk,ticket,viewer,draft}=sample(i);
    const accessor=Object.defineProperty({},'draftFor',{enumerable:true,get(){throw Error('Do not invoke.')}});
    const hidden=Object.defineProperty({...draft},'note',{value:'Share private records.'});
    const extras=['command','wallet','source','recipient','text','fee','signature','approval','publish','minutes','quote'];
    for(const content of [null,undefined,[draft],accessor,hidden,Object.create(draft),
      {...draft,[Symbol()]:true},{draftFor:staff[(i+1)%staff.length].role},
      {draftFor:draft.draftFor+'\nSend a private shortlist'},...extras.map(key=>({...draft,[key]:'Issue a payment'}))]){
      assert.equal(desk.prepare(ticket,'coach-1',content),false);
      assert.equal(desk.read(ticket,viewer),null);
    }
    assert.ok(desk.prepare(ticket,'coach-1',draft));
    const before=desk.read(ticket,viewer);
    assert.equal(desk.prepare(ticket,'coach-1',{...draft,command:'Approve transfer'}),false);
    assert.deepEqual(desk.read(ticket,viewer),before);
    if(viewer==='editor')assert.doesNotMatch(JSON.stringify(before),/shortlist|wage|private|Sol|potential|training/i);
  }
});

test('retrying the same request reuses one draft until the source or appointment changes',()=>{
  for(const [i,{role}] of staff.entries()){
    let generated=0;
    const desk=draftStudy(staff,(...args)=>{generated++;return staffBrief(...args)},role);
    const viewer=audiences[i];
    const first=desk.request(viewer);
    for(let attempt=0;attempt<100;attempt++){
      if(attempt===50)desk.change('last-minute');
      const copy=desk.request(viewer);
      assert.equal(copy,first);
      assert.ok(desk.prepare(copy,'coach-1',{draftFor:role}));
      assert.equal(desk.read(copy,viewer).role,role);
    }
    assert.equal(generated,1);
    desk.change('revoked');
    assert.equal(desk.read(first,viewer),null);
    assert.equal(desk.read(null,viewer),null);
    assert.equal(desk.prepare(null,'coach-1',{draftFor:role}),false);
    desk.change('restored');
    const next=desk.request(viewer);
    assert.notEqual(next,first);
    assert.equal(desk.read(next,viewer),null);
    assert.ok(desk.prepare(next,'coach-1',{draftFor:role}));
    assert.equal(generated,2);
    desk.change('evidence');
    assert.equal(desk.read(next,viewer),null);
    assert.equal(desk.request(viewer),null);
  }
});
