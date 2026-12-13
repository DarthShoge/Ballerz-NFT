import test from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@solana/web3.js';
import {clubWorld} from './club-world.mjs';

test('one atomic handle winner, immutable club ID and seven-day alias quarantine',()=>{
  const {club,send,seller,a,b,svm,time,epoch}=clubWorld();
  const lost=club(b,'hillside',undefined,false);
  send(lost.register,[b],true);
  assert.equal(svm.getAccount(lost.address),null);
  const before=seller.read();
  send(seller.ix('rename',a,{name:'Híllside Town',handle:'hillside-town'}),[a]);
  assert.equal(seller.read().id,before.id);
  assert.notEqual(seller.read().metadata,before.metadata);
  time(epoch+604799);send(lost.register,[b],true);
  time(epoch+604800);send(lost.register,[b]);
  assert.equal(lost.read().nameHash,before.nameHash);
});
test('custody is club-only, bound to two owners and cannot debit a personal wallet or misdirect proceeds',()=>{
  const {send,seller,buyer,a,b,manager,coach,amount,cash,mint,list,buy,bb}=clubWorld();
  for(const [role,key] of [['manager',manager],['coach',coach]]){
    send(seller.ix(role,a,{wallet:key.publicKey}),[a]);
    send(list(key),[key],true);
  }
  send(list(),[a]);
  const forged=buy();forged.keys[7].pubkey=buyer.vault(bb);send(forged,[b],true);
  const broken=buy();broken.keys[9].pubkey=buyer.treasury;send(broken,[b],true);
  assert.equal(amount(buyer.treasury),4000);
  const order=buy();send(order,[b]);send(order,[b],true);
  assert.deepEqual([amount(seller.treasury),amount(buyer.treasury),amount(buyer.vault(mint)),cash(a),cash(b)],[2500,1500,1,100000,96000]);
});
test('recovery cancels pending deals, freezes both vaults, survives challenge and revokes former authorities',()=>{
  const {send,seller,buyer,a,b,guardian,next,manager,amount,mint,list,buy,time,epoch}=clubWorld();
  send(seller.ix('guardian',a,{wallet:a.publicKey}),[a],true);
  send(seller.ix('guardian',a,{wallet:guardian.publicKey}),[a]);
  send(seller.ix('manager',a,{wallet:manager.publicKey}),[a]);
  send(list(),[a]);const pending=buy();
  const recover=()=>seller.ix('recover',guardian,{wallet:next.publicKey});
  send(seller.ix('recover',manager,{wallet:next.publicKey}),[manager],true);
  send(recover(),[guardian]);
  send(pending,[b],true);send(list(),[a],true);
  send(seller.ix('handover',a,{wallet:b.publicKey}),[a,b],true);
  send(seller.ix('challenge',a),[a]);
  send(pending,[b],true);assert.equal(seller.read().price,0);
  send(recover(),[guardian],true);
  send(seller.ix('guardian',a,{wallet:guardian.publicKey}),[a]);send(recover(),[guardian]);
  time(epoch+259199);const finish=seller.ix('finish',next);send(finish,[next],true);
  time(epoch+259200);send(finish,[next]);send(finish,[next],true);
  assert.equal(seller.read().manager,null);assert.equal(seller.read().owner,String(next.publicKey));
  send(list(),[a],true);send(list(next),[next]);
  send(buyer.ix('guardian',b,{wallet:guardian.publicKey}),[b]);
  send(buyer.ix('recover',guardian,{wallet:manager.publicKey}),[guardian]);
  send(buy(),[b],true);
  assert.equal(amount(seller.vault(mint)),1);
  const target=Keypair.generate();
  send(seller.ix('handover',next,{wallet:target.publicKey}),[next,target]);
  assert.equal(seller.read().price,0);assert.equal(seller.read().owner,String(target.publicKey));
});

import {getAssociatedTokenAddressSync as ata,createAssociatedTokenAccountIdempotentInstruction as setup} from '@solana/spl-token';
import {wageReceipt} from '../src/club-payroll.js';

test('S10 signs one withdrawal to the registered ATA, rejects a staff signature, recovery, stale balance and competing purchase',()=>{
  const {send,buyer,b,bb,a,amount,cash,list,buy,manager,guardian,next,epoch,time}=clubWorld();
  const p={amount:2000,balance:4000,expires:epoch+75};
  const withdraw=(actor=b,patch={})=>buyer.ix('withdraw',actor,{...p,...patch});
  send(buyer.ix('manager',b,{wallet:manager.publicKey}),[b]);
  send(withdraw(manager),[manager],true);
  send(withdraw(b,{amount:0}),[b],true);
  send(withdraw(b,{balance:4001}),[b],true);
  const redirected=withdraw();redirected.keys[6].pubkey=ata(bb,a.publicKey);
  send(redirected,[b],true);
  send(buyer.ix('guardian',b,{wallet:guardian.publicKey}),[b]);
  send(buyer.ix('recover',guardian,{wallet:next.publicKey}),[guardian]);
  send(withdraw(),[b],true);
  send(buyer.ix('challenge',b),[b]);
  send(list(),[a]);
  const race=buy(),approved=withdraw();
  send(approved,[b]);send(approved,[b],true);send(race,[b],true);send(buy(),[b],true);
  assert.equal(amount(buyer.treasury),2000);assert.equal(cash(b),98000);
  time(epoch+75);send(withdraw(b,{balance:2000}),[b],true);
});

test('S10 title and wage lock are atomic, wages settle only once and an incoming ban leaves sales open',()=>{
  const {league,send,seller,buyer,b,bb,a,amount,svm,list,buy,mint,epoch,time}=clubWorld();
  const checkpoint=(committed,arrears)=>buyer.ix('checkpoint',league,{committed,arrears});
  send(list(),[a]);
  send(buy({annualBB:0}),[b],true);
  send(buy({annualBB:40000}),[b],true);
  send(buyer.ix('checkpoint',b,{committed:0,arrears:0}),[b],true);
  send(checkpoint(751,0));send(buy(),[b],true);
  send(checkpoint(0,10));send(buy(),[b],true);
  send(checkpoint(0,1));send(buy(),[b],true);
  send(buyer.ix('withdraw',b,{amount:1,balance:4000,expires:epoch+60}),[b],true);
  assert.equal(amount(seller.treasury),0);
  send(checkpoint(100,0));
  const rev=buyer.read().rev;
  const old=buyer.ix('withdraw',b,{amount:1000,balance:4000,expires:epoch+60});
  send(buy(),[b]);send(old,[b],true);
  const receipt=()=>wageReceipt(buyer,rev,svm.getAccount(buyer.wage(rev)));
  assert.equal(receipt().deposit,750);assert.equal(receipt().mint,String(mint));
  assert.equal(buyer.read().reserved,750);
  send(buyer.ix('withdraw',b,{amount:651,balance:1500,expires:epoch+60}),[b],true);
  send(buyer.ix('withdraw',b,{amount:650,balance:1500,expires:epoch+60}),[b]);
  send(checkpoint(100,200));
  send(buyer.ix('list',b,{mint,price:1000,expiry:epoch+300}),[b]);
  const payroll=ata(bb,league.publicKey);
  send(setup(league.publicKey,payroll,league.publicKey,bb));
  const settle=earned=>buyer.ix('settle',b,{revision:rev,earned,mint});
  send(settle(0),[b],true);time(epoch+13*86400);
  send(settle(751),[b],true);
  send(settle(600),[b]);send(settle(600),[b],true);
  assert.equal(amount(payroll),600);assert.equal(amount(buyer.treasury),250);
  assert.equal(receipt().settled,601);assert.equal(buyer.read().reserved,0);
});
