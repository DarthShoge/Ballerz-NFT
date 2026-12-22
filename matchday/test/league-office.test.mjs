import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ed25519} from '@noble/curves/ed25519';
import {Keypair} from '@solana/web3.js';
import {clubMessage} from '../public/club-message.js';
import {openStore} from '../src/local-store.js';
import {leagueWorld} from '../integration/league-world.mjs';
import {digest} from '../src/starter-stock.js';
import {day,lock} from '../src/league.js';

function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'season-')),file=join(dir,'season.sqlite');
  const starts=1800000000000;
  let now=starts,store=openStore(file,()=>now),seq=0;
  const w=leagueWorld(file,starts);
  t.after(()=>{store.close();w.db.close();rmSync(dir,{recursive:true,force:true});});
  function sign(action,params,key=w.key){
    const origin='http://localhost:4173',wallet=String(key.publicKey);
    const order={action,params,origin,wallet,nonce:digest(++seq).slice(0,48),expires:now+30000,epoch:0,id:w.clubs[0],rev:1};
    const signature=Buffer.from(ed25519.sign(Buffer.from(clubMessage(order)),key.secretKey.slice(0,32))).toString('base64');
    return ()=>store.office.submit(wallet,origin,{order,signature});
  }
  const admin=(action,extra={})=>store.office.league.admin({action,round:'open',...extra});
  function sheet(id,neutral=false){
    const {sheet,version}=store.office.starters.view(id);
    return {fixture:sheet.fixture,version,xi:sheet.xi.map(p=>p.id).join(','),...(neutral?{tactic:'press'}:{})};
  }
  return {...w,admin,sign,sheet,office:()=>store.office,at:n=>{now=starts+n*day;},
    kick:n=>{now=starts+n*day+lock;store.office.starters.due();store.office.league.due();},
    restart:()=>{store.close();store=openStore(file,()=>now);}};
}

test('signed qualifier, secrecy, stale approvals, control changes, readiness and reserve lock',t=>{
  const {clubs,office,db,sign,sheet,admin,at,kick}=setup(t);
  const [id]=clubs;
  db.prepare("UPDATE founder_entries SET controller=? WHERE club=?").run(id,clubs[1]);
  assert.throws(()=>admin('start',{year:1}));
  db.prepare("UPDATE founder_entries SET controller=club").run();
  admin('start',{year:1});
  assert.throws(()=>admin('start',{year:2}));
  const p=sheet(id,true);
  assert.throws(()=>sign('qualifierSheet',p,Keypair.generate())());
  assert.throws(()=>sign('qualifierSheet',{...p,tactic:'constructor'})());
  assert.throws(()=>sign('squadTactics',{...p,formation:'4-4-2'})());
  assert.throws(()=>sign('qualifierSheet',{...p,xi:p.xi.replace('temp-','bound-')})());
  const submit=sign('qualifierSheet',p);
  submit();assert.throws(submit);
  assert.ok(!JSON.stringify(office().view('viewer').league).includes('temp-'));
  assert.throws(()=>admin('void',{fixture:p.fixture,incident:'down'}));
  admin('postpone',{fixture:p.fixture,incident:'outage'});
  assert.throws(()=>sign('qualifierSheet',p)());
  const next=sheet(id,true);
  assert.notEqual(next.fixture,p.fixture);
  at(2);assert.throws(()=>sign('qualifierSheet',next)());
  assert.throws(()=>office().starters.admin({action:'play',id:next.fixture}));
  kick(2);kick(3);kick(4);
  const result=office().league.view();
  assert.equal(result.games.length,720);assert.equal(result.earned,0);
  assert.equal(result.qualifiers.filter(g=>g.previous).length,40);
  assert.equal(office().starters.view(id).history.filter(h=>h.completion).length,0);
});

test('accelerated 80-club season through signed sheets, paid receipts, replay and immutable close',t=>{
  const {admin,clubs,sheet,office,sign,db,pay,at,kick,restart}=setup(t);
  admin('start',{year:1});
  const id=clubs[0],first=sheet(id,true);
  assert.throws(()=>admin('recruit',{commit:digest('reveal','test')}));
  for(const n of [1,2,3]){
    sign('qualifierSheet',sheet(id,true))();
    const g=office().league.view().qualifiers.find(g=>g.id===sheet(id,true).fixture);
    const opponent=g.sides.find(x=>x!==id);
    office().starters.sign({id:opponent},'qualifierSheet',sheet(opponent,true),true);
    kick(n);
  }
  assert.ok(office().starters.admin({action:'result',id:first.fixture}).result.engineVersion);
  admin('recruit',{commit:digest('reveal','test')});
  assert.throws(()=>admin('publish',{secret:'test'}));
  at(6);admin('publish',{secret:'test'});
  const [match]=office().league.view().games.filter(g=>g.sides.includes(id));
  admin('postpone',{fixture:match.id,incident:'outage'});
  assert.throws(()=>admin('close'));
  for(let i=0;i<18;i++){
    const round=office().league.view().games.filter(g=>g.live && g.round===i);
    for(const g of round){
      for(const club of g.sides){
        if(club===id)sign('squadSheet',sheet(id))();
        else office().starters.sign({id:club},'squadSheet',sheet(club),true);
      }
    }
    kick(8+2*i);
    if(i===2)restart();
  }
  sign('squadSheet',sheet(id))();
  const other=match.sides.find(c=>c!==id);
  office().starters.sign({id:other},'squadSheet',sheet(other),true);
  kick(46);
  assert.equal(office().league.view().games.filter(g=>g.final).length,720);
  assert.equal(db.prepare('SELECT count(*) n FROM match_gates WHERE result IS NOT NULL').get().n,720);
  assert.equal(office().gates.pool(80).held,0);
  assert.equal(admin('payments').earned,12240000);
  at(52);
  db.prepare("UPDATE founder_entries SET dispute='held' WHERE club=?").run(id);
  const check=admin('payments');
  assert.deepEqual(check.blocked,[id]);
  assert.ok(check.jobs.length && !check.jobs.some(j=>j.terms.recipient===id));
  assert.throws(()=>admin('recheck',{club:id}));
  assert.throws(()=>admin('close'));
  db.prepare('UPDATE founder_entries SET dispute=NULL').run();
  assert.throws(()=>admin('close'));
  pay(office().league);
  const result=admin('close');
  assert.equal(result.paid,14400000);assert.equal(result.retained,0);
  assert.ok(result.divisions.every(d=>d.earned===1800000));
  assert.ok(result.receipts.every(r=>r.signature==='pay-'+r.reference));
  restart();assert.deepEqual(admin('close'),result);
  assert.throws(()=>admin('disband',{club:id}));
  assert.equal(office().league.view().closed,true);
});

test('withdrawal, disbandment, reserve disruption, signed no-contest and bottom queue survive rollover',t=>{
  const {admin,clubs,sheet,office,sign,at,kick,pay,db}=setup(t);
  admin('start',{year:1});
  for(const n of [1,2,3])kick(n);
  const [id,departing]=clubs,league=office().league;
  admin('disband',{club:departing});
  admin('recruit',{commit:digest('reveal','trial')});
  at(6);admin('publish',{secret:'trial'});
  // The draw is random. Postponing the signing club's own match removes
  // the very sheet this test must submit before withdrawal.
  const independent=league.view().games.find(g=>g.live && !g.sides.includes(id) && !g.sides.includes(departing));
  const [missing]=independent.sides;
  const fixture=sheet(missing).fixture;
  assert.equal(fixture,independent.id);
  for(let i=0;i<5;i++){
    if(i)at(44+i);
    admin('postpone',{fixture,incident:'incident-'+i});
    if(!i){
      sign('squadSheet',sheet(id))();
      sign('founderExit',{version:'1'})();
      assert.throws(()=>sign('squadSheet',sheet(id))());
      for(let n=8;n<=42;n+=2)kick(n);
    }
  }
  assert.throws(()=>admin('void',{fixture,incident:'early'}));
  office().starters.sign({id:missing},'squadSheet',sheet(missing),true);
  at(50);admin('void',{fixture,incident:'verified-disruption'});
  kick(50);
  const view=league.view();
  assert.deepEqual(view.exits.map(e=>e.kind),['disbanded','withdrawn']);
  assert.equal(view.games.find(g=>g.id===fixture).final.kind,'no-contest');
  assert.equal(view.sorted.flat().find(r=>r.club===missing).required,15);
  assert.equal(view.earned,8000);
  at(52);pay(league);
  const reserve='incoming';
  db.prepare("INSERT INTO founder_entries(club,ticket,applied,route,state,rank) VALUES(?,?,1,'manual','ranked',81)").run(reserve,reserve);
  db.prepare('INSERT INTO office_clubs VALUES(?,?,?,?)').run(reserve,reserve,reserve,'{}');
  const final=admin('close');
  assert.equal(final.retained,14392000);
  const next=final.moves.pairs.flatMap(p=>[...p.upper,...p.lower]);
  assert.ok(!next.includes(id) && !next.includes(departing));
  assert.ok(final.moves.pairs.some(p=>p.lower.includes(reserve)));
});
