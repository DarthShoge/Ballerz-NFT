import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {likeness} from '../public/player-art.js';
import {draw} from '../src/recruitment-pool.js';

test('ID alone keeps each Coast portrait across tiers, role plans, skills and season reports',()=>{
  const players=draw('story').flat(2);
  const unique=new Set(players.map(p=>JSON.stringify(likeness(p.id))));
  assert.equal(unique.size,162);
  for(const p of players){
    const trained={...p,age:p.age+1,name:'Changed',role:'Keeper',range:[0,999]};
    assert.deepEqual(likeness(p.id),likeness(trained.id));
  }
  assert.doesNotMatch(JSON.stringify(likeness('<script>binding</script>')),/script|binding/);
});
