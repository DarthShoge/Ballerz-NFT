import test from 'node:test';
import assert from 'node:assert/strict';
import {PublicKey} from '@solana/web3.js';
import {groups,fixtures,day,lock,tiers,standings,tables,rollover,rewards,payments,prizes} from '../src/league.js';
import {digest} from '../src/starter-stock.js';

const clubs=Array.from({length:80},(_,i)=>String(new PublicKey(Buffer.from(digest(i),'hex'))));
const seed='a'.repeat(64),draw=groups(seed,clubs);
const qualifiers=fixtures('one',0,draw,true);
function end(g,score,kind,eligible=[0,1]){return {...g,final:{score,kind,eligible}};}
const fields=tiers(draw,qualifiers.map(g=>end(g,[0,0])));
const games=fixtures('one',0,fields,false);
const won=games.map(g=>end(g,fields[g.division].indexOf(g.sides[0])<fields[g.division].indexOf(g.sides[1])?[1,0]:[0,1]));
const division=won.slice(0,90);
const report=(list,departed=[])=>rewards('one',0,fields[0],list,departed,true);

test('published draw, neutral qualifiers and eight home/away calendars',()=>{
  assert.deepEqual(draw,groups(seed,clubs.slice().reverse()));
  assert.throws(()=>groups(seed,[...clubs.slice(1),clubs[1]]));
  assert.equal(qualifiers.length,120);assert.equal(games.length,720);
  assert.throws(()=>tiers(draw,qualifiers));
  assert.throws(()=>report(qualifiers.slice(0,90)));
  for(const [i,group] of draw.entries()){
    const pair=Math.floor(i/5)*2;
    assert.ok(group.slice(0,2).every(c=>fields[pair].includes(c)));
    assert.ok(group.slice(2).every(c=>fields[pair+1].includes(c)));
  }
  for(const c of clubs){
    const q=qualifiers.filter(g=>g.sides.includes(c));
    assert.equal(q.length,3);assert.equal(new Set(q.flatMap(g=>g.sides)).size,4);
    assert.deepEqual(q.map(g=>g.deadline),[day,2*day,3*day]);
    const f=games.filter(g=>g.sides.includes(c)).sort((a,b)=>a.deadline-b.deadline);
    assert.equal(f.length,18);
    for(let i=0;i<18;i++){
      assert.equal(f[i].kickoff-f[i].deadline,lock);
      if(i)assert.ok(f[i].deadline-f[i-1].deadline>=day);
    }
    for(const side of [0,1])assert.equal(new Set(f.filter(g=>g.sides[side]===c).map(g=>g.sides[1-side])).size,9);
  }
});

test('points, goal difference, goals scored and drawn lot, including double forfeits',()=>{
  const ids=clubs.slice(0,4),[a,b,c,d]=ids;
  const pair=(x,y,s,k)=>end({id:x+y,sides:[x,y]},s,k,[]);
  const table=last=>standings(ids,[pair(a,b,[1,0]),pair(c,d,last)]);
  assert.equal(table([2,0])[0].club,c);
  assert.equal(table([3,2])[0].club,c);
  assert.equal(table([1,0])[0].club,a);
  for(const kind of ['double-forfeit','double-abandonment']){
    const rows=standings(ids,[pair(a,b,null,kind)]);
    assert.equal(rows[0].lost,1);assert.equal(rows[1].gd,0);assert.equal(rows[1].points,0);
  }
});

test('all 720 completed, exact ceiling, 18 losses and draw pool conservation',()=>{
  for(const season of [won,games.map(g=>end(g,[0,0]))]){
    const all=fields.map((ids,i)=>rewards('one',i,ids,season.filter(g=>g.division===i),[],true));
    assert.equal(all.reduce((n,d)=>n+d.earned,0),14400000);
    for(const d of all){
      assert.equal(d.earned,1800000);assert.equal(d.retained,0);
      assert.deepEqual(d.items.filter(e=>e.kind==='rank').map(e=>e.amount),prizes);
      assert.equal(d.rows[9].earned,season===won?165000:174000);
      assert.equal(d.rows[9].lost,season===won?18:0);
    }
    const items=all.flatMap(d=>d.items);
    assert.equal(new Set(items.map(e=>e.reference)).size,items.length);
    const ledger={claims:new Map(),pools:new Map()};
    for(const {club,amount,kind} of items){
      const purpose=kind==='appearance'?'appearance':'prize';
      const id=club+purpose+amount;
      ledger.pools.set(id,{id,club,book:'b',unit:amount,purpose,available:180000,recipient:club});
    }
    for(const action of ['reserve','accrue','pay']){
      const {jobs,missing}=payments(items,ledger,'b');
      assert.equal(jobs.length,items.length);assert.equal(missing.length,0);
      for(const j of jobs){
        assert.equal(j.action,action);
        ledger.claims.set(j.terms.reference,{...j.terms,id:j.id,network:'test',book:'b',action,signature:'test-'+j.terms.reference});
      }
    }
    assert.equal(payments(items,ledger,'b').paid,14400000);
    assert.equal(payments(items,ledger,'b').jobs.length,0);
    assert.throws(()=>payments(items,ledger,'other'));
    ledger.claims.get(items[0].reference).amount++;
    assert.throws(()=>payments(items,ledger,'b'));
  }
});

test('85 percent, no-contest denominator and readiness, discipline, departure and unearned awards',()=>{
  const c=fields[0][0];
  function partial(missed,voids=0){
    let n=0;
    return division.map(g=>{
      if(!g.sides.includes(c))return g;
      const i=g.sides.indexOf(c);
      if(n++<voids)return end(g,null,'no-contest',[i]);
      if(n<=missed+voids)return end(g,i?[3,0]:[0,3],'forfeit',[1-i]);
      return g;
    });
  }
  const has=(list,departed=[])=>report(list,departed).items.some(e=>e.club===c && e.kind==='completion');
  assert.ok(has(partial(2)));assert.ok(!has(partial(3)));
  assert.ok(has(partial(2,1)));assert.ok(!has(partial(3,1)));
  assert.ok(!has(division,[c]));
  assert.equal(report(partial(0,1)).retained,9000);
  for(const [kind,score,eligible,retained] of [['abandoned',[3,0],[0],9000],['double-abandonment',null,[0,1],1000],
    ['double-forfeit',null,[],17000],[undefined,[1,1],[1],8500]]){
    assert.equal(report([end(division[0],score,kind,eligible),...division.slice(1)]).retained,retained);
  }
  assert.throws(()=>report([...division.slice(1),division[1]]));
});

test('vacancies after exits, waiting list and structural moves replay without erasing the final tables',()=>{
  const sorted=tables(fields,won),[a,b]=fields;
  const before=structuredClone(sorted);
  const normal=rollover(sorted,[],[]);
  assert.deepEqual(normal.pairs[0].up,b.slice(0,2));assert.deepEqual(normal.pairs[0].down,a.slice(8));
  const args=[sorted,[a[0],a[9],b[1]],['new','next','last','wait']];
  const next=rollover(...args),p=next.pairs[0];
  assert.deepEqual(next,rollover(...args));assert.deepEqual(before,sorted);
  assert.deepEqual(p.up,[b[0],b[2]]);assert.deepEqual(p.vacancy,[b[3]]);
  assert.deepEqual(p.down,[a[8]]);assert.deepEqual(p.entrants,['new','next','last']);
  assert.deepEqual(next.waiting,['wait']);
  assert.equal(rollover(sorted,b.slice(0,4),[]).pairs[0].status,'resize');
  assert.equal(rollover(sorted,b.slice(0,6),[]).pairs[0].status,'hold');
  assert.equal(rollover(sorted,b,[]).pairs[0].status,'merged');
  assert.throws(()=>rollover(sorted,[],[a[1]]));
});
