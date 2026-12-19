import test from 'node:test';
import assert from 'node:assert/strict';
import {forJob} from '../public/cover-options.js';

const p=(id,finishing,offBall,other={})=>({
  id,name:id,position:'FW',profile:'Poacher',wage:1000,recruitmentBB:0,
  ceiling:888,draftAttributes:{finishing:9,offBall:9},attributes:{finishing,offBall},...other
});
const club=()=>({id:'club',role:'manager',form:[{kind:'friendly',players:[{id:'a',minutes:85}]},
  ...Array.from({length:6},()=>({kind:'division',players:[{id:'a',minutes:41}]}))],
  squad:{active:true,recruitment:{season:'coast'},rolePlan:{xi:['b']},players:[
    p('b',10,15),p('a',15,18,{grantClaimBB:300000,recruitmentBB:300000}),
    p('c',20,20,{unavailable:'On loan'}),p('e',20,20,{position:'MF'}),p('d',12,null)
  ]}});
const list=c=>forJob(c,'FW','Poacher');
test('cover uses current skills, prioritises availability and counts only five previous league games',()=>{
  const c=club(),before=structuredClone(c);
  const players=list(c);
  assert.deepEqual(players.map(p=>p.id),['a','b','d','c']);
  const [a,b,d]=players;
  assert.equal(a.starter,false);
  assert.equal(b.starter,true);
  assert.deepEqual(a.skills,[{name:'Finishing',score:75},{name:'Off ball',score:90}]);
  assert.equal(a.cost,300000);
  assert.equal(a.claim,300000);
  assert.equal(a.minutes,205);
  assert.equal(b.minutes,null);
  assert.equal(d.sum,null);
  assert.ok(!JSON.stringify(players).includes('888'));
  assert.deepEqual(c,before);
});
test('cover requires the current active Coast squad, a club role and a matching speciality',()=>{
  const c=club();
  for(const other of [null,{...c,role:'supporter'},{...c,frozen:true},
    {...c,squad:{...c.squad,active:false}},{...c,squad:{...c.squad,recruitment:{pending:true}}}]){
    assert.deepEqual(list(other),[]);
  }
  assert.deepEqual(forJob(c,'FW','Shot stopper'),[]);
  assert.deepEqual(forJob(c,'__proto__','Poacher'),[]);
  c.squad.rolePlan=null;
  assert.equal(list({...c,role:'owner'})[0].starter,undefined);
});
