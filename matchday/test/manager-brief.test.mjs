import test from 'node:test';
import assert from 'node:assert/strict';
import {briefing,deadlines,visitScope} from '../public/manager-brief.js';
import {localTime} from '../public/club-time.js';

const club={id:'old',name:'Cliff',role:'owner',squad:{active:true,sheet:{deadline:400,opponent:'Cove'},
  rolePlan:{formation:'4-3-3',savedAt:40}},form:[{fixture:'actual',kind:'friendly',at:101,opponent:'Rovers',score:[2,0]}]};
const data={now:130,epoch:0,wallet:'wallet',clubs:[club],notices:[{at:90,body:'Older message'}]};

test('briefing uses current report evidence, fresh events and authorization',()=>{
  const work={report:[{createdAt:115}]};
  const events=briefing(data,club,100,work);
  assert.deepEqual(events.updates.map(u=>u.label),['Friendly · 2–0 vs Rovers','New training report']);
  assert.equal(events.updates[0].href,'/matches.html#club=old&kind=friendly&fixture=actual');
  assert.equal(events.deadlines[0].label,'Cove · Team sheet locks '+localTime(400));
  assert.deepEqual(briefing(data,club,null,work).updates,[]);
  assert.deepEqual(briefing(data,club,115,work).updates,[]);
  for(const disabled of [{...club,frozen:true},{...club,role:'spectator'},null]){
    const state=briefing(data,disabled,100,work);
    assert.equal(state.result,undefined);
    assert.deepEqual(state.updates,[]);
    assert.deepEqual(state.deadlines,[]);
  }
});
test('a hold, recovery, wage ban, invitation and deadline remain visible independently of read marks',()=>{
  const managed={...club,cash:{arrears:123},friendlies:[{incoming:true,name:'Cove',expires:417},{incoming:true,name:'Past',expires:399}],
    squad:{...club.squad,planStale:true}};
  const office={...data,now:400,clubs:[managed,{name:'Gate',id:'new',pending:{target:true,due:410}}],
    hold:{ticket:'case',handle:'cliff',club:club.id,expires:810}};
  const lines=deadlines(office,managed);
  assert.deepEqual(lines.map(d=>d.at),[810,410,400,undefined,417]);
  assert.equal(lines[0].href,'/club.html#rename-old');
  assert.equal(lines[1].href,'/club.html#club-new');
  assert.match(lines[2].label,/locked$/);
  assert.match(lines[3].label,/Unpaid wages/);
  assert.match(briefing(office,managed,400).deadlines.at(-1).label,/Squad changed/);
});
test('return and read markers stay isolated between club, appointment, wallet, role and season',async()=>{
  const scope=await visitScope(data,club,'one');
  assert.match(scope,/^[a-f0-9]{64}$/);
  assert.equal(await visitScope({...data,now:1001},club,'one'),scope);
  const ids=await Promise.all([visitScope(data,{...club,id:'other'},'one'),visitScope(data,{...club,role:'manager'},'one'),
    visitScope({...data,epoch:1},club,'one'),visitScope({...data,wallet:'other'},club,'one'),
    visitScope(data,club,'two'),visitScope(data,null,'one')]);
  assert.equal(new Set(ids.concat(scope)).size,7);
});
