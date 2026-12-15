import assert from 'node:assert/strict';

const sum=(rows,key)=>rows.reduce((total,p)=>total+p[key],0);

export function reconcile(report){
  const {actions,events,timeline,performances,stats,durationSeconds}=report;
  const played=report.playedScore??report.score;
  const shots=actions.filter(a=>a.type==='shot');
  const shotKey=e=>[e.side,e.playerId,e.second,e.possession,e.outcome??e.type,e.location];
  assert.deepEqual(shots.map(shotKey),events.map(shotKey));
  assert.ok(actions.every((a,i)=>!i || a.second>=actions[i-1].second));
  for(const [i,side] of ['home','away'].entries()){
    const team=performances[i],attempts=events.filter(e=>e.side===side);
    const changes=timeline.filter(e=>e.side===side);
    const subs=changes.filter(e=>e.type==='substitution');
    const count=type=>changes.filter(e=>e.type===type).length;
    assert.equal(team.length,11+subs.length);
    assert.equal(new Set(team.map(p=>p.playerId)).size,team.length);
    assert.equal(stats.substitutions[i],subs.length);
    assert.equal(stats.redCards[i],count('red-card'));
    assert.equal(stats.yellowCards[i],count('yellow-card'));
    assert.equal(played[i],attempts.filter(e=>e.type==='goal').length);
    assert.equal(stats.shots[i],attempts.length);
    assert.equal(stats.xg[i],Number(sum(attempts,'xg').toFixed(3)));
    assert.equal(stats.saves[1-i],attempts.filter(e=>e.type==='save').length);
    assert.equal(sum(team,'goals'),played[i]);
    assert.equal(sum(team,'assists'),attempts.filter(e=>e.assistId).length);
    for(const key of ['shots','onTarget','passes','completedPasses','saves','fouls','challengesWon'])
      assert.equal(sum(team,key),stats[key][i],side+' '+key);
    for(const p of team){
      const entry=subs.find(e=>e.playerId===p.playerId)?.second??0;
      const exit=changes.find(e=>e.outgoingId===p.playerId ||
        (e.playerId===p.playerId && ['injury','red-card'].includes(e.type)))?.second??durationSeconds;
      const playedMs=Math.round(exit*1000)-Math.round(entry*1000);
      assert.equal(p.minutes,Math.round(playedMs/60000),JSON.stringify({player:p.playerId,entry,exit,playedMs,minutes:p.minutes}));
      const own=attempts.filter(e=>e.playerId===p.playerId);
      assert.equal(p.goals,own.filter(e=>e.type==='goal').length);
      assert.equal(p.shots,own.length);
      assert.equal(p.onTarget,own.filter(e=>['goal','save'].includes(e.type)).length);
      assert.equal(p.xg,Number(sum(own,'xg').toFixed(3)));
      assert.equal(p.assists,attempts.filter(e=>e.assistId===p.playerId).length);
    }
  }
}
