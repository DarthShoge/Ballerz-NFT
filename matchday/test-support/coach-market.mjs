import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {openStore} from '../src/local-store.js';
import {coachConsent} from '../src/coach-market.js';
import {GAME_YEAR_MS as year} from '../src/world-clock.js';
import {setup,activeClub,a,b,g} from './club-office.mjs';

export function scenario(t){
  const start=1711111111000,ctx=setup(t,start);
  const db=ctx.track(new DatabaseSync(ctx.file));
  let now=start;
  const store=ctx.track(openStore(ctx.file,()=>now));
  const ids=new Map([[a,'Ridge Lane'],[b,'Grove Vale'],[g,'Seaside Town']].map(([key,name])=>
    [key,activeClub(ctx,key,name).id]));
  const id=k=>ids.get(k);
  const market=k=>ctx.find(k,id(k)).coachMarket;
  const quote=(k,operation,price,offset=0)=>{
    const row=market(k).cards.flatMap(c=>c.actions).filter(x=>x.operation===operation && (price===undefined||+x.price===price))[offset];
    assert.ok(row,'Expected '+operation);return row;
  };
  const act=(k,...args)=>ctx.act(k,'coachMarket',quote(k,...args),id(k));
  store.worldStart(start);
  const player='northbank-7',mint='career-mint';
  db.prepare('INSERT INTO office_payroll_links VALUES(?,?)').run(id(a),'northbank');
  db.prepare('INSERT INTO office_payroll_links VALUES(?,?)').run(id(b),'eastport');
  for(const [slot,buyer,seller] of [[1,'eastport','northbank'],[2,'northbank','eastport']]){
    const reference='sale-'+slot;
    store.registration.observe({mint,player,genesis:'test',bb:'BB',sponsor:'pilot',terms:{buyer:'wallet-'+slot},reference,seller,buyer});
    store.registration.finalize(reference,{slot,position:0,effectiveAt:start},()=>start);
  }
  store.careers.enrol(mint,1,40);
  assert.throws(()=>coachConsent(db,player,true));
  ctx.advance(year);now+=year;
  assert.equal(store.careers.settleDue(),1);
  assert.equal(store.careers.settleDue(),0);
  assert.equal(market(a).cards.length,0);
  coachConsent(db,player,true);
  return {ctx,db,id,ids,market,quote,act,player,store};
}
