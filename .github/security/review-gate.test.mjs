import test from 'node:test';
import assert from 'node:assert/strict';
import {decision,refresh,context} from './review-gate.mjs';
import {readFileSync} from 'node:fs';

test('main requires the Actions-published review and a CodeQL result',()=>{
  const rule=JSON.parse(readFileSync(new URL('./main-ruleset.json',import.meta.url)));
  assert.deepEqual(rule.conditions.ref_name,{include:['refs/heads/main'],exclude:[]});
  assert.equal(rule.enforcement,'active');assert.deepEqual(rule.bypass_actors,[]);
  const params=t=>rule.rules.find(r=>r.type===t).parameters;
  assert.deepEqual(params('required_status_checks').required_status_checks,[{context,integration_id:15368}]);
  assert.deepEqual(params('code_scanning').code_scanning_tools,[{tool:'CodeQL',security_alerts_threshold:'medium_or_higher',alerts_threshold:'errors'}]);
});

const sha='a'.repeat(40),repo='club/game',actor='maintainer';
const record=(id,v='PASS',who=actor,s=sha)=>({user:{type:'User',login:who},id,created_at:'t',updated_at:'t',
  body:'Security review: '+v+' '+s+'\nScope: authority\nEvidence: signature regression\nFindings: resolved'});
const check=(...rows)=>decision(rows,sha,x=>x===actor,()=>true);
test('current commit, maintainer, evidence and an unedited human record are required',()=>{
  const ok=record(1);
  assert.equal(check(ok).state,'success');
  for (const row of [record(1,'PASS','visitor'),record(1,'PASS',actor,'b'.repeat(40)),{...ok,updated_at:'later'},
    {...ok,user:{login:actor,type:'Bot'}},{...ok,body:ok.body.split('\n').slice(0,2).join('\n')}])
    assert.equal(check(row).state,'pending');
  assert.equal(decision([ok],sha,()=>true,()=>false).state,'pending');
  assert.equal(check(ok,record(2,'BLOCK')).state,'failure');
  assert.equal(check(ok,record(2,'BLOCK'),record(3)).id,3);
});
test('trusted publisher reads the live head, paginates decisions and sends a status only for that SHA',()=>{
  const writes=[],event={issue:{number:8,pull_request:{}}},pr={head:{sha},state:'open',base:{ref:'main',repo:{full_name:repo}}};
  function github(method,path,body) {
    if (method==='POST') {assert.equal(path,'/statuses/'+sha);writes.push(body);return {};}
    if (path==='/pulls/8') return pr;
    if (path==='/collaborators/maintainer/permission') return {permission:'write',role_name:'maintain'};
    if (path.endsWith('page=1')) return Array.from({length:100},(_,i)=>record(i,'PASS','unknown','b'.repeat(40)));
    if (path.endsWith('page=2')) return [record(101)];
    throw Error(path);
  }
  const args={event,repo,github,runUrl:'https://example.org/run',unedited:()=>true};
  refresh(args);
  assert.deepEqual(writes.map(x=>x.state),['pending','success']);assert.equal(writes[1].context,context);
  assert.equal(writes[1].target_url,'https://github.com/club/game/pull/8#issuecomment-101');
  writes.length=0;pr.base.ref='other';refresh(args);assert.deepEqual(writes,[]);
  pr.base.ref='main';assert.throws(()=>refresh({...args,unedited:()=>{throw Error('API unavailable');}}));
  assert.deepEqual(writes.map(w=>w.state),['pending']);
});
