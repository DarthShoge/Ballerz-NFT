import test from 'node:test';
import assert from 'node:assert/strict';
import {stages,suggestedDay} from '../public/manager-week.js';

function week(completed){
  return {club:{id:'club'},ready:true,completed,calendar:Array.from({length:18},(_,i)=>({
    round:i+1,opponentId:i%9,line:'League game '+(i+1),
    fixture:'fixture-'+(i+1),final:i<completed?{score:[1,0]}:null
  }))};
}

test('week plan covers every round once and keeps the next match separate from future previews',()=>{
  for(let n=0;n<=18;n++){
    const model=week(n),copy=structuredClone(model);
    const days=stages(model),games=days.flatMap(d=>d.games);
    assert.equal(days.length,7);
    assert.deepEqual(days.map(d=>d.games.length),[3,3,2,3,2,3,2]);
    assert.deepEqual(games.map(g=>g.game),model.calendar);
    assert.equal(games.filter(g=>g.played).length,n);
    assert.equal(days.filter(d=>d.active).length,n===18?0:1);
    assert.equal(suggestedDay(model),days.find(d=>d.active)?.day??7);
    for(const g of games)if(!g.current&&!g.played)assert.equal(g.href,'/division.html#round-'+g.game.round);
    assert.deepEqual(model,copy);
  }
});
test('a prior meeting is linked only once played and inactive clubs have no plan',()=>{
  assert.equal(stages(week(0))[3].games[1].previous,null);
  assert.match(stages(week(1))[3].games[1].previous.href,/club=club&kind=division&fixture=fixture-1$/);
  assert.deepEqual(stages({ready:false}),[]);
  assert.equal(suggestedDay({ready:false}),null);
});
