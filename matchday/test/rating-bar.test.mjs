import test from 'node:test';
import assert from 'node:assert/strict';
import {ratingBar} from '../public/rating-bar.js';

test('rating bars use only the visible endpoints on their own scale',()=>{
  for(const [range,max,low,high] of [[[38,62],100,38,62],['48–72',100,48,72],
    [[200,250],1000,20,25],[[2,5],5,40,100],[[0,100],100,0,100]]){
    const bar=ratingBar(range,max);
    assert.ok(bar.includes('--lower:'+low+'%;--upper:'+high+'%'));
    assert.match(bar,/aria-hidden="true"/);
  }
});

test('exact, missing and invalid ratings never create an uncertainty band',()=>{
  for(const input of [null,undefined,47,'47',[47],[2,2],[-5,5],[8,3],[1,101],[1,2,3],
    [1,NaN],['1','5'],'1–5"><script>','Unscouted'])assert.equal(ratingBar(input),'');
});
