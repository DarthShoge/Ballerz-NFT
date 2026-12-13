import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {benefit,coverage,founders} from '../src/founder-admission.js';

const day=86400000,token=n=>n.toString(16).padStart(64,'0');
function harness(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE office_clubs(id TEXT PRIMARY KEY,doc TEXT)');
  let now=1800000000000;
  const ledger={pools:new Map(),seats:new Map()};
  const office=founders(db,()=>now,{ledger:()=>ledger});
  const {admin,view}=office;
  const cmd=(id,action,params={})=>office.signed({id},action,{version:view(id)?.version,...params});
  function apply(id,route='credential'){
    db.prepare('INSERT INTO office_clubs VALUES(?,?)').run(id,JSON.stringify({id,owner:id}));
    cmd(id,'founderApply',{route});
  }
  function review(id,action,extra={}){
    const r=admin({action:'queue'}).find(c=>c.club===id);
    return admin({...r,action,...extra});
  }
  const verify=(id,n,group=n)=>review(id,'verify',{person:token(n),controller:token(group)});
  function fund(id){
    for(const [purpose,available] of [['founderStarter',4750000],['founderWage',250000],['founderKit',250000],['prize',2700000]])
      ledger.pools.set(id+purpose,{id:id+purpose,club:id,source:'initial',purpose,available,escrow:available,paid:0});
  }
  const admit=(round,seat='seat',returning=false,delay=4*day)=>admin({action:'invite',round,seat,returning,starts:now+delay});
  const accept=o=>cmd(o.club,'founderAccept',{token:o.token});
  const advance=ms=>{now+=ms;admin({action:'queue'});};
  return {db,admin,view,apply,review,verify,cmd,fund,admit,accept,advance,ledger,office};
}
test('100,001 ranks, exact whole-unit credits and lifetime totals',()=>{
  let total=0,previous=250000;
  for(let rank=1;rank<=100000;rank++){
    const b=benefit(rank);assert.ok(b.presentation<=previous);
    total+=b.presentation;previous=b.presentation;
  }
  assert.equal(total,12500000000);
  assert.equal(benefit(1).presentation,250000);
  assert.equal(previous,0);assert.equal(benefit(100001),null);assert.throws(()=>benefit(0));
});
test('registration freezes across verification delay, shared household alone cannot link, appeal and exact final place',t=>{
  const {db,apply,verify,review,cmd,advance,view,admin,office}=harness(t);
  apply('a','manual');apply('b');
  const first=view('a').applied;
  review('a','checking');verify('b',2);advance(8*day);
  assert.equal(view('b').rank,null);
  verify('a',1);
  assert.equal(view('a').applied,first);assert.equal(view('a').rank,1);assert.equal(view('b').rank,2);
  assert.throws(()=>review('b','link',{related:'a',basis:'household'}));
  apply('c');verify('c',1,3);
  assert.equal(view('c').state,'denied');
  cmd('c','founderAppeal');
  assert.throws(()=>verify('c',1,3));
  verify('c',3);
  assert.equal(view('c').rank,3);
  assert.deepEqual(office.summary(),{appeals:1,upheld:0,overturned:1});
  apply('d');verify('d',4,3);
  assert.equal(view('d').state,'denied');
  advance(3*day);assert.throws(()=>cmd('d','founderAppeal'));
  assert.ok(!JSON.stringify(admin({action:'queue'})).includes(token(3)));
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM founder_entries').all()).includes(token(3)));
  db.prepare("UPDATE founder_entries SET rank=99999 WHERE club='c'").run();
  apply('e');verify('e',5);apply('f');verify('f',6);
  assert.equal(view('e').rank,100000);assert.equal(view('e').credit,0);
  assert.equal(view('f').state,'limit');assert.equal(view('f').rank,null);
});
test('unfunded or out-of-order invitations fail, expiry preserves first rank and needs a fresh opt-in',t=>{
  const {apply,verify,cmd,advance,view,admit,fund,accept,ledger}=harness(t);
  apply('a');apply('b');verify('b',2);verify('a',1);
  fund('b');assert.throws(()=>admit('r1'),/Fund/);
  fund('a');assert.throws(()=>admit('r1','s',false,3*day-1));
  const first=admit('r1','s',false,8*day);
  assert.equal(first.club,'a');
  assert.equal(view('a').started,false);
  assert.throws(()=>accept({...first,token:'tampered'}));
  advance(3*day);
  assert.throws(()=>accept(first));
  assert.equal(view('a').remaining,15);assert.equal(view('a').ready,false);
  const second=admit('r1','s',false,5*day);
  assert.equal(second.club,'b');
  ledger.pools.get('bfounderKit').available=0;assert.throws(()=>accept(second));
  fund('b');accept(second);assert.throws(()=>accept(second));
  cmd('a','founderReady');
  const next=admit('r2');accept(next);
  assert.equal(view('a').credit,250000);
  assert.equal(view('a').remaining,14);
  ledger.pools.get('afounderStarter').source='sponsor';
  assert.equal(coverage(ledger,'a',1,true),false);
});
test('15 offered seasons count once, voluntary absence counts and unavailable terms extend the calendar',t=>{
  const {apply,verify,cmd,advance,view,admit,fund,accept,admin}=harness(t);
  apply('a');verify('a',1);fund('a');
  accept(admit('first'));
  assert.throws(()=>admit('overlap','s',true));
  advance(52*day);
  const cancelled=admit('cancel','s',true);
  admin({action:'unavailable',token:cancelled.token,club:'a'});
  assert.equal(view('a').remaining,14);
  for(let i=2;i<=15;i++){
    const o=admit('season-'+i,'s',true);
    if(i===7)cmd('a','founderSkip',{token:o.token});
    else accept(o);
    assert.equal(view('a').remaining,15-i);
    advance(52*day);
  }
  assert.throws(()=>admit('extra','s',true));
  assert.equal(view('a').history.length,16);
  assert.equal(view('a').remaining,0);
});
test('late control link, hold release, one provisional entry, correction and seven-day limits',t=>{
  const {apply,verify,review,cmd,advance,view,admit,fund,accept,admin,office}=harness(t);
  for(const [i,id] of ['a','b'].entries()){
    apply(id);verify(id,i+1);fund(id);accept(admit('one',id));
  }
  const fixture=()=>admin({action:'fixture',clubs:['a','b']});
  const draw=(club,title,ref)=>admin({action:'draw',title,club,ref,amount:7000});
  const settle=(ref,won)=>admin({action:'settle',ref,won});
  fixture();draw('a','wing','a1');draw('b','wing','b1');
  review('b','link',{related:'a',basis:'transfer-authority'});
  assert.throws(fixture);assert.equal(view('b').claims[0].status,'released');
  assert.equal(view('a').claims[0].provisional,1);
  assert.throws(()=>settle('a1',true));
  assert.throws(()=>draw('b','keeper','b2'));
  cmd('b','founderAppeal');review('b','decide',{controller:token(2)});
  assert.equal(view('b').rank,2);assert.equal(view('b').used,1);
  assert.equal(view('a').claims[0].provisional,0);
  fixture();draw('b','wing','b3');settle('b3',true);assert.throws(()=>settle('b3',true));
  draw('b','keeper','b4');settle('b4',true);assert.throws(()=>draw('b','third','b5'));
  office.rotation('b',false);assert.throws(fixture);
  review('b','decide',{controller:token(4),person:token(4)});
  assert.throws(()=>draw('b','third','b5'));
  advance(7*day-1);assert.throws(()=>draw('b','third','b5'));
  advance(1);draw('b','third','b5');settle('b5',false);
  assert.equal(view('b').rank,2);
});

test('out-of-order duplicates cannot bid or recycle a credential through a sale',t=>{
  const {admin,apply,verify,review,office,view,advance}=harness(t);
  apply('a');apply('b');verify('b',1,2);verify('a',1);
  assert.equal(view('b').state,'denied');
  const draw=club=>admin({action:'draw',club,ref:'claim',title:'keeper',amount:1000});
  assert.throws(()=>draw('b'));
  advance(3*day);draw('a');office.rotation('a',false);
  assert.equal(view('a').claims[0].status,'released');
  assert.throws(()=>admin({action:'settle',ref:'claim',won:true}));
  assert.throws(()=>review('a','decide',{controller:token(3)}));
  review('a','decide',{controller:token(3),person:token(3)});
  apply('c');verify('c',1,8);assert.equal(view('c').state,'denied');
  advance(3*day);apply('d');verify('d',4,3);assert.equal(view('d').state,'denied');
});
test('funded schedules require a shared accepted season and expire even when the next offer is skipped',t=>{
  const {apply,verify,cmd,advance,admit,accept,admin,fund,view}=harness(t);
  for(const [i,id] of ['a','b'].entries()){
    apply(id);verify(id,i+1);fund(id);accept(admit('first',id,false,3*day));
  }
  const start=view('a').history[0].starts;
  const schedule=kickoff=>admin({action:'fixture',clubs:['a','b'],kickoff});
  assert.throws(()=>schedule(start-1));schedule(start);
  assert.throws(()=>schedule(start+52*day));
  advance(52*day);
  const next=admit('second','a',true,3*day);
  cmd('a','founderSkip',{token:next.token});
  schedule(start+51*day);
  advance(3*day);
  assert.throws(()=>schedule(start+51*day));assert.equal(view('a').frozen,true);
});
test('confirmed common control cannot consume an outstanding provisional bid',t=>{
  const {apply,verify,review,view,admin}=harness(t);
  apply('a');apply('b');verify('a',1);verify('b',2);
  review('b','link',{related:'a',basis:'transfer-authority'});
  const entry=admin({action:'draw',club:'b',ref:'bid',amount:500,title:'winger'});
  assert.equal(entry.provisional,1);
  review('b','decide',{controller:token(1)});
  assert.equal(view('b').claims[0].status,'released');
  assert.throws(()=>admin({action:'settle',ref:'bid',won:true}));
});

test('match service rechecks the actual control groups and funded season at accrual',t=>{
  const {apply,verify,review,admit,accept,admin,fund,view,ledger,advance,office}=harness(t);
  const clubs=['11111111111111111111111111111111','11111111111111111111111111111112'];
  for(const [i,id] of clubs.entries()){
    apply(id);verify(id,i+1);fund(id);accept(admit('first',String(i)));
  }
  const kickoffAt=view(clubs[0]).history[0].starts;
  const sides=admin({action:'fixture',clubs,kickoff:kickoffAt}).map((s,i)=>({...s,pool:'p'+i}));
  ledger.pools.set('p0',{book:'test',club:clubs[0],id:'p0',purpose:'appearance',unit:8000});
  const state={budgetApproval:{sides,fixture:'f',book:'test'},schedule:{deadlineAt:10,kickoffAt},
    plans:[{},{}],receivedAt:[1,2],result:{engineVersion:'pilot',score:[1,0]}};
  const pay=()=>office.appearance(state,'f',0);
  assert.throws(pay);advance(4*day);assert.equal(pay().amount,8000);
  const original=sides[1].group;
  sides[1].group='forged';assert.throws(pay);sides[1].group=original;
  review(clubs[1],'link',{related:clubs[0],basis:'transfer-authority'});
  assert.throws(pay);
});

test('voluntary handover cannot extend an offered season or move historical wins to the buyer group',t=>{
  const {apply,verify,review,admin,office,fund,admit,accept,advance,view,db}=harness(t);
  apply('a');verify('a',1);fund('a');accept(admit('first'));
  advance(52*day);admit('next','s',true);
  for(const ref of ['one','two']){
    admin({action:'draw',club:'a',title:ref,ref,amount:1000});
    admin({action:'settle',ref,won:true});
  }
  office.rotation('a',false);
  assert.equal(view('a').used,2);
  assert.equal(view('a').history[0].status,'skipped');
  review('a','decide',{controller:token(3),person:token(3)});
  assert.equal(view('a').slots,0);
  apply('b');verify('b',2);
  review('b','link',{related:'a',basis:'transfer-authority'});
  assert.equal(admin({action:'draw',club:'b',title:'third',ref:'three',amount:1000}).provisional,1);
  const original=db.prepare("SELECT controller FROM founder_draws WHERE ref='three'").get();
  review('b','decide',{controller:token(2)});
  assert.equal(view('b').claims[0].status,'released');
  assert.equal(db.prepare("SELECT controller FROM founder_draws WHERE ref='three'").get().controller,original.controller);
});
test('a manager-initiated pending sale does not excuse a missed deadline',t=>{
  const {apply,verify,db,advance,admit,accept,fund,view}=harness(t);
  apply('a');verify('a',1);fund('a');accept(admit('first'));
  advance(52*day);admit('next','s',true);
  db.prepare('UPDATE office_clubs SET doc=?').run(JSON.stringify({owner:'a',pending:{recovery:false}}));
  advance(3*day);
  assert.equal(view('a').used,2);
  assert.equal(view('a').history[0].status,'expired');
});

test('arrears prevent a new or pending arrival, preserve release, and clear on final repayment',t=>{
  const {db,apply,verify,admin}=harness(t);
  apply('town');verify('town',1);
  const draw=ref=>admin({action:'draw',club:'town',ref,title:ref,amount:5000});
  draw('earlier');
  db.exec(`CREATE TABLE world_clock(id INTEGER,start_at INTEGER);
    INSERT INTO world_clock VALUES(1,1800000000000);
    CREATE TABLE wage_closings(club TEXT,year INTEGER,arrears TEXT);
    INSERT INTO wage_closings VALUES('town',1,'1');`);
  assert.throws(()=>draw('later'));
  assert.throws(()=>admin({action:'settle',ref:'earlier',won:true}));
  admin({action:'settle',ref:'earlier',won:false});
  db.exec("UPDATE wage_closings SET arrears='0'");
  draw('later');admin({action:'settle',ref:'later',won:true});
});
