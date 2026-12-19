import assert from 'node:assert/strict';
import test from 'node:test';
import {clubForm,optionsFor} from '../public/coast-form.js';
import {tactics} from '../src/match-tactics.js';

const team={id:'beacon',name:'Beacon Vale',style:'wing'};
const base={recruitment:true,teams:[team],completed:2,club:{name:'Cliff'},
  table:[{club:'beacon',points:3,played:2,gf:3,gd:2},{club:'manager',points:0,played:2,gf:1,gd:-2}],
  games:[{sides:['manager','beacon'],round:1,final:{score:[1,3]}},
    {sides:['beacon','manager'],round:2,final:{score:null}},{sides:['beacon','manager'],round:3,final:{score:[7,2]}}]};
test('reports follow the selected side, venue, and last completed round only',()=>{
  const report=clubForm(base,'beacon');
  assert.equal(report.for,3);
  assert.equal(report.against,1);
  assert.deepEqual(report.form.map(f=>f.line),['Cliff (A) · 3–1','Cliff (H) · Abandoned']);
  assert.deepEqual(report.form.map(f=>f.result),['W','–']);
  assert.equal(report.lastMeeting.round,2);
  assert.equal(report.games[2].result,null);
  assert.doesNotMatch(JSON.stringify(report),/7–2/);
  assert.equal(clubForm(base,'manager').games[0].line,'Beacon Vale (H) · 1–3');
  assert.equal(clubForm(base,'stale'),null);
  assert.equal(clubForm({...base,recruitment:false},'manager'),null);
  assert.equal(clubForm({...base,completed:0},'beacon').form.length,0);
});
test('all nine public tendencies correspond to the tactical catalogue',()=>{
  for(const style of ['press','balanced','counter','possession','gegenpress','tiki','vertical','wing','direct']){
    const report=clubForm({...base,teams:[{...team,style}]},team.id);
    assert.equal(report.scouting.style,tactics[style].label);
    assert.equal(report.scouting.keys.length,2);
  }
});
test('selection suggestions use only available registered players, two visible skills and no hidden fields',()=>{
  const scouting=clubForm(base,team.id).scouting;
  const players=Array.from({length:7},(_,i)=>({id:String(i),position:'DF',name:'Defender '+i,profile:'Stopper',
    draftAttributes:{},attributes:{aerial:8+i,positioning:10},ceiling:1000-i}));
  players[6].unavailable='injury';
  players[5].cover=true;
  players[4].position='MF';
  players[3].attributes.positioning=null;
  const club={role:'owner',squad:{players,rolePlan:{xi:['1']},recruitment:{season:'world'}}};
  const brief=optionsFor(club,scouting);
  assert.deepEqual(brief.map(p=>[p.id,p.starter]),[['1',true],['2',false]]);
  assert.deepEqual(brief[1].readings.map(r=>r.value),[50,50]);
  assert.ok(!JSON.stringify(brief).includes('ceiling'));
  assert.deepEqual(optionsFor({...club,role:'coach'},scouting),[]);
  assert.deepEqual(optionsFor({...club,frozen:true},scouting),[]);
  assert.equal(players[0].id,'0');
});
