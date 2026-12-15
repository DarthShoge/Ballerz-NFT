import {registeredTitle,verifiedLoanTitle} from '../src/loan-review.js';
import {clubVault} from '../src/club-vault.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {PublicKey} from '@solana/web3.js';
import {stock,clubStock,draw,digest,drawWinner,quote,replace} from '../src/starter-stock.js';
import {starterDesk} from '../src/starter-desk.js';
import {legalXI,allowance,lineup} from '../src/squad-cover.js';
import {appearanceSides} from '../src/appearance-rewards.js';
import {wageAllocation} from '../src/founder-admission.js';
import {createHash} from 'node:crypto';

const day=86400000,seed='8'.repeat(64),secret='e'.repeat(64);
const pk=id=>String(new PublicKey(Buffer.from(digest(id),'hex')));
function setup(t,count=2){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE office_clubs(id TEXT PRIMARY KEY,doc TEXT)');
  let now=1800000000000;
  const ledger={pools:new Map(),claims:new Map(),receipts:[]};
  const eligibility=new Map(),entries=[];
  for(let i=0;i<count;i++){
    const club='club'+i;
    db.prepare('INSERT INTO office_clubs VALUES(?,?)').run(club,JSON.stringify({id:club,owner:'owner'+i,name:'Club '+i}));
    entries.push({club,tier:i%2?'upper':'lower'});
    eligibility.set(club,{group:'control'+i,left:5000000});
    ledger.pools.set(club,{club,unit:8000,purpose:'appearance',available:80000,book:'book'});
  }
  const admission={recruitment:id=>eligibility.get(id),fixture:sides=>sides.map(club=>({club,group:eligibility.get(club).group}))};
  const make=()=>starterDesk(db,()=>now,admission,{ledger:()=>ledger});
  const desk=make(),{admin,view}=desk;
  const act=(id,action,p={},owner=true)=>desk.sign({id,owner:'owner'+id.slice(4)},action,{version:view(id).version,...p},owner);
  const open=(patch={})=>admin({action:'open',id:'pilot',year:1,entries,seed,commit:digest('reveal',secret),...patch});
  const bid=(id,option='option-3')=>{
    const v=view(id),p=v.pool.find(x=>x.id===option);
    const out=v.offer.find(x=>x.position===p.position).id;
    act(id,'squadBid',{round:v.draw.id,out,option,terms:p.terms[out].hash});
  };
  const submit=id=>{
    const s=view(id).sheet;
    act(id,'squadSheet',{fixture:s.fixture,xi:s.xi.map(x=>x.id).join(',')},false);
  };
  const publish=()=>admin({action:'publish',id:'pilot',secret});
  const schedule=(id,delay=day)=>admin({action:'schedule',id,sides:['club0','club1'],year:1,deadline:now+delay,pools:['club0','club1']});
  return {desk,db,entries,act,ledger,eligibility,admin,view,bid,open,publish,submit,make,schedule,tick:ms=>{now+=ms;}};
}
test('80 simultaneous affordable squads, 32 extra named players, equal starting, reserve, age and scouting profiles',t=>{
  const {squads,pool}=stock(),all=[...squads.flat(),...pool];
  assert.equal(all.length,1472);
  for(const key of ['name','id'])assert.equal(new Set(all.map(p=>p[key])).size,1472);
  const {open,entries,view}=setup(t,80);
  const r=open();
  assert.deepEqual(r.order,draw(seed,entries.map(x=>x.club).reverse()));
  assert.notDeepEqual(r.order,draw('9'.repeat(64),r.order));
  const signature=squad=>squad.map(({position,ability,age,range})=>[position,ability,age,range]);
  for(const [i,id] of r.order.entries()){
    const v=view(id);
    assert.equal(v.offer[0].id,squads[i][0].id);
    assert.deepEqual(signature(v.offer),signature(squads[0]));
    assert.equal(v.offer.filter(p=>p.position==='GK').length,2);
    assert.ok(legalXI(v.offer.slice(0,11)));
    assert.deepEqual(v.quote,{fee:3800000,wage:107600,remaining:1092400});
  }
  assert.throws(()=>replace(squads[0],squads[0][1].id,pool[0]));
  assert.throws(()=>quote([...squads[0].slice(0,17),squads[0][0]]));
  assert.throws(()=>replace(squads[0],squads[0][0].id,{...pool[0],fee:5000000}));
});
test('control groups, binding choice, grant and calendar boundaries, delayed result and one winner',t=>{
  const {open,eligibility,view,admin,publish,bid,act,tick,make,schedule}=setup(t);
  eligibility.get('club1').group='control0';assert.throws(()=>open());eligibility.get('club1').group='control1';
  const r=open();assert.equal(r.closes-r.opens,2*day);
  assert.throws(()=>open({id:'reroll'}));
  const before=view('club0').offer;
  assert.throws(()=>act('club0','squadBid',{round:'pilot',option:'option-3',out:before[9].id,terms:'wrong'}));
  eligibility.get('club0').left=4000000;assert.throws(()=>bid('club0'));
  eligibility.get('club0').left=5000000;
  bid('club0','option-0');bid('club0');
  assert.equal(view('club0').draw.choice,'option-3');
  tick(2*day-1);bid('club1');assert.throws(publish);
  tick(1);assert.throws(()=>bid('club0'));
  assert.throws(()=>admin({action:'publish',id:'pilot',secret:'wrong'}));
  tick(day);
  const result=publish();
  assert.throws(publish);
  assert.equal(result.deadline-r.opens,4*day);
  assert.throws(()=>schedule('too-early',day-1));
  const winner=drawWinner(digest('lottery',seed,secret),'option-3',r.order);
  assert.deepEqual(result.results,[{option:'option-3',contenders:['club0','club1'],winner}]);
  const loser=r.order.find(x=>x!==winner);
  const lost=make().view(loser);
  assert.equal(lost.draw.hold,0);
  assert.equal(lost.quote.fee,3800000);
  assert.equal(view(winner).quote.fee,4550000);
  assert.ok(!result.remaining.includes(before[9].id));
  assert.equal(view(winner).draw.ready,false);
  assert.throws(()=>admin({action:'confirm',club:winner}));
});
test('a signed prospect choice binds names, the quoted full cost and current authority',t=>{
  const {open,view,act}=setup(t);
  open();
  const club='club0';
  const {offer,pool}=view(club);
  const option=pool.find(x=>x.id==='option-3'),out=offer.find(x=>x.position===option.position);
  const q=option.terms[out.id];
  const params={round:'pilot',out:out.id,option:option.id,terms:q.hash,incoming:option.name,outgoing:out.name,
    fee:String(q.fee),wages:String(q.wage),total:String(q.fee+q.wage)};
  for(const field of Object.keys(params)){
    assert.throws(()=>act(club,'squadChoice',{...params,[field]:'wrong'}));
    assert.equal(view(club).draw.hold,0);
  }
  assert.throws(()=>act(club,'squadChoice',params,false));
  act(club,'squadChoice',params);
  assert.equal(view(club).draw.hold,q.fee+q.wage);
  assert.equal(view(club).draw.selectedOut,out.id);
});

test('title and matching wage receipts are required before replacement stock is released',t=>{
  const {open,bid,tick,publish,view,ledger,admin,act,desk}=setup(t);
  open();bid('club0');tick(2*day);publish();
  const names=view('club0').offer.map(x=>x.id);
  const titles=Object.fromEntries(names.map(id=>[id,pk(id)]));
  assert.throws(()=>admin({action:'catalogue',titles:{'bound-reserve':pk('forged')}}));
  admin({action:'catalogue',titles});
  assert.throws(()=>admin({action:'catalogue',titles}));
  const v=view('club0');
  const terms={round:'pilot',order:v.draw.orderHash,fee:'4550000',wages:String(v.quote.wage)};
  assert.throws(()=>act('club0','squadApprove',{...terms,fee:'1'}));
  act('club0','squadApprove',terms);
  assert.throws(()=>act('club0','squadApprove',terms));
  const confirm=()=>admin({action:'confirm',club:'club0'});
  const progress=()=>view('club0').draw.settlement;
  assert.equal(progress().length,18);
  assert.ok(progress().every(row=>!row.title && !row.wage));
  for(const p of v.offer){
    const reference=String(new PublicKey(createHash('sha256').update(JSON.stringify(['founder-product','club0','founderStarter',p.mint])).digest()));
    ledger.pools.set(p.id,{purpose:'founderStarter',club:'club0'});
    ledger.claims.set(reference,{action:'pay',id:p.id,amount:p.fee,signature:p.id});
    if(p===v.offer[0]){
      ledger.receipts.push({signature:p.id,delivery:v.offer[1].mint});
      assert.equal(progress()[0].title,false);
      ledger.receipts.pop();
    }
    ledger.receipts.push({signature:p.id,delivery:p.mint});
    assert.throws(confirm);
    const recipient=pk('payroll');
    if(p===v.offer[0]){
      const wage={club:'club0',recipient,purpose:'founderWage',amount:p.wage};
      for(const [club,year] of [['club0',2],['club1',1]]){
        ledger.receipts.push({...wage,club,id:wageAllocation(club,recipient,p.wage,{mint:p.mint,year})});
        assert.deepEqual(progress()[0],{player:p.id,title:true,wage:false});
        ledger.receipts.pop();
      }
    }
    ledger.receipts.push({club:'club0',recipient,purpose:'founderWage',amount:p.wage,
      id:wageAllocation('club0',recipient,p.wage,{mint:p.mint,year:1})});
  }
  assert.ok(progress().every(row=>row.title && row.wage));
  confirm();assert.throws(confirm);
  assert.equal(desk.marketTitle('club0','option-3'),pk('option-3'));
  assert.equal(view('club0').draw.remaining.length,32);
});
test('mass retirement under a transfer ban permits only registered promotions including keeper cover',t=>{
  const {view,act,admin,desk,db}=setup(t);
  const id='club0',v=view(id),players=v.players.map(p=>p.id);
  db.exec("CREATE TABLE wage_closings(club TEXT,year INTEGER,arrears TEXT); INSERT INTO wage_closings VALUES('club0',1,'500')");
  for(const p of [...v.academy,...v.players])assert.throws(()=>desk.marketTitle(id,p.id));
  admin({action:'retiring',club:id,players});assert.equal(view(id).projected,false);
  admin({action:'retire',club:id,players});assert.equal(view(id).legal,false);
  assert.throws(()=>act(id,'squadPromote',{player:view('club1').academy[0].id}));
  for(const p of v.academy){
    act(id,'squadPromote',{player:p.id});
    assert.throws(()=>desk.marketTitle(id,p.id));
    assert.throws(()=>act(id,'squadPromote',{player:p.id}));
  }
  assert.equal(view(id).legal,true);assert.equal(view(id).players.filter(x=>x.position==='GK').length,2);
});
test('only injury-proven positional cover with 13 registered permits the two extra fixtures',()=>{
  const list=clubStock('a'),keepers=list.filter(p=>p.position==='GK');
  const injury=Object.fromEntries(keepers.map(p=>[p.id,'injury']));
  const used={normal:4,injury:1};
  assert.equal(allowance(list.slice(0,12),injury,used).eligible,false);
  assert.equal(allowance(list.slice(0,13),injury,used).charge,'injury');
  assert.equal(allowance(list,injury,{...used,injury:2}).eligible,false);
  assert.equal(allowance(list,{...injury,[keepers[0].id]:'suspended',[keepers[1].id]:'suspended',[list[2].id]:'injury'},used).eligible,false);
  const gaps=Object.fromEntries(list.filter(p=>p.position==='DF').map(p=>[p.id,'injury']));
  assert.equal(allowance(list,gaps,{normal:0,injury:0}).eligible,false);
  assert.equal(lineup(list,injury,'a').xi[0].kind,'stand-in');
  assert.notEqual(lineup(list,injury,'b').xi[0].id,lineup(list,injury,'a').xi[0].id);
});
test('late absences in a signed 4-3-3 use the same funded cover limit and cannot be charged twice',t=>{
  const {open,publish,tick,admin,schedule,view,act,submit}=setup(t);
  open();tick(2*day);publish();
  const club='club0';
  const forwards=view(club).players.filter(p=>p.position==='FW').map(p=>p.id);
  for(let n=1;n<=7;n++){
    const id='tactic-'+n;
    schedule(id);
    admin({action:'fit',club,players:forwards});
    const {fit}=view(club).sheet;
    const xi=['GK','DF','MF','FW'].flatMap((pos,i)=>fit.filter(p=>p.position===pos)
      .slice(0,[1,4,3,3][i]).map(p=>p.id));
    const p={formation:'4-3-3',tactic:'press',fixture:id,xi:xi.join(',')};
    act(club,'squadTactics',p);act(club,'squadTactics',p);
    submit('club1');
    admin({action:'injury',club,players:forwards.slice(0,2)});
    assert.throws(()=>act(club,'squadTactics',p));
    tick(day);
    const state=admin({action:'play',id});
    assert.equal(state.kickoffCover[0].need,1);
    assert.equal(state.kickoffCover[0].charge,n<=4?'normal':n<=6?'injury':null);
    assert.equal(state.plans[0].formation,p.formation);
    assert.equal(state.plans[0].xi.filter(x=>x.startsWith('ai-')).length,1);
    assert.deepEqual(appearanceSides(state),n<=6?[0,1]:[1]);
    assert.throws(()=>admin({action:'play',id}));
    assert.equal(view(club).history.length,n);
  }
});

test('seven league kickoffs bill cover once at lock and leave the opposing club independently eligible',t=>{
  const {open,publish,tick,admin,schedule,view,submit,desk}=setup(t);
  open();tick(2*day);publish();
  const list=view('club0').players;
  admin({action:'injury',club:'club0',players:list.filter(p=>['GK','FW'].includes(p.position)).slice(0,5).map(p=>p.id)});
  for(let n=1;n<=7;n++){
    const id='league-'+n;schedule(id);
    submit('club0');submit('club0');submit('club1');tick(day);
    assert.throws(()=>submit('club0'));
    desk.due();assert.throws(()=>admin({action:'play',id}));
    const state=admin({action:'result',id});
    assert.equal(state.kickoffCover[0].need,2);
    assert.deepEqual(appearanceSides({...state,kickoffCover:undefined}),[]);
    assert.deepEqual(appearanceSides({...state,kickoffCover:[{eligible:true,need:3,charge:'normal'},state.kickoffCover[1]]}),[1]);
    assert.deepEqual(appearanceSides(state),n<=6?[0,1]:[1]);
    assert.equal(view('club0').history.at(-1).completion,n<=6);
    assert.equal(view('club1').history.at(-1).completion,true);
  }
});
test('free cup requires explicit sheet, is replay safe and never qualifies for paid fixtures',t=>{
  const {view,act,admin,submit,tick,desk}=setup(t);
  const id='club0';act(id,'squadFree',{offer:view(id).free});
  assert.equal(view(id).sheet.receipt,undefined);
  submit(id);tick(2*day);desk.due();
  const state=admin({action:'result',id:view(id).sheet.fixture});
  assert.ok(state.result.engineVersion);assert.throws(()=>appearanceSides(state));
  assert.equal(view(id).history[0].completion,false);
});

test('squad and academy IDs cannot be registered as a loan or listed as a Solana title',async t=>{
  const {view,db}=setup(t);
  const team=view('club0');
  const club=clubVault({program:pk('program'),league:pk('league'),bb:pk('bb')},pk('team'));
  for(const player of [team.players[0],team.academy[0],{id:'ai-keeper'}]){
    assert.equal(registeredTitle(db,player.id),undefined);
    await assert.rejects(verifiedLoanTitle(db,{}, {},player.id),/finalized player/);
    assert.throws(()=>club.instruction('list',{rev:1},pk('owner'),{mint:player.id,price:1,expiry:100}));
  }
});
test('a disputed pair cannot block an independent kickoff or double-count cover after correction',t=>{
  const {open,tick,publish,schedule,admin,submit,eligibility,desk,view}=setup(t,4);
  open();tick(2*day);publish();
  schedule('held');
  admin({action:'schedule',id:'second',deadline:view('club0').sheet.deadline,sides:['club2','club3'],year:1,pools:['club2','club3']});
  submit('club0');submit('club2');tick(day);
  eligibility.get('club1').group='control0';
  assert.throws(()=>desk.due());
  assert.equal(view('club0').history.length,0);
  assert.equal(view('club2').history.length,1);
  eligibility.get('club1').group='control1';desk.due();desk.due();
  assert.equal(view('club0').history.length,1);assert.equal(view('club2').history.length,1);
  assert.deepEqual(appearanceSides(admin({action:'result',id:'held'})),[0]);
});

test('a silent winner cannot block later recruitment or displace the original offer',t=>{
  const {open,bid,tick,publish,view,act}=setup(t);
  open();bid('club0');tick(2*day);publish();
  const next=()=>open({id:'later',later:'pilot',entries:[{club:'club1',tier:'upper'}]});
  assert.throws(next);tick(day);
  const r=next();
  assert.ok(r.options.includes('option-3'));
  assert.equal(view('club0').quote.fee,3800000);
  assert.equal(view('club0').draw.outcome,'offer expired');
  bid('club1');
  act('club1','squadFree',{offer:view('club1').free});
  assert.ok(view('club1').active);
  assert.equal(view('club1').sheet,null);
});
test('handover blocks prior orders and protects any partial payment from reallocation',t=>{
  const {open,bid,tick,publish,view,act,desk,admin}=setup(t);
  open();bid('club0');tick(2*day);publish();
  admin({action:'catalogue',titles:Object.fromEntries(view('club0').offer.map(p=>[p.id,pk(p.id)]))});
  const v=view('club0');
  const params={round:'pilot',order:v.draw.orderHash,fee:String(v.quote.fee),wages:String(v.quote.wage)};
  act('club0','squadApprove',params);desk.rotate('club0');
  assert.equal(view('club0').draw.recheck,true);
  assert.throws(()=>desk.payment({}, {id:'club0'}, 'option-3','wrong'));
  tick(day);
  const r=open({id:'later',later:'pilot',entries:[{club:'club1',tier:'upper'}]});
  assert.ok(!r.options.includes('option-3'));
  assert.throws(()=>act('club0','squadApprove',{...params,order:'tampered'}));
  act('club0','squadApprove',params);
  assert.equal(view('club0').draw.recheck,false);
});

test('arrears block recruitment without blocking registered academy cover or league entry',t=>{
  const {db,open,bid,view,act,publish,schedule,tick,submit,desk}=setup(t);
  db.exec("CREATE TABLE wage_closings(club TEXT,year INTEGER,arrears TEXT); INSERT INTO wage_closings VALUES('club0',1,'1')");
  open();assert.throws(()=>bid('club0'));
  const reserve=view('club0').academy[0];
  act('club0','squadPromote',{player:reserve.id});
  assert.ok(view('club0').players.find(p=>p.id===reserve.id));
  tick(2*day);publish();schedule('opening');
  submit('club0');tick(day);desk.due();
  assert.ok(view('club0').history[0].completion);
});
