import test from 'node:test';
import assert from 'node:assert/strict';
import { capacityPlan,roleOptions } from '../public/role-capacity.js';
import { formations } from '../src/match-formations.js';
const shape=formations['4-4-2'];
const player=(id,role='regular',start=1,positions=['GK'])=>({id,role,start,positions});

test('malformed role or position values are rejected before assigning minutes or training',()=>{
  assert.throws(()=>capacityPlan([player('a',['development'])],shape),/Choose a player/);
  assert.throws(()=>capacityPlan([player('a','regular',1,Array(1))],shape),/Choose a player/);
});

test('six standard fixtures admit one regular and one rotation keeper, but cannot promise 720 minutes',()=>{
  assert.deepEqual(capacityPlan([player('a'),player('b')],shape).minutes,{required:720,assigned:540,tight:false});
  assert.deepEqual(capacityPlan([player('a'),player('b','rotation')],shape).minutes,{required:540,assigned:540,tight:true});
  assert.equal(capacityPlan([player('a')],shape).minutes.tight,false);
  assert.equal(capacityPlan([player('a'),player('b','regular',2)],shape).minutes.assigned,630);
  assert.equal(capacityPlan([player('a'),player('b','regular',3)],shape).minutes.assigned,720);
});

test('flexible coverage can move to another line, without counting the same player or position twice',()=>{
  const forwards=Array.from({length:3},(_,i)=>player('forward'+i,'regular',1,['FW']));
  const hybrid=player('hybrid','regular',1,['FW','MF']);
  assert.equal(capacityPlan([hybrid,...forwards],shape).minutes.assigned,1440);
  assert.equal(capacityPlan([...forwards,{...hybrid,positions:['FW']}],shape).minutes.assigned,1080);
  assert.throws(()=>capacityPlan([hybrid,{...hybrid,positions:['DF'],start:6}],shape),/already/);
  assert.equal(capacityPlan([hybrid,{...hybrid,start:7}],shape).minutes.assigned,720);
  assert.throws(()=>capacityPlan([player('a','development'),player('a','rotation',8)],shape),/switching/);
});

test('development needs four distinct weeks and uses the six shared weekly slots',()=>{
  const rows=Array.from({length:10},(_,i)=>player('p'+i,'development'));
  assert.deepEqual(capacityPlan(rows.slice(0,9),shape).training,{required:36,assigned:36,tight:true});
  assert.deepEqual(capacityPlan(rows,shape).training,{required:40,assigned:36,tight:false});
  rows[9].start=5;
  const result=capacityPlan([...rows,player('keeper')],shape);
  assert.equal(result.training.assigned,40);assert.equal(result.minutes.assigned,360);
  assert.throws(()=>capacityPlan([player('a','development',0)],shape),/starting period/);
  assert.throws(()=>capacityPlan([player('a','rotation',1,['FW','FW'])],shape),/position/);
});

test('two free positions in the same match still give a versatile player at most 90 minutes',()=>{
  const midfield=Array.from({length:7},(_,i)=>player('mf'+i,'regular',1,['MF']));
  const previous=[...midfield,player('mf7','rotation',1,['MF']),player('fw1','regular',1,['FW']),player('fw2','rotation',1,['FW'])];
  const singleForward=formations['4-2-3-1'];
  assert.equal(capacityPlan(previous,singleForward).minutes.assigned,3240);
  // Fixtures 1–6 are fully promised on both lines. Only fixtures 7 and 8
  // add playing time for the prospective regular with a 3–8 review window.
  const result=capacityPlan([...previous,player('utility','regular',3,['MF','FW'])],singleForward);
  assert.deepEqual(result.minutes,{required:3600,assigned:3420,tight:false});
});

test('visible same-position peers and age determine development eligibility; hidden potential has no effect',()=>{
  const make=(id,value)=>({id,position:'GK',attributes:{handling:value,reflexes:value,oneOnOnes:value}});
  const squad=[make('starter',17),make('middle',14),make('backup',11)];
  assert.deepEqual(roleOptions(squad[0],squad,18).roles,['regular','rotation']);
  assert.ok(roleOptions(squad[2],squad,30).roles.includes('development'));
  assert.ok(roleOptions(squad[1],squad,21).roles.includes('development'));
  assert.ok(!roleOptions(squad[1],squad,22).roles.includes('development'));
  assert.deepEqual(roleOptions({...squad[1],potential:1000},squad,22),roleOptions(squad[1],squad,22));
});
