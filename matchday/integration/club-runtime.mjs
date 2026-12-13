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
