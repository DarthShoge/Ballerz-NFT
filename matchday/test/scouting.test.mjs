import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Keypair} from '@solana/web3.js';
import {ed25519} from '@noble/curves/ed25519';
import {randomBytes} from 'node:crypto';
import {openStore} from '../src/local-store.js';
import {scouting,observeScouts,intakeProfile} from '../src/scouting.js';
import {clubMessage} from '../public/club-message.js';
import {developmentAbility} from '../src/development-ability.js';
import {createProspect,replay,digest} from '../src/prospect.js';
import {GAME_YEAR_MS} from '../src/world-clock.js';
import {key,sample,fixtureProspect,field,match} from '../integration/scout-fixtures.mjs';
import {rankingFixture} from '../integration/ranking-fixture.mjs';

const start=Date.UTC(2026,0,1);
test('a new intake uses the committed report and never copies private catalogue text',t=>{
  const chain=key(),f=rankingFixture(t,start,chain),{db,catalogue,config,closesAt}=f;
  const id=catalogue[0].mint;
  const p=createProspect(sample(closesAt),id,config.treasuryWallet,chain,start-2000,712);
  db.prepare('INSERT INTO prospect_issues VALUES(?,?,?,?,?,?,?,?,?,?)').run(
    id,key(),JSON.stringify(p.profile),712,p.salt,p.commitment,'test',null,id,'test');
  catalogue[0].scoutingReport='Private '+p.salt;
  assert.throws(()=>f.publish(),/Invalid footballer/);
  db.prepare('UPDATE prospect_issues SET slot=8 WHERE mint=?').run(id);
  f.publish();
  const report=f.desk.publicView(start).prospects.find(row=>row.mint===id);
  assert.equal(report.commitment,p.commitment);
  assert.equal(report.name,p.profile.name);
  assert.equal(report.wages,30000);
  assert.match(report.scoutingReport,/Finishing 15/);
  assert.ok(!JSON.stringify(f.desk.publicView(start)).includes(p.salt));
});

test('issuance precedes registration, original age and the first skill reading survive resale',t=>{
  const {db,first,store}=world(t);
  const {id:mint,chain:genesis}=first.profile;
  const sale={player:'northbank-7',mint,bb:key(),genesis,sponsor:key(),seller:'northbank',buyer:'eastport',terms:{},reference:'one'};
  store.registration.observe(sale);
  const finalize=(ref,slot)=>store.registration.finalize(ref,{slot,position:0,effectiveAt:start},()=>start);
  assert.throws(()=>finalize('one',10),/Sale must follow/);
  finalize('one',11);
  assert.throws(()=>store.careers.enrol(mint,1,16),/committed age/);
  store.careers.enrol(mint,1,17);
  store.registration.observe({...sale,reference:'two',buyer:sale.seller,seller:sale.buyer});
  finalize('two',12);
  assert.equal(store.office.scouts(key()).reports[0].commitment,first.commitment);
  db.prepare('INSERT INTO development_results VALUES(?,?,?,?,?)').run('s',mint,180,181,start+5);
  const insert=db.prepare('INSERT INTO development_skill_changes VALUES(?,?,?,?,?)');
  assert.throws(()=>insert.run('s',mint,'finishing',4000,4020),/starting attribute/);
  insert.run('s',mint,'finishing',15000,15020);
});
function world(t){
  const dir=mkdtempSync(join(tmpdir(),'scouting-')),file=join(dir,'fixtures.sqlite');
  let now=start;
  const clock=()=>now;
  const store=openStore(file,clock);store.worldStart(start);
  const db=new DatabaseSync(file),desk=scouting(db,clock);
  const people=Array.from({length:5},()=>Keypair.generate());
  const [owner,manager,coach,rival]=people.map(k=>String(k.publicKey));
  const add=db.prepare('INSERT INTO office_clubs VALUES(?,?,?,?)');
  const club={id:'one',owner,manager,coach,rev:1,name:'Alder',handle:'alder'};
  add.run('one',owner,'alder',JSON.stringify(club));
  add.run('two',rival,'rival',JSON.stringify({id:'two',name:'Rival',handle:'rival',owner:rival,rev:1}));
  const first=fixtureProspect(db,start),second=fixtureProspect(db,start,'Remy Lind',845);
  function signed(i=0,mint=first.profile.id,id='one'){
    const wallet=String(people[i].publicKey),origin='http://127.0.0.1:4173';
    const rev=JSON.parse(db.prepare('SELECT doc FROM office_clubs WHERE id=?').get(id).doc).rev;
    const order={origin,wallet,action:'scout',params:{mint},id,rev,epoch:0,nonce:randomBytes(24).toString('hex'),expires:now+90000};
    const signature=Buffer.from(ed25519.sign(Buffer.from(clubMessage(order)),people[i].secretKey.slice(0,32))).toString('base64');
    return ()=>store.office.submit(wallet,origin,{order,signature});
  }
  t.after(()=>{store.close();db.close();rmSync(dir,{recursive:true,force:true});});
  return {db,desk,first,second,file,owner,manager,coach,rival,signed,club,store,advance:n=>now=start+n};
}

test('equal ability keeps distinct titles and private ceilings behind a shared opening report',t=>{
  const {desk,first,second,db,owner,rival}=world(t);
  assert.notEqual(first.profile.id,second.profile.id);
  assert.notEqual(first.commitment,second.commitment);
  const reports=desk.view(owner).reports;
  assert.deepEqual(reports,desk.view(rival).reports);
  assert.deepEqual(reports.map(p=>p.current),[180,180]);
  assert.deepEqual(reports[0].profile.range,[600,800]);
  assert.equal(JSON.stringify(reports).includes(first.salt),false);
  assert.doesNotMatch(JSON.stringify(reports),/"(ceiling|salt|wire|reveal)"|:727[,}]/);
  const {id,authority:treasury,chain:genesis}=first.profile;
  const report=intakeProfile(db,id,{treasury,genesis},start,start+100);
  assert.match(report.scoutingReport,/600–800/);
  assert.throws(()=>intakeProfile(db,id,{treasury,genesis:key()},start,start+100));
  assert.throws(()=>intakeProfile(db,id,{treasury,genesis},start,start+101));
  for(const patch of [{ability:728},{age:3},{fee:0},{name:'<b>'},{attributes:{}},{position:'constructor'}])
    assert.throws(()=>createProspect({...sample(start+10),...patch},id,treasury,genesis,start,727));
});

test('one signed club assignment survives wallet changes and replay, distinct fixtures only',t=>{
  const {db,first,second,desk,signed,advance,manager,owner,rival,coach,club,file}=world(t);
  const mint=first.profile.id;
  field(db,mint,start);
  assert.throws(signed(),/recruitment/);
  advance(100);
  for(const i of [2,3,4])assert.throws(signed(i));
  const once=signed(),race=signed(1);
  once();assert.throws(once);assert.throws(race);
  signed(3,mint,'two')();
  assert.throws(signed(1,second.profile.id),/End your current/);
  match(db,'in progress',start+100);
  match(db,'friendly',start+110,s=>s.schedule.competition='friendly');
  match(db,'bench',start+120,s=>s.result.performances=[[],[]]);
  match(db,'unapproved',start+130,s=>delete s.appearanceApproval);
  match(db,'first',start+140);
  observeScouts(db,'first',start+140,start+150);
  assert.equal(desk.view(manager).clubs[0].progress[0].appearances,1);
  advance(155);signed(1,'')();
  match(db,'paused',start+160);
  advance(170);signed()();
  match(db,'second',start+180);
  const restarted=openStore(file,()=>start+200);
  try{assert.equal(restarted.office.scouts(owner).clubs[0].progress[0].appearances,2);}
  finally{restarted.close();}
  match(db,'third',start+190);
  assert.equal(desk.view(coach).clubs.length,0);
  const result=desk.view(manager).clubs[0];
  assert.equal(result.active,undefined);
  assert.deepEqual(result.progress[0].range,[700,750]);
  assert.deepEqual(result.progress[0].range,desk.view(rival).clubs[0].progress[0].range);
  assert.throws(signed(),/complete/);
  advance(210);signed(1,second.profile.id)();
  db.prepare('UPDATE office_clubs SET doc=? WHERE id=?').run(JSON.stringify({...club,pending:{},rev:10}),'one');
  assert.throws(signed(1,''));
});

test('verified readings and skill events replay, enforce the cap and release the salt only at retirement',t=>{
  const {db,first,desk,advance,signed,owner}=world(t);
  const mint=first.profile.id;field(db,mint,start);advance(100);signed()();
  const book=developmentAbility(db);
  const session={id:'session-one',mint,status:'reserved',skill:'finishing'};
  const input={mint,session:session.id,beforeAbility:180,ability:209,weight:100,skillChange:{skill:'finishing',beforeMilli:15000,afterMilli:15500}};
  assert.throws(()=>book.settle(session,{...input,ability:728},100,start+200));
  book.settle(session,input,100,start+200);book.settle(session,input,100,start+200);
  const read=db.prepare('INSERT INTO wage_weekly_ability VALUES(?,?,?,?)');
  assert.throws(()=>read.run(mint,1,800,start+300));
  read.run(mint,1,192,start+300);
  const active=desk.report(mint);
  assert.equal(active.events.length,2);assert.equal(active.peak,209);assert.equal(active.current,192);
  assert.ok(!active.reveal);
  db.prepare('INSERT INTO career_year_ends VALUES(?,1,39,100,1,?)').run(mint,'{}');
  assert.throws(()=>desk.report(mint));
  advance(GAME_YEAR_MS);
  const r=desk.report(mint);
  assert.equal(desk.view(owner).clubs[0].active,undefined);
  assert.equal(r.reveal.ceiling,727);
  assert.equal(r.reveal.salt,first.salt);
  assert.equal(replay(r.profile,r.commitment,r.events,r.reveal).hash,r.hash);
  for(const change of [p=>p.reveal.ceiling++,p=>p.reveal.salt=digest('other'),p=>p.profile.age++,
    p=>p.events[0].before++,p=>p.events[0].skill.from++,p=>p.events[0].version='other',p=>p.events.push(p.events[0])]){
    const clone=structuredClone(r);change(clone);
    assert.throws(()=>replay(clone.profile,clone.commitment,clone.events,clone.reveal));
  }
})
