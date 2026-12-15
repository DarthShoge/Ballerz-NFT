import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {PublicKey} from '@solana/web3.js';
import {assess,cases,plans} from '../test-support/fixture-outcomes.mjs';
import {appearanceSides,leagueAppearanceSides} from '../src/appearance-rewards.js';
import {clubs} from '../src/football.js';
import {clubReports} from '../src/club-reports.js';
import {digest} from '../src/starter-stock.js';
import {standings} from '../src/league.js';
import {recentForm} from '../public/club-form.js';

const fields=Array.from({length:8},(_,i)=>Array.from({length:10},(_,j)=>
  String(new PublicKey(Buffer.from(digest('scenario',i,j),'hex')))));
const outcomes=cases();
const scenario=label=>outcomes.find(r=>r.label===label).state;

test('league points, losses, readiness and each award are independent across the outcome matrix',()=>{
  for(const row of outcomes){
    const {items,rows,final,sides}=assess(row,fields);
    const disrupted=final.kind==='no-contest';
    assert.deepEqual(rows.map(r=>r.points),row.points,row.label);
    assert.deepEqual(rows.map(r=>r.earned),row.bb,row.label);
    assert.deepEqual(final.eligible,row.eligible,row.label);
    assert.deepEqual(rows.map(r=>r.played),disrupted?[0,0]:[1,1]);
    assert.deepEqual(rows.map(r=>r.voids),disrupted?[1,1]:[0,0]);
    assert.deepEqual(rows.map(r=>r.required),disrupted?[15,15]:[16,16]);
    assert.deepEqual(rows.map(r=>r.lost),row.points.map(p=>Number(p===0 && !disrupted)));
    for(const [i,club] of sides.entries()){
      const earned=row.eligible.includes(i);
      assert.equal(rows[i].ready,Number(!disrupted && earned));
      assert.equal(rows[i].gd,final.score?final.score[i]-final.score[1-i]:0);
      const awards=items.filter(e=>e.club===club);
      assert.deepEqual(awards.filter(e=>e.kind==='appearance').map(e=>e.amount),earned?[8000]:[]);
      assert.deepEqual(awards.filter(e=>e.kind==='result').map(e=>e.amount),row.bb[i]>8000?[row.bb[i]-8000]:[]);
    }
  }
});

test('abandoned fixtures preserve real minutes, goals and assists, with no administrative player credit',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const reports=clubReports(db),ids=clubs.map(c=>c.id);
  for(const [i,{state:{result}}] of outcomes.entries()){
    const fixture='test-'+i;
    const record=()=>reports.record(fixture,'league',i,clubs,plans,result,ids);
    if(['forfeit','double-forfeit','no-contest'].includes(result.kind)){
      assert.equal(record(),false);
      assert.throws(()=>reports.get(ids[0],'league',fixture));
    }
    if(!result.playedScore)continue;
    assert.deepEqual(result.playedScore,[2,0]);
    assert.equal(result.playerOfTheMatch,undefined);
    assert.equal(record(),true);
    assert.throws(record);
    for(const [side,club] of ids.entries()){
      const summary=reports.get(club,'league',fixture);
      assert.equal(summary.ruling,result.kind);
      assert.deepEqual(summary.playedScore,side?[0,2]:[2,0]);
      assert.deepEqual(summary.score,side && result.score?[...result.score].reverse():result.score);
      assert.ok(!summary.playerOfTheMatch);
      assert.equal(summary.goals.length,2);
      assert.equal(summary.players.reduce((n,p)=>n+p.goals,0),side?0:2);
      for(const p of summary.players){
        const actual=result.performances[side].find(x=>x.playerId===p.id);
        assert.equal(p.minutes,58);
        assert.equal(p.assists,actual.assists);
        const games=recentForm({form:reports.form(club)},p.id).filter(r=>r.fixture===fixture);
        assert.equal(games.length,1);
        assert.deepEqual(games[0].playedScore,summary.playedScore);
        assert.equal(games[0].minutes,p.minutes);
      }
    }
  }
});

test('unapproved disruption, contradictory rulings, practice, AI and friendlies do not qualify',()=>{
  const ready=scenario('home win'),voided=scenario('verified disruption');
  for(const patch of [{schedule:null},{computerAway:true},{officeClub:'private-friendly'},
    {schedule:{...ready.schedule,competition:'friendly'}},{schedule:{...ready.schedule,neutral:true}},
    {receivedAt:[99,100]},{result:{kind:'double-forfeit',score:null}}])
    assert.throws(()=>appearanceSides({...ready,...patch}));
  assert.throws(()=>appearanceSides(voided));
  assert.throws(()=>leagueAppearanceSides(voided,''));
  assert.throws(()=>leagueAppearanceSides({...voided,schedule:{deadlineAt:100}},'incident'));
  assert.throws(()=>leagueAppearanceSides(ready,'incident'));
  assert.deepEqual(leagueAppearanceSides({...voided,receivedAt:[100,null]},'incident'),[]);
  const disputed=scenario('injuries');
  const historic={...disputed.result,engineVersion:13,stoppage:undefined};
  assert.deepEqual(appearanceSides({...disputed,result:historic}),[0,1]);
  for(const patch of [{kind:undefined},{score:[3,0],playedScore:[4,0]},{score:[1,1]},{abandonmentEligible:[true,false]},
    {playedScore:null},{playerOfTheMatch:{side:1}},{score:[3,0]},{stoppage:undefined},
    {stoppage:[{active:6,dismissed:1},disputed.result.stoppage[1]]},
    {stoppage:[{active:6,dismissed:0},{active:11,dismissed:1}]},
    {kind:'double-abandonment',score:null}])
    assert.throws(()=>appearanceSides({...disputed,result:{...disputed.result,...patch}}));
  const homeForfeit=scenario('home forfeit');
  assert.throws(()=>appearanceSides({...homeForfeit,result:{kind:'forfeit',score:[3,0]}}));
  const league=final=>standings(['a','b'],[{id:'game',sides:['a','b'],final}]);
  assert.throws(()=>league({kind:'forfeit',score:[1,0],eligible:[0]}));
  assert.throws(()=>league({kind:'forfeit',score:[0,3],eligible:[0]}));
  assert.throws(()=>league({kind:'double-forfeit',score:null,eligible:[0]}));
});
