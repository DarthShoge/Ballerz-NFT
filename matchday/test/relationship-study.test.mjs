import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {assessSeason,evolving,meetings,pairStudy,promiseStudy,talkStudy} from '../studies/relationships/scenarios.mjs';
import {renewalOutcome} from '../src/role-policy.js';
import {reviewPromise} from '../public/promise-review.js';

const initial={player:'sol',season:1,traits:{temperament:60,naturalLoyalty:80,adaptability:40,
  ambition:99,professionalism:62,leadership:2,pressureHandling:54,consistency:39}};
const signal=(i,trait='professionalism',direction=1)=>({
  player:'sol',season:2,fixture:'league-'+i,verified:true,trait,direction,
  club:i<4?'first':'second',onLoan:i>=7
});
const series=(n,trait,sign)=>Array.from({length:n},(_,i)=>signal(i,trait,sign));
const complaint=(player,at,topic='minutes')=>({club:'vale',player,at,topic,verified:true});
const played=(n,minutes,score=[0,3])=>Array.from({length:n},()=>({kind:'played',minutes,score}));

test('export needs exactly one explicit audience and never falls back to private data',()=>{
  const build=fileURLToPath(new URL('../studies/relationships/build.mjs',import.meta.url));
  const run=(...args)=>spawnSync(process.execPath,[build,...args],{encoding:'utf8'});
  for(const args of [[],['--publc'],['--private','--public'],['--public','--private'],['--public','extra']]){
    const attempt=run(...args);
    assert.equal(attempt.status,2);
    assert.equal(attempt.stdout,'');
  }
  const privateFile=run('--private'),publicFile=run('--public');
  assert.equal(privateFile.status,0);
  assert.equal(publicFile.status,0);
  assert.match(privateFile.stdout,/Sol Vale/);
  assert.match(publicFile.stdout,/Club update/);
  assert.doesNotMatch(publicFile.stdout,/Sol Vale|Reed|captain|Ben Cole|confidential|Debut|Kim/i);
});

test('an assessment follows the player through sale and loan, bounds changes and cannot repeat',()=>{
  const evidence=[...series(12),...series(12,'pressureHandling',-1),...series(12,'leadership',-1),
    ...series(12,'ambition'),...series(2,'consistency')];
  const next=assessSeason(initial,2,evidence);
  assert.deepEqual(next.traits,{...initial.traits,professionalism:64,leadership:1,ambition:100,pressureHandling:52});
  assert.deepEqual(assessSeason(next,2,evidence),next);
  assert.deepEqual(assessSeason(initial,2,[...evidence,...evidence].reverse()),next);
  assert.equal(initial.traits.professionalism,62);
  assert.deepEqual(assessSeason(next,3,evidence).traits,next.traits);
  assert.throws(()=>assessSeason(initial,3,evidence));
  assert.throws(()=>assessSeason(next,1,[]));
});

test('fixed traits, conflicting evidence, stale records and invented inputs cannot buy a change',()=>{
  for (const key of ['temperament','adaptability','naturalLoyalty','__proto__','price']) {
    assert.throws(()=>assessSeason(initial,2,series(10,key)));
  }
  assert.throws(()=>assessSeason(initial,2,[signal(1),signal(1,'professionalism',-1)]));
  for (const change of [{verified:false},{verified:'yes'},{season:1},{player:'leo'}]) {
    assert.deepEqual(assessSeason(initial,2,series(10).map(e=>({...e,...change}))).traits,initial.traits);
  }
  for(const minimum of [2,3,4]) {
    const changes=[1,2,3,4,5,6,7,8].map(n=>
      assessSeason(initial,2,series(n),minimum).traits.professionalism-initial.traits.professionalism);
    assert.deepEqual(changes,minimum===2?[0,1,1,2,2,2,2,2]:
      minimum===3?[0,0,1,1,1,2,2,2]:[0,0,0,1,1,1,1,2]);
  }
  for (const key of evolving) for (const sign of [1,-1]) for (const minimum of [2,3,4]) {
    for(let n=0;n<=18;n++) {
      const value=assessSeason(initial,2,series(n,key,sign),minimum).traits[key];
      assert.ok(value>=1 && value<=100 && Math.abs(value-initial.traits[key])<=2);
      if(n<minimum) assert.equal(value,initial.traits[key]);
    }
  }
  assert.deepEqual(assessSeason(initial,2,[...series(4),signal(5,'professionalism',-1),
    signal(6,'professionalism',-1)]).traits,initial.traits);
});

test('two distinct players, same topic and club, inclusive six-fixture window and one meeting per episode',()=>{
  const first=complaint('sol',1),second=complaint('kit',6);
  const check=rows=>meetings('vale','minutes',18,rows);
  for(const other of [first,complaint('sol',5),complaint('kit',7),complaint('kit',3,'workload'),
    {...second,verified:false},{...second,club:'away'}]) assert.deepEqual(check([first,other]),[]);
  const output=check([second,first,first,second,complaint('ari',7)]);
  assert.deepEqual(output,[{topic:'minutes',at:6}]);
  assert.deepEqual(meetings('vale','minutes',5,[first,second]),[]);
  assert.deepEqual(check([first,second,complaint('ari',14),complaint('sol',15)]),
    [{topic:'minutes',at:6},{topic:'minutes',at:15}]);
  assert.throws(()=>check([first,complaint('kit',-1)]));
});

test('victory, loss, manager changes and repeated loan moves cannot replace eligible appearances',()=>{
  const six=played(6,29);
  const one=promiseStudy('rotation',six);
  assert.equal(one.stage,'Remedy window');
  assert.deepEqual(one,promiseStudy('rotation',played(6,29,[3,0])));
  const cycle=played(6,0).map((p,i)=>({...p,club:i%2?'affiliate':'parent',manager:'sam',talk:'encourage'}));
  const two=promiseStudy('rotation',[...six,...cycle],{connected:true});
  assert.equal(two.stage,'Refusal possible at expiry');
  assert.equal(two.immediateClaim,false);
  assert.equal(promiseStudy('rotation',[...six,...cycle]).immediateClaim,true);
  assert.equal(promiseStudy('rotation',[...six,...played(6,30)]).misses,0);
  assert.equal(promiseStudy('regular',played(6,59)).misses,1);
  assert.equal(promiseStudy('regular',played(6,60)).misses,0);
  assert.equal(promiseStudy('rotation',[...six,...cycle],{noticeHours:71}).stage,'Insufficient notice');
  const hour=3600000,expiry=100*hour,notice={at:28*hour,misses:2,completed:2};
  const progress=reviewPromise('rotation',[...six,...cycle]);
  assert.throws(()=>renewalOutcome(progress,notice,expiry,expiry-1),/72-hour/);
  assert.throws(()=>renewalOutcome(progress,{...notice,at:notice.at+1},expiry,expiry),/72-hour/);
  assert.throws(()=>renewalOutcome({...progress,pending:true},notice,expiry,expiry),/pending/);
  assert.equal(renewalOutcome(reviewPromise('rotation',[...six,...cycle,...played(6,30)]),notice,expiry,expiry),'eligible');
});

test('a reunion carries a dated milestone without exposing a former club conversation',()=>{
  assert.deepEqual(pairStudy('leo','kim'),{trust:'Positive',reason:'Debut · Season 1 · Week 8'});
  assert.deepEqual(pairStudy('leo','sam'),{trust:'Neutral',reason:'No shared history'});
  assert.equal(pairStudy('sol','kim').reason,'Fulfilled promise · Season 2 · Week 17');
});

test('reconnect, revocation, skipping and handover preserve the original talk without clock commands',()=>{
  const room=talkStudy();
  assert.throws(()=>room.speak('assistant','before','encourage'));
  room.delegate(true);
  const message=room.speak('assistant','before','encourage');
  assert.equal(new Set(message.reactions).size,4);
  assert.equal(message,room.speak('assistant','before','encourage'));
  assert.throws(()=>message.reactions.push('extra'));
  assert.throws(()=>room.speak('assistant','before','challenge'));
  room.delegate(false);
  assert.throws(()=>room.speak('assistant','before','encourage'));
  assert.throws(()=>room.speak('assistant','interval','encourage'));
  room.delegate(true);
  room.handover();
  for (const actor of ['kim','assistant','press']) assert.throws(()=>room.speak(actor,'interval','skip'));
  for (const choice of ['publish','__proto__','withdraw']) assert.throws(()=>room.speak('sam','interval',choice));
  assert.equal(room.count(),1);
  assert.deepEqual(room.speak('sam','interval','skip').reactions,Array(4).fill('No talk'));
  assert.deepEqual(Object.keys(room.speak('sam','after','challenge')),['actor','phase','choice','reactions']);
  assert.equal(room.count(),3);
});
