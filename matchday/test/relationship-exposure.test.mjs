import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {selectiveReports,comparisons,independentReports,pairedReports,pairedReview} from '../studies/relationships/exposure.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
const compare=(left,right)=>Object.keys(left).forEach(k=>near(left[k],right[k]));
const observation=fixture=>({fixture:'slot-'+fixture,player:'example',trait:'leadership',
  season:1,verified:true,direction:1});

test('independent samples conserve probability, mirror direction and reproduce the noise case',()=>{
  for(const count of [0,3,6,18])for(const p of [0,0.5,0.65,0.8,1])for(const minimum of [2,3,4]){
    const result=independentReports(count,p,minimum);
    near(result.gain+result.flat+result.loss,1);
    near(result.gain,independentReports(count,1-p,minimum).loss);
    if(count===0)assert.equal(result.flat,1);
    if(count===3&&minimum===3)near(result.gain,p**3);
    if(count===6&&minimum===3)near(result.gain,6*p**5*(1-p)+p**6);
  }
  near(independentReports(18,0.5,3).flat,(2*43758+48620)/2**18);
});

test('six observation opportunities distinguish a duplicate from a separate correlated observation',()=>{
  for(const p of [0,0.5,0.65,0.8,1]){
    compare(pairedReports(p,p,0),independentReports(6,p,3));
    const copied=pairedReports(p,0.5,1);
    near(copied.two,p**3+(1-p)**3);
    near(copied.gain,p**3);
    for(const q of [0.5,p])for(const copy of [0,0.5,1]){
      const r=pairedReports(p,q,copy);
      near(r.gain+r.loss+r.flat,1);
      near(r.gain,pairedReports(1-p,1-q,copy).loss);
    }
  }
  near(pairedReports(0.5,0.5,0).two,2/64);
  near(pairedReports(0.5,0.5,1).two,2/8);
});

test('coverage follows the player across a loan without filling missed slots or hiding conflicts',()=>{
  const six=[1,2,7,8,13,14].map(observation);
  assert.deepEqual(pairedReview([]),{count:0,change:null});
  for(let mask=0;mask<64;mask++){
    const reports=six.map((r,i)=>({...r,direction:(mask>>i)&1?1:-1}));
    const net=reports.reduce((sum,r)=>sum+r.direction,0);
    const expected={count:6,change:Math.trunc(net/3)||0};
    assert.deepEqual(pairedReview(reports),expected);
    assert.deepEqual(pairedReview([...reports,...reports.map(r=>({...r,club:'loan'}))].reverse()),expected);
    for(const missing of [{player:'other'},{fixture:'slot-3'},{verified:false},{season:2},{trait:'ambition'}]){
      const sparse=[{...reports[0],...missing},...reports.slice(1)];
      assert.deepEqual(pairedReview([...sparse,...sparse]),{count:5,change:null});
    }
    const conflict={...reports[0],direction:-reports[0].direction};
    assert.throws(()=>pairedReview([...reports,conflict]),/Invalid study evidence/);
    assert.throws(()=>pairedReview([reports[0],conflict]),/Invalid study evidence/);
  }
});

test('invalid weights or counts never describe a sample',()=>{
  for(const bad of [-1,2,Infinity,NaN,'0',null,undefined]){
    assert.throws(()=>independentReports(3,bad,3));
    assert.throws(()=>pairedReports(bad,0,0));
    assert.throws(()=>pairedReports(0,bad,0));
    assert.throws(()=>pairedReports(0,0,bad));
  }
  assert.throws(()=>independentReports(19,0.5,3));
  assert.throws(()=>independentReports(3,0.5,1));
  assert.throws(()=>pairedReview(Array(101).fill(observation(1))));
});

test('producer report includes only aggregate outcomes and explicit scenario inputs',()=>{
  const examples=comparisons();
  assert.equal(examples.length,39);
  for(const row of examples){
    assert.deepEqual(Object.keys(row).sort(),['count','flat','gain','loss','minimum','probability','source','two']);
    assert.ok(['independent','weaker','half repeated','repeated','best six of eighteen'].includes(row.source));
    near(row.flat+row.loss+row.gain,1);
    assert.ok(row.two<=1-row.flat+1e-10);
  }
  const pct=n=>(n*100).toFixed(1);
  const chance=n=>pct(independentReports(n,0.65,3).gain);
  assert.deepEqual([3,6,18].map(chance),['27.5','31.9','72.8']);
  assert.equal(pct(pairedReports(0.65,0.5,0).gain),'19.3');
});

test('choosing reports after seeing them distorts even an unbiased source',()=>{
  const fixed=independentReports(6,0.5,3);
  const biased=selectiveReports(0.5);
  near(fixed.gain,7/64);
  // At least five favourable observations are needed in the selected six.
  near(biased.gain,1-(1+18+153+816+3060)/2**18);
  near(biased.loss,19/2**18);
  near(biased.gain+biased.loss+biased.flat,1);
  assert.equal(selectiveReports(0).loss,1);
  assert.equal(selectiveReports(1).gain,1);
  assert.throws(()=>selectiveReports('0.5'));
});

test('command emits the same aggregate JSON without individual examples',()=>{
  const cli=fileURLToPath(new URL('../studies/relationships/exposure.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[cli],{encoding:'utf8'});
  assert.equal(result.status,0);
  assert.deepEqual(JSON.parse(result.stdout),comparisons());
  assert.doesNotMatch(result.stdout,/player|leadership|fixture|trait|verified/i);
});
