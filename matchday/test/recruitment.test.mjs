import assert from 'node:assert/strict';
import test from 'node:test';
import {clubTime} from '../public/club-time.js';
import {comparison,progressFor,recruitmentStep} from '../public/recruitment.js';

const player={id:'1',name:'Terry',fee:100,wage:5};
const option={fee:200,wage:15};
const quote={fee:1000,wage:100};
const draw={eligibility:'eligible',available:1100,ready:true,closes:100,approvalUntil:200};
const step=(patch,now=100,owner=true)=>recruitmentStep({quote,draw:{...draw,...patch}},now,owner);

test('club clocks identify both sides of the autumn clock change and respect the viewer locale',()=>{
  const first=Date.UTC(2026,9,25,0,30,19),second=first+3600000;
  const london=clubTime('en-GB','Europe/London');
  assert.match(london(first),/01:30:19/);
  assert.match(london(second),/01:30:19/);
  assert.notEqual(london(first),london(second));
  assert.notEqual(clubTime('en-US','UTC')(first),clubTime('en-GB','UTC')(first));
  assert.equal(london(undefined),'Time pending');
});

test('a comparison includes fees and wages for the full squad and only server terms carry a signing hash',()=>{
  assert.deepEqual(comparison(quote,player,option),{fee:1100,wage:110,total:1210,delta:110,hash:undefined});
  const terms={'1':{fee:1200,wage:100,hash:'signed'}};
  assert.deepEqual(comparison(quote,player,{...option,terms}),{fee:1200,wage:100,total:1300,delta:200,hash:'signed'});
});

test('recruitment distinguishes preview, closed, blocked, read-only, pending and registered orders',()=>{
  assert.equal(recruitmentStep({},1,true).action,undefined);
  assert.equal(step({},99).action,'compare');
  assert.equal(step({}).action,undefined);
  assert.equal(step({published:100}).action,'approve');
  for(const patch of [{eligibility:'banned'},{eligibility:'awaiting reconciliation'},
    {fundedFixture:true},{approved:true},{available:1099},{ready:false},{bought:true}])
    assert.equal(step({published:100,...patch}).action,undefined);
  assert.equal(step({published:100},100,false).action,undefined);
  assert.equal(step({published:100},200).action,undefined);
  const transfer={published:100,approved:true,recheck:true};
  assert.equal(step(transfer,201).action,'recheck');
  assert.equal(step(transfer,201,false).action,undefined);
  assert.equal(step({...transfer,eligibility:'banned'}).action,undefined);
  assert.deepEqual(progressFor({offer:[player],draw:{settlement:[{player:'other',title:true,wage:true},
    {player:'1',title:true,wage:false}]}}),[{name:'Terry',title:true,wage:false}]);
});
