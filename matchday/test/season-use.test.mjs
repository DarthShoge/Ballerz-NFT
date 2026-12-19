import test from 'node:test';
import assert from 'node:assert/strict';
import {seasonUse,orderUse} from '../public/season-use.js';

function club(){
  return {ready:true,completed:2,league:{season:'draw',record:{through:2,missing:[],players:[
    {id:'b',minutes:11,starts:0,rating:7},{id:'a',minutes:180,starts:2,rating:6}]}},
    receipt:{season:'draw',spentBB:400000,claims:[{player:'b',fundedBB:100000},{player:'c',fundedBB:300000}]},
    club:{squad:{players:['a','c','b'].map((id,i)=>({id,name:'A Reed',recruitmentBB:[0,300000,100000][i]}))}}};
}
const ids=rows=>rows.map(r=>r.player.id);

test('league returns match the signed fees and player IDs even with duplicate names',()=>{
  const m=club(),before=structuredClone(m);
  const {rows,filters}=seasonUse(m);
  assert.deepEqual(ids(filters.get('bench')[1]),['c','b']);
  assert.deepEqual(ids(filters.get('unused')[1]),['c']);
  assert.deepEqual(ids(filters.get('paid')[1]),['c','b']);
  assert.deepEqual(ids(filters.get('free')[1]),['a']);
  assert.deepEqual(ids(rows.slice().sort(orderUse('fee'))),['c','b','a']);
  assert.deepEqual(ids(rows.slice().sort(orderUse('minutes',true))),['c','b','a']);
  assert.deepEqual(ids(rows.slice().sort(orderUse('rating',true))),['a','b','c']);
  assert.deepEqual(m,before);
});
test('a missing report is not evidence that a player was unused',()=>{
  const m=club();
  m.league.record.missing=[1];
  const {rows,filters}=seasonUse(m);
  assert.ok(!filters.has('bench')&&!filters.has('unused'));
  assert.deepEqual(ids(rows.slice().sort(orderUse('minutes',true,false))),['b','a','c']);
  m.league.record.through=1;
  assert.equal(seasonUse(m),null);
  m.league.record.through=2;
  m.receipt.season='old';
  assert.equal(seasonUse(m),null);
});
test('stale, duplicated or unmatched claims suppress cost comparisons',()=>{
  for(const change of [
    r=>r.claims.push(r.claims[0]),
    r=>r.claims[1].player='another',
    r=>r.spentBB=0,
    r=>r.claims[0].fundedBB=0,
    r=>r.claims.push({player:'a',fundedBB:0})
  ]){
    const m=club();
    change(m.receipt);
    const {rows,filters,feesMatch}=seasonUse(m);
    assert.equal(feesMatch,false);
    assert.ok(!filters.has('paid')&&!filters.has('free'));
    assert.ok(rows.every(r=>r.fee===null));
  }
});
