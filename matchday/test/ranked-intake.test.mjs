import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Keypair } from '@solana/web3.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawOrder,rankPasses } from '../src/ranked-allocation.js';
import { rankedIntake } from '../src/ranked-intake.js';
import { rankingFixture,signText } from '../integration/ranking-fixture.mjs';

test('80 clubs with overlapping preferences conserve ten prospects across 200 reproducible draws',()=>{
  const clubs=Array.from({length:80},(_,i)=>'club-'+i),mints=clubs.slice(0,10).map(c=>'mint-'+c);
  for (let seed=0;seed<200;seed++) {
    const order=drawOrder(seed,'reserve',mints),clubOrder=drawOrder(seed,'clubs',clubs);
    assert.deepEqual(order,drawOrder(seed,'reserve',[...mints].reverse()));
    const pool={reserved:order.slice(0,5),regular:order.slice(5),clubOrder};
    const claims=clubs.flatMap((club,i)=>[0,1,2].map(j=>({club,claim:club+'-'+j,earnedIntake:j+1,
      choices:pool.reserved.slice(0,1+seed%5)})));
    const result=rankPasses(pool,claims);
    assert.deepEqual(result,rankPasses(pool,claims.reverse()));
    assert.equal(result.picks.length,1+seed%5);
    assert.deepEqual(result.picks.map(p=>p.club),clubOrder.slice(0,result.picks.length));
    assert.equal(new Set(result.picks.map(p=>p.pass+'-'+p.club)).size,result.picks.length);
    assert.equal(new Set([...result.picks.map(p=>p.mint),...result.regular]).size,10);
    assert.equal(result.carried.length+result.picks.length,240);
  }
});

test('publish freezes only the ten approved places, blocks rerolls and rolls back failed publication',t=>{
  const f=rankingFixture(t),{desk,manifest,catalogue,config}=f;
  const publish=(input=manifest,cat=catalogue)=>desk.publish(input,cat,config);
  assert.throws(()=>publish({...manifest,wonderkids:manifest.wonderkids.slice(1)}),/ten/);
  assert.throws(()=>publish({...manifest,wonderkids:Array(10).fill(catalogue[0].mint)}),/ten/);
  assert.throws(()=>publish(manifest,catalogue.map((p,i)=>i?p:{...p,kind:'club-bound'})),/tradeable/);
  assert.throws(()=>publish(manifest,catalogue.map((p,i)=>i?p:{...p,position:'GK'})),/supply/);
  const pool=publish();
  assert.equal(pool.reserved.length,5);assert.equal(pool.regular.length,5);
  assert.deepEqual(pool.reserved,drawOrder(pool.seed,'reserve',manifest.wonderkids).slice(0,5));
  assert.deepEqual(publish({...manifest,wonderkids:[...manifest.wonderkids].reverse()}),pool);
  assert.throws(()=>publish({...manifest,closesAt:manifest.closesAt+1}),/immutable/);
  assert.throws(()=>desk.allocate(f.opensAt,config),/deadline/);
});

test('manager-signed rankings bind budget, club, order, fees, window and revision; awards persist once',t=>{
  const f=rankingFixture(t),{desk,config,opensAt,closesAt,claims,db}=f;
  const pool=f.publish(),[a,b,c]=claims,[x,y,z]=pool.reserved;
  const first=f.signed(a,[x,y]);
  assert.throws(()=>desk.submit(first,config),/window/);
  f.time(opensAt);
  assert.throws(()=>desk.submit({...first,choices:[y,x]},config),/sign/);
  const wrongKey=signText(desk.review(first,config),f.keys.eastport);
  assert.throws(()=>desk.submit({...first,signature:wrongKey},config),/sign/);
  assert.throws(()=>desk.submit({...first,choices:[pool.regular[0]]},config),/choices/);
  assert.throws(()=>desk.submit({...first,club:'eastport'},config),/claim/);
  assert.throws(()=>desk.submit(first,{...config,successionHolds:config.successionHolds.map(h=>({...h,bb:100}))}),/hold/);
  assert.throws(()=>desk.submit(first,{...config,controlGroups:{}}),/control/);
  assert.throws(()=>desk.submit(first,{...config,reviewHolds:[{clubs:[config.managers.northbank,config.treasuryWallet]}]}),/control/);
  assert.deepEqual(desk.submit(first,config),{revision:1});
  assert.deepEqual(desk.submit(first,config),{revision:1});
  assert.throws(()=>desk.submit(f.signed(a,[z],3),config),/revision/);
  const final=f.signed(a,[x],2);
  desk.submit(final,config);
  desk.submit(f.signed(b,[x,y,z]),config);
  desk.submit(f.signed(c,[x,y,z]),config);
  f.time(closesAt);
  assert.throws(()=>desk.submit(f.signed(a,[],3),config),/window/);
  const r=desk.allocate(opensAt,config);
  assert.deepEqual(r.picks.map(p=>[p.pass,p.claim,p.mint]),[[1,a,x],[1,c,y],[2,b,z]]);
  assert.equal(r.picks[0].earnedIntake,f.previous);
  assert.equal(r.regular.length,7);
  assert.deepEqual(desk.submit(final,config),{revision:2});
  const second=new DatabaseSync(f.file);
  try {
    second.prepare('ATTACH DATABASE ? AS sales').run(f.ledger);
    assert.deepEqual(rankedIntake(second,()=>closesAt+100).allocate(opensAt,config),r);
  } finally {second.close();}
  assert.equal(db.prepare('SELECT count(*) AS n FROM intake_draw_awards').get().n,3);
  assert.equal(db.prepare('SELECT count(*) AS n FROM sales.youth_credit_uses').get().n,0);
  const publicData=JSON.stringify(desk.publicView(opensAt));
  for (const secret of [a,b,c,'booking-',config.managers.northbank,final.signature]) assert.ok(!publicData.includes(secret));
});

test('expired holds, withdrawals and sold prospects are excluded; an unfilled choice keeps its vintage',t=>{
  const f=rankingFixture(t),pool=f.publish(),[a,b,c]=f.claims,[x,y]=pool.reserved;
  f.time(f.opensAt);
  for (const [claim,choices] of [[a,[x]],[b,[y]],[c,[y]]]) f.desk.submit(f.signed(claim,choices),f.config);
  f.desk.submit(f.signed(c,[],2),f.config);
  f.config.successionHolds=f.config.successionHolds.filter(h=>h.claim!==b);
  f.db.prepare('INSERT INTO sales.purchase_grants VALUES(?,?,?,?,0,0,1)').run(x,'bb','sponsor','independent-buyer');
  f.time(f.closesAt);
  const r=f.desk.allocate(f.opensAt,f.config);
  assert.deepEqual(r.picks,[]);
  assert.deepEqual(r.carried,[{claim:a,club:'northbank',earnedIntake:f.previous}]);
  assert.deepEqual(new Set(r.withdrawn),new Set([b,c]));
  assert.deepEqual(r.unavailable,[x]);assert.equal(r.regular.length,9);
});

test('a funded miss keeps its original earned intake in the next draw; an awarded claim cannot rank again',t=>{
  const f=rankingFixture(t),pool=f.publish(),[old,north,east]=f.claims;
  f.time(f.opensAt);
  f.desk.submit(f.signed(old,[pool.reserved[0]]),f.config);
  f.desk.submit(f.signed(east,[pool.reserved[1]]),f.config);
  f.db.prepare('INSERT INTO sales.purchase_grants VALUES(?,?,?,?,0,0,1)').run(pool.reserved[0],'bb','sponsor','sold');
  f.time(f.closesAt);
  const first=f.desk.allocate(f.opensAt,f.config);
  assert.deepEqual(first.carried.map(c=>c.claim),[old]);
  const opensAt=f.closesAt+1000,closesAt=opensAt+5000;
  f.supply.publish({opensAt,throughYear:7,expansion:{approval:'next',mix:{GK:0,DF:0,MF:0,FW:10}}},f.snapshot);
  const newTitles=f.catalogue.map(p=>({...p,mint:String(Keypair.generate().publicKey)}));
  const next=f.desk.publish({opensAt,closesAt,wonderkids:newTitles.map(p=>p.mint)},newTitles,f.config);
  f.config.successionHolds.push(...f.config.successionHolds.map(h=>({...h,opensAt,reference:h.reference+'-next'})));
  f.time(opensAt);
  const make=(club,claim)=>({club,claim,opensAt,revision:1,choices:[next.reserved[0]]});
  assert.throws(()=>f.desk.review(make('eastport',east),f.config),/Unavailable/);
  const bookings=f.config.successionHolds.filter(h=>h.opensAt===opensAt).map(h=>h.claim===north?{...h,reference:'booking-'+east}:h);
  assert.throws(()=>f.desk.review(make('northbank',north),{...f.config,successionHolds:bookings}),/dedicated/);
  for (const claim of [north,old]) {
    const req=make('northbank',claim);
    f.desk.submit({...req,signature:signText(f.desk.review(req,f.config),f.keys.northbank)},f.config);
  }
  f.time(closesAt);
  const second=f.desk.allocate(opensAt,f.config);
  assert.deepEqual(second.picks.map(p=>[p.claim,p.earnedIntake]),[[old,f.previous]]);
  assert.deepEqual(second.carried.map(c=>[c.claim,c.earnedIntake]),[[north,f.opensAt]]);
});

test('the manager can withdraw during a funding interruption and restoring the booking cannot revive consent',t=>{
  const f=rankingFixture(t),pool=f.publish(),claim=f.claims[0];
  f.time(f.opensAt);
  f.desk.submit(f.signed(claim,pool.reserved),f.config);
  const paused={...f.config,successionHolds:[]};
  const withdrawal={opensAt:f.opensAt,club:'northbank',claim,revision:2,choices:[]};
  const message=f.desk.review(withdrawal,paused);
  assert.throws(()=>f.desk.submit({...withdrawal,signature:signText(message,f.keys.eastport)},paused),/sign/);
  f.desk.submit({...withdrawal,signature:signText(message,f.keys.northbank)},paused);
  f.time(f.closesAt);
  assert.deepEqual(f.desk.allocate(f.opensAt,f.config).picks,[]);
});

test('competing allocation workers commit the same single award after the deadline',async t=>{
  const f=rankingFixture(t,Date.now()-300000),pool=f.publish();
  f.time(f.opensAt);
  f.desk.submit(f.signed(f.claims[0],pool.reserved),f.config);
  const script=fileURLToPath(new URL('../scripts/ranked-intake.mjs',import.meta.url));
  const operator=join(f.dir,'operator.json'),input=join(f.dir,'opening.json');
  writeFileSync(operator,JSON.stringify({ledger:f.ledger,controlGroups:f.config.controlGroups,youthIntake:{...f.config,sporting:f.file}}));
  writeFileSync(input,JSON.stringify({opensAt:f.opensAt}));
  const allocate=async()=>JSON.parse((await promisify(execFile)(process.execPath,[script,'allocate',operator,input])).stdout);
  const results=await Promise.all([allocate(),allocate()]);
  assert.deepEqual(results[0],results[1]);
  assert.deepEqual(results[0].picks.map(p=>p.mint),[pool.reserved[0]]);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM intake_draw_awards').get().n,1);
});

test('a change of manager or an incoming-transfer ban before allocation invalidates earlier consent',t=>{
  const f=rankingFixture(t),pool=f.publish();
  f.time(f.opensAt);
  for (const claim of [f.claims[0],f.claims[2]]) f.desk.submit(f.signed(claim,pool.reserved),f.config);
  const replacement=String(Keypair.generate().publicKey);
  f.config.managers.eastport=replacement;
  f.config.controlGroups[replacement]='east';
  f.config.successionHolds.find(h=>h.club==='eastport').wallet=replacement;
  f.db.exec("CREATE TABLE wage_closings(club TEXT,year INTEGER,arrears INTEGER); INSERT INTO wage_closings VALUES('northbank',1,50)");
  f.time(f.closesAt);
  const r=f.desk.allocate(f.opensAt,f.config);
  assert.deepEqual(r.picks,[]);
  assert.equal(r.regular.length,10);
  assert.deepEqual(new Set(r.withdrawn),new Set([f.claims[0],f.claims[2]]));
});
