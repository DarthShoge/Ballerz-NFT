import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,YEAR,hash,identity,verifyDraw} from '../src/paid-term.js';
import {termWorld} from './term-world.mjs';

test('full funded ceiling renews once, late or partial funding cannot beat the cutoff',()=>{
 const {a,b,time,send,title,amount,cash}=termWorld();
 const {api,read,ix,quote,end}=title();
 assert.equal(amount(api.vault),1);
 time(end-DAY);
 quote();
 assert.equal(read().end,end+2*DAY);
 send(ix('approve',{amount:5199}),[a],true);
 send(ix('approve',{amount:100001}),[a],true);
 send(ix('approve',{manager:b.publicKey,amount:5200}),[b],true);
 const approval=ix('approve',{amount:5500});
 send(approval,[a]);send(approval,[a],true);
 assert.equal(cash(a),94500);
 time(end);
 quote(6000);
 assert.equal(read().end,end+3*DAY);
 assert.equal(cash(a),100000);
 send(ix('approve',{amount:6500}),[a]);
 quote(5800);
 send(ix('settle'),[],true);
 time(read().end);
 send(ix('approve',{amount:5800}),[a],true);
 const settle=ix('settle');
 send(settle);send(settle,[],true);
 assert.equal(read().end,end+3*DAY+YEAR);
 assert.equal(amount(api.reserve),5800);assert.equal(cash(a),94200);assert.equal(amount(api.funds),0);
 assert.equal(amount(api.vault),1);
});

test('relayed expiry, public contested draw, rollback on misdirected refund and replay',()=>{
 const {a,b,league,caller,time,send,title,amount,cash}=termWorld();
 const {api,read,ix,quote,end,seed,commit,claim}=title();quote();
 const late=ix('approve',{amount:5200});
 time(end);send(late,[a],true);
 const release=ix('settle');
 send(release,[league],false,caller);send(release,[league],true,caller);
 assert.equal(amount(api.pool),1);assert.equal(amount(api.vault),0);
 send(claim(a),[a]);
 send(claim(b,{group:identity('group','eastport')}),[b],true);
 send(claim(b),[b]);
 assert.equal(cash(a),94800);assert.equal(cash(b),94800);
 const winner=verifyDraw(commit,seed,read().bids,3);
 const draw=ix('draw',{seed,mask:3});
 send(draw,[],true);time(end+DAY);
 send(ix('draw',{seed:hash('other'),mask:3}),[],true);
 const changed=ix('draw',{seed,mask:3});
 changed.keys[winner.manager===String(a.publicKey)?13:10].pubkey=api.reserve;
 send(changed,[],true);assert.equal(amount(api.reserve),0);assert.equal(amount(api.pool),1);
 send(draw);send(draw,[],true);
 assert.equal(read().manager,winner.manager);assert.equal(amount(api.pool),0);assert.equal(amount(api.vault),1);
 assert.equal(read().lockedUntil,end+8*DAY);
 assert.equal(amount(api.reserve),5200);assert.equal(cash(a)+cash(b),194800);
 assert.equal(read().grant,winner.manager===String(a.publicKey)?5000:0);
});

test('refusal releases prepaid funds, no empty restart, seven days and grant restoration survive a delayed claim',()=>{
 const {a,b,time,send,title,amount,cash,club,caller}=termWorld();
 const {api,read,ix,quote,end,seed,claim}=title();
 send(ix('approve',{amount:6000}),[a]);quote();
 time(end);send(ix('settle',{refused:true}));assert.equal(cash(a),100000);
 send(claim(a),[a],true);
 time(end+DAY);send(ix('draw',{seed,mask:0}));assert.equal(read().mode,'waiting');
 const next=hash('next'),commit=hash(next);
 time(end+7*DAY-1);send(claim(a,{commit,amount:4600}),[a],true);
 assert.equal(read().close,0);
 time(end+7*DAY);send(claim(a,{commit,amount:4500}),[a]);
 assert.equal(read().close,end+8*DAY);
 time(end+8*DAY);send(ix('draw',{seed:next,mask:1}));
 assert.equal(read().grant,5000);assert.equal(amount(api.reserve),4500);
 const sale=ix('sale',{...club(b),sale:3000,wages:3800,review:hash('review')});
 time(end+15*DAY-1);send(sale,[a,b],true);
 time(end+15*DAY);send(sale,[a,b]);send(sale,[a,b],true);
 assert.equal(cash(caller),3000);assert.equal(cash(b),93200);assert.equal(read().grant,0);
});

test('two rolling slots across three titles, independent group, withdrawal, loss and exact release',()=>{
 const {a,b,time,send,title,cash}=termWorld();
 const [x,y,z]=[title(),title(),title()];
 for(const row of [x,y,z])row.quote();
 time(x.end);
 for(const row of [x,y,z])send(row.ix('settle'));
 send(x.claim(a),[a]);send(y.claim(a),[a]);
 send(z.claim(a,{group:identity('group','new')}),[a],true);
 send(z.claim(a,{club:identity('club','new')}),[a],true);
 send(y.ix('withdraw',{manager:a.publicKey}),[a]);send(z.claim(a),[a]);
 send(z.claim(b),[b]);time(x.end+DAY);
 send(x.ix('draw',{seed:x.seed,mask:1}));send(y.ix('draw',{seed:y.seed,mask:0}));
 send(z.ix('draw',{seed:z.seed,mask:2}));
 assert.equal(z.read().grant,0);assert.equal(cash(a),94800);
 send(y.claim(a,{commit:hash('next'),amount:5100}),[a]);
 assert.equal(cash(a),89700);
});

test('wrong league, unsigned manager, wrong limit account and attempts to reuse another title all fail closed',()=>{
 const {a,b,time,send,title,club,amount,cash}=termWorld();
 const x=title(),y=title();
 const fake=x.ix('quote',{price:3000,commit:x.commit,proof:hash('new')});
 fake.keys[1].pubkey=b.publicKey;send(fake,[b],true);
 x.quote();y.quote();
 const unsigned=x.ix('approve',{amount:5200});
 unsigned.keys[5].isSigner=false;send(unsigned,[],true);
 time(x.end);
 const release=x.ix('settle');release.keys[9].pubkey=y.api.pool;send(release,[],true);
 assert.equal(amount(x.api.vault),1);send(x.ix('settle'));
 const claim=x.claim(b);claim.keys[9].pubkey=x.api.limit(1,club(a).group);send(claim,[b],true);
 assert.equal(cash(b),100000);assert.equal(amount(x.api.funds),0);
});

test('slots release individually at 168 hours, independent of wage calendar',()=>{
 const {a,time,send,title}=termWorld();
 const x=title(),y=title(),z=title();
 for(const r of [x,y,z])r.quote();
 time(x.end);
 for(const r of [x,y,z])send(r.ix('settle'));
 send(x.claim(a),[a]);send(y.claim(a),[a]);
 time(x.end+DAY);
 send(x.ix('draw',{seed:x.seed,mask:1}));send(z.ix('draw',{seed:z.seed,mask:0}));
 time(x.end+DAY+1);send(y.ix('draw',{seed:y.seed,mask:1}));
 time(x.end+8*DAY-1);
 const next=z.claim(a,{commit:hash('new'),amount:4500});send(next,[a],true);
 time(x.end+8*DAY);send(z.claim(a,{commit:hash('new'),amount:4400}),[a]);
});
