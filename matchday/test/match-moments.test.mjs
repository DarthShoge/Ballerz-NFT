import test from 'node:test';
import assert from 'node:assert/strict';
import {compactSummary,moments,windows} from '../public/match-moments.js';
import {releaseLive,releaseResult,releasedPlans} from '../src/fixture-release.js';

const shot=(second,side='home',sequence,type='goal')=>({second,side,sequence,minute:Math.ceil(second/60),type});
test('the two managers receive the same scores and replay timings, each with only their own tactical detail',()=>{
  const home={...shot(90,'home',1,'tactics'),text:'Home secret'};
  const away={...shot(120,'away',2,'tactics'),text:'Away secret'};
  const result={timeline:[home,away],durationSeconds:210,events:[shot(150,'home',3)]};
  const plans=[home,away].map(({text})=>({formation:'4-4-2',xi:['a'],tactic:'press',playerInstructions:{a:text}}));
  const original=structuredClone({plans,result});
  for(const side of [0,1]){
    const [self,rival]=side?[away,home]:[home,away];
    const released=releaseResult(result,side);
    const live={teams:[home,away].map(({text})=>({formation:'4-4-2',private:text,players:[{name:'Name',instructions:text}],
      bench:[{id:'sub',private:text}]})),incidents:result.timeline,frames:result.timeline.map(({side,text})=>({commentary:{side,text}}))};
    const view=releaseLive(live,side,result);
    assert.equal(view.teams[side].private,self.text);
    assert.equal(JSON.stringify(view).includes(rival.text),false);
    assert.equal(JSON.stringify(released).includes(rival.text),false);
    assert.equal(releasedPlans({plans},side)[1-side],null);
    assert.deepEqual(releasedPlans({plans,result},side)[1-side],{formation:'4-4-2',xi:['a']});
    const replay=moments({...released,side});
    assert.equal(replay[side].event.text,self.text);
    assert.equal(replay[1-side].event.text,'Tactical change.');
    assert.deepEqual(replay.at(-1).score,[1,0]);
    assert.equal(replay[1-side].counts.after[0],1);
  }
  assert.deepEqual(releaseResult(result,0).result,releaseResult(result,1).result);
  assert.deepEqual({plans,result},original);
});
test('only released completed events are jump targets and never change the recorded result or the award',()=>{
  const change={...shot(100,'away',2,'substitution'),playerId:'a',outgoingId:'b'};
  const request={after:0,second:85,incomingId:'a',outgoingId:'b'};
  const result={durationSeconds:190,timeline:[change],events:[shot(100,'home',3),shot(50,'away',1),shot(191),shot(-4),shot(14,'invalid')],
    score:[1,1],playerOfTheMatch:{playerId:'b'}};
  const model={result,subRequests:[request],side:1};
  const copy=structuredClone(model);
  assert.deepEqual(moments({...model,live:{}}),[]);
  assert.deepEqual(moments({...model,result:null}),[]);
  assert.deepEqual(moments({...model,result:{kind:'forfeit'}}),[]);
  for(let i=0;i<3;i++){
    const rows=moments(model);
    assert.deepEqual(rows.map(r=>r.score),[[0,1],[0,1],[1,1]]);
    assert.deepEqual(rows[1].request,request);
    assert.deepEqual(rows[1].counts,{seconds:90,before:[0,1],after:[1,0]});
    assert.equal(moments({...model,side:0})[1].request,undefined);
    assert.equal(moments({...model,subRequests:[{...request,second:110}]})[1].request,undefined);
  }
  assert.deepEqual(model,copy);
});
test('cancelled requests do not imply time played or produce a comparison',()=>{
  const cancelled=shot(100,'home',1,'substitution-cancelled');
  const applied={...shot(105,'home',2,'substitution'),playerId:'a',outgoingId:'b'};
  const subRequests=[{second:80,after:0,incomingId:'a',outgoingId:'b'},{second:102,after:1,incomingId:'a',outgoingId:'b'}];
  const [first,second]=moments({result:{timeline:[cancelled,applied],events:[],durationSeconds:114},side:0,subRequests});
  assert.deepEqual(first.request,subRequests[0]);
  assert.deepEqual(second.request,subRequests[1]);
  assert.equal(first.counts,null);
  assert.equal(second.counts,null);
});
test('equal shot windows respect sequence, discard ambiguous ties and never extend past ten minutes',()=>{
  const change=shot(900,'away',8,'tactics');
  const shots=[shot(299),shot(300),shot(900,'away',7),shot(900),shot(901,'away'),shot(1501)];
  assert.deepEqual(windows(change,shots,1800),{seconds:600,before:[1,1],after:[0,1]});
  assert.equal(windows(change,shots,930),null);
});
test('compact text reads the current formation and released event only',()=>{
  const model={live:{teams:[{formation:'4-4-2',defensiveFormation:'same',pendingSubstitution:{}},
    {pendingSubstitution:{incomingId:'secret'}}],shots:[],incidents:[]},side:0,clubs:[{},{}]};
  const summary=compactSummary(model).join(' ');
  assert.match(summary,/4-4-2 defending/);
  assert.match(summary,/waiting for the next stoppage/);
  assert.doesNotMatch(summary,/secret/);
  model.live.shots.push({...shot(180),text:'A goal.'});
  assert.match(compactSummary(model).join(' '),/3′ .*A goal/);
});
