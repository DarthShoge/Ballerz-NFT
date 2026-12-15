import {suggestion} from '../src/club-names.js';
import {randomInt} from 'node:crypto';
import {hash} from '../src/paid-term.js';
import {PublicKey} from '@solana/web3.js';
import {createAssociatedTokenAccountIdempotentInstruction as createATA,createTransferInstruction as transferBB} from '@solana/spl-token';
import {overlappingBids} from './founder-draw.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {treasuryWorld,freshId} from './treasury-world.mjs';
import {founderState} from '../src/treasury.js';
import {termWorld} from './term-world.mjs';
import {DAY} from '../src/paid-term.js';

test('club name suggestions still work after native setup and many successive registrations',()=>{
  randomInt(32000,36400);
  treasuryWorld();
  for(let i=0;i<5000;i++)assert.match(suggestion(),/^[A-Z][a-z]+ [A-Z][a-z]+$/);
});

test('rank and group are consumed once, credits are capped and provider payments freeze through rotation',()=>{
  const {bank,svm,send,create,first,other,a,b,buyer,seller,ix,balance,amount,caller,mintToken,guardian,next,epoch,time}=treasuryWorld(12000000);
  const club=seller.read().id,group=freshId();
  const state=()=>founderState(svm.getAccount(bank.seat(club)).data);
  const grant={club,group,owner:a.publicKey,rank:1,version:0,revision:seller.read().rev};
  const vendor=caller.publicKey;
  send(createATA(bank.worker,bank.account(vendor),vendor,bank.bb));
  create(first,{purpose:'founderStarter',recipient:vendor,amount:5250000,unit:250000});
  create(other,{purpose:'founderKit',recipient:vendor,amount:300000,unit:5000});
  const product=(id,n,founder,reference=freshId(),recipient=vendor)=>['reserve','accrue','pay'].map(action=>
    ix(action,id,{amount:n,recipient,founder,reference}));
  send(product(first,250000,undefined),[],true);
  const activate=bank.membership('activate',grant);
  send(activate,[a]);send(activate,[a],true);
  const duplicate={...grant,club:buyer.read().id,owner:b.publicKey};
  send(bank.membership('activate',{...duplicate,rank:2}),[b],true);
  send(bank.membership('activate',{...duplicate,group:freshId()}),[b],true);
  send(bank.membership('activate',{...duplicate,rank:100000,group:freshId()}),[b]);
  assert.equal(founderState(svm.getAccount(bank.seat(duplicate.club)).data).credit,0);
  const member={...grant,version:1};
  const redirected=product(first,250000,member,freshId(),a.publicKey);
  send(redirected,[a],true);assert.equal(state().left,5000000);
  const packageFor=(founder,price=250000)=>{
    const title=mintToken([[caller,1]]);
    send(seller.setup(title));
    const reference=new PublicKey(hash(JSON.stringify(['founder-product',club,'founderStarter',String(title)])));
    const ops=product(first,price,founder,reference);
    const delivery=ix('pay',first,{reference,amount:price,recipient:vendor,founder,delivery:title});
    return {title,ops:[...ops.slice(0,2),delivery],missing:ops};
  };
  const signed=packageFor(member);
  send(signed.missing,[a],true);
  const wrong=packageFor(member);
  send([...signed.ops.slice(0,2),wrong.ops[2]],[a,caller],true);
  assert.equal(state().left,5000000);
  send(signed.ops,[a,caller]);send(signed.ops,[a,caller],true);
  assert.equal(amount(seller.vault(signed.title)),1);
  send(seller.ix('list',a,{mint:wrong.title,price:1,expiry:epoch+100}),[a],true);
  const stale=product(other,5000,member);
  send(bank.membership('freeze',member));send(stale,[a],true);
  send(bank.membership('resume',{...member,version:2}),[a]);
  send(stale,[a],true);
  send(seller.ix('guardian',a,{wallet:guardian.publicKey}),[a]);
  send(seller.ix('recover',guardian,{wallet:next.publicKey}),[guardian]);
  send(product(first,250000,{...member,version:3,revision:seller.read().rev}),[a],true);
  time(epoch+3*DAY);
  send(seller.ix('finish',next),[next]);
  const rotated={...member,revision:seller.read().rev,version:3};
  send(product(first,250000,rotated),[a],true);
  rotated.owner=next.publicKey;
  assert.equal(state().left,4750000);
  for(let i=0;i<19;i++)send(packageFor(rotated).ops,[next,caller]);
  send(packageFor(rotated).ops,[next,caller],true);
  assert.equal(balance(first),250000);
  for(let i=0;i<50;i++)send(product(other,5000,rotated),[next]);
  send(product(other,5000,rotated),[next],true);
  assert.equal(state().credit,0);assert.equal(state().left,0);
  assert.equal(amount(bank.account(vendor)),5250000);
});
test('signed control correction returns overlapping escrow before allowing one replacement entry',()=>{
  const {title,a,b,time,send,cash}=termWorld();
  const x=title();x.quote();time(x.end);send(x.ix('settle'));
  const {release,groups}=overlappingBids(x,{a,b,send});
  send(release,[b]);
  assert.equal(cash(b),100000);
  send(x.claim(b,{group:groups[0]}),[b],true);
  assert.equal(cash(b),100000);
  send(x.claim(b,{group:groups[1]}),[b]);send(x.claim(b,{group:groups[1]}),[b],true);
  time(x.end+DAY);
  send(x.ix('draw',{seed:x.seed,mask:3}));
  assert.equal(cash(a)+cash(b),194800);
});

import {saleWorld} from './club-sale-world.mjs';

test('founder sale pays the claim once, leaves no shortfall debt and prevents legacy route bypass',()=>{
  for(const price of [150000,250000,300000]){
    const {seller,buyer,send,trade,terms,readMarker,recovery,amount,a,b,svm}=saleWorld();
    const {mint,book,agreement}=terms;
    const initial={book:String(book),club:seller.read().id,mint:String(mint),grant:250000,sales:0,agreement:null};
    assert.deepEqual(readMarker(),initial);
    const legacy={mint,price,expiry:terms.expiry};
    send(seller.ix('list',a,legacy),[a],true);
    const op=trade({price});
    send(op,[a,b]);send(op,[a,b],true);
    assert.deepEqual(readMarker(),{...initial,club:buyer.read().id,grant:0,sales:1,agreement});
    assert.equal(amount(recovery),Math.min(250000,price));
    assert.equal(amount(seller.treasury),Math.max(price-250000,0));
    assert.equal(seller.read().arrears,0);
    assert.equal(amount(buyer.treasury),504000-price);
    assert.equal(buyer.read().reserved,750);
    assert.equal(svm.getAccount(buyer.wage(terms.buyer.rev)).data.length,136);
    assert.equal(amount(buyer.vault(mint)),1);
    assert.equal(amount(seller.vault(mint)),0);
    send(buyer.ix('list',b,legacy),[b],true);
  }
});

test('settlement binds both signers, seats, grant, treasury and title and rolls back late failures',()=>{
  const {seller,buyer,send,trade,terms,readMarker,recovery,amount,a,b,svm,marker,time}=saleWorld();
  const before=readMarker();
  for(const patch of [{price:504000},{grant:0},{sellerVersion:2},{buyerVersion:0},{buyer:{...terms.buyer,rev:66}}])
    send(trade(patch),[a,b],true);
  for(const index of [2,12]){
    const op=trade();op.keys[index].isSigner=false;
    send(op,[index===2?a:b],true);
  }
  for(const [index,target] of [[11,recovery],[13,seller.treasury],[14,marker],[15,marker],[9,seller.vault(terms.mint)]]){
    const op=trade({price:300000});op.keys[index].pubkey=target;
    send(op,[a,b],true);
  }
  time(terms.expiry);send(trade(),[a,b],true);
  assert.deepEqual(readMarker(),before);
  assert.deepEqual(seller.read(),terms.seller);assert.deepEqual(buyer.read(),terms.buyer);
  assert.ok(!svm.getAccount(buyer.wage(terms.buyer.rev)));
  assert.equal(amount(recovery),0);assert.equal(amount(seller.treasury),0);
  assert.equal(amount(buyer.treasury),504000);assert.equal(amount(seller.vault(terms.mint)),1);
});

test('frozen membership, shared staff, incoming debt and pending recovery block a current quote',()=>{
  const {seller,buyer,send,bank,founder,terms,readMarker,league,a,b,guardian,next,coach,trade}=saleWorld();
  const checkpoint=(club,arrears)=>send(club.ix('checkpoint',league,{committed:0,arrears}));
  checkpoint(buyer,1);
  // Bypass the client checks to exercise the actual instruction.
  const current=()=>seller.instruction('founderTrade',{...seller.read(),due:0},b.publicKey,
    {...terms,buyer:{...buyer.read(),arrears:0,due:0},sellerVersion:version});
  let version=1;
  send(current(),[a,b],true);
  checkpoint(buyer,0);
  send(bank.membership('freeze',founder));
  version=2;send(current(),[a,b],true);
  send(bank.membership('resume',{...founder,version:2,revision:seller.read().rev}),[a]);
  send(trade(),[a,b],true);
  version=3;
  send(seller.ix('coach',a,{wallet:coach.publicKey}),[a]);
  send(buyer.ix('manager',b,{wallet:coach.publicKey}),[b]);
  send(current(),[a,b],true);
  send(buyer.ix('manager',b,{}),[b]);
  for(const [club,key] of [[buyer,b],[seller,a]]){
    send(club.ix('guardian',key,{wallet:guardian.publicKey}),[key]);
    send(club.ix('recover',guardian,{wallet:next.publicKey}),[guardian]);
    send(current(),[a,b],true);
    send(club.ix('challenge',key),[key]);
  }
  assert.equal(readMarker().sales,0);
  checkpoint(seller,40);send(current(),[a,b]);
  assert.equal(readMarker().sales,1);assert.equal(seller.read().arrears,40);
});

test('an independent onward buyer cannot trigger another recovery on the same mint',()=>{
  const {seller,buyer,send,bank,terms,readMarker,a,b,coach,club,trade,amount,recovery}=saleWorld();
  const third=club(coach,'highbury'),mint=terms.mint;
  send(bank.membership('activate',{club:third.read().id,group:freshId(),owner:coach.publicKey,rank:3,version:0,revision:third.read().rev}),[coach]);
  send([third.setup(mint),transferBB(bank.account(a.publicKey),third.treasury,a.publicKey,200000)],[a]);
  send(trade(),[a,b]);
  const onward=patch=>buyer.instruction('founderTrade',buyer.read(),coach.publicKey,
    {...terms,buyer:third.read(),grant:0,agreement:freshId(),...patch});
  send(onward({grant:250000}),[b,coach],true);
  send(onward({agreement:terms.agreement}),[b,coach],true);
  send(onward(),[b,coach]);
  assert.equal(readMarker().sales,2);assert.equal(readMarker().club,third.read().id);
  assert.equal(amount(recovery),150000);assert.equal(amount(buyer.treasury),504000);
  assert.equal(amount(third.vault(mint)),1);assert.equal(amount(seller.vault(mint)),0);
});
