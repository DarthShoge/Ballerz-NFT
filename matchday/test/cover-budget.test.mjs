import test from 'node:test';
import assert from 'node:assert/strict';
import {wages,costOptions,headroom,banLine,sourceBalance} from '../public/cover-budget.js';
import {accrueLoanWages} from '../src/loan-wages.js';
import {GAME_WEEK_MS} from '../src/world-clock.js';

const now=1000000;
function sample(){
  const f={balance:50000,reserved:2000,committed:3000,available:45000,expires:1075,arrears:0,status:'eligible'};
  const club={id:'mine',rev:'1',role:'owner',cash:f,squad:{version:'A',incoming:'eligible'}};
  const offer={price:1234,wages:3001,total:4235,canRespond:true,terms:{seller:'other',until:'1080000',price:'1234',wage:'3001'}};
  const market={wallet:'A',club:'mine',rev:'1',squad:'A',now,listings:[offer]};
  const office={wallet:'A',now:now-5,clubs:[club]};
  return {club,offer,market,office,f};
}
const free=({club,market,offer,office},at=now)=>headroom(club,market,offer,at,office);
test('cover forecast only uses a current verified owner snapshot, net of commitments once',()=>{
  const s=sample();
  s.f.receipts=[{amount:90000}];
  s.club.wallet={restricted:50000};
  s.club.prizes=300000;
  const before=structuredClone(s);
  for(let i=0;i<5;i++)assert.equal(free(s),45000);
  assert.deepEqual(s,before);
  assert.equal(free(s,now+59994),45000);
  assert.equal(free(s,now+59995),null);
  assert.equal(free(s,now-1),null);
});
test('stale, foreign or inconsistent balances, appointments and offers never yield funds',()=>{
  for(const [key,changes] of Object.entries({
    club:[{role:'manager'},{frozen:true},{id:'other'},{rev:'2'},{cash:null}],
    office:[{wallet:'B'},{clubs:[]},{now:now+1}],
    f:[{reason:'Reconcile'},{balance:60000},{pending:true},{expires:1000},{expires:undefined},
      {committed:undefined},{reserved:-1},{available:NaN},{status:'awaiting reconciliation'},{arrears:1}],
    market:[{blocked:'Suspended'},{squad:'B'},{listings:[]},{club:'other'}],
    offer:[{canRespond:false},{selected:true},{price:2},{wages:1234},{total:1299}]
  }))for(const change of changes){
    const s=sample();
    Object.assign(s[key],change);
    assert.equal(free(s),null,key+JSON.stringify(change));
  }
  const s=sample();
  s.offer.terms.until=String(now);assert.equal(free(s),null);
  s.offer.terms.until='1090000';s.club.squad.recruitment={season:'demo'};assert.equal(free(s),null);
  assert.equal(wages([{wage:0},{wage:3000}]),3000);
  assert.equal(wages([{wage:3000},{}]),null);
  assert.equal(wages([{wage:Number.MAX_SAFE_INTEGER},{wage:3000}]),null);
});
test('borrowed cost rounds once across the term and matches the wage accounting fraction',()=>{
  const params={price:62000,annual:3001,weeks:4,share:50};
  for(const weeks of [1,2,4,8,13,26,52])for(const share of [0,25,50,75,100]){
    const r=costOptions({...params,weeks,share});
    const [loan]=accrueLoanWages({parent:'p',borrower:'b',startAt:0,borrowerWageBps:share*100,
      parentWageBps:10000-share*100},weeks*GAME_WEEK_MS,[{startAt:0,annualBB:3001}],[]);
    assert.equal(r.borrowed,Number(loan.wholeBB)+Number(loan.remainder!=='0'));
    assert.equal(r.purchase,65001);
  }
  for(const patch of [{annual:null},{price:0},{price:Number.MAX_SAFE_INTEGER},{share:110},{weeks:53},{share:1.3}])
    assert.equal(costOptions({...params,...patch}),null);
});
test('partial repayment cannot lift a ban or turn refunded reserves into funds twice',()=>{
  for(const n of [75000,1]){
    const s=sample();
    s.f.arrears=n;s.club.squad.incoming='banned';
    assert.equal(free(s),null);
    assert.match(banLine('banned',n),/Partial payment/);
  }
  assert.match(banLine('awaiting reconciliation',0),/Check/);
  assert.match(banLine('eligible',0),/No recorded/);
  const entry={source:'club',funded:'12500',remitted:'4000',refunded:'1000'};
  assert.equal(sourceBalance(entry),7500n);
  assert.equal(sourceBalance({...entry,source:'bursary',refunded:'8500'}),0n);
  for(const patch of [{source:'grant'},{refunded:'8501'},{funded:'12.5'},{remitted:'-1'},{refunded:undefined}])
    assert.equal(sourceBalance({...entry,...patch}),null);
});
