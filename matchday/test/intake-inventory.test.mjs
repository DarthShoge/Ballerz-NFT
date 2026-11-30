import test from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import { AccountLayout,MintLayout,TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync } from '@solana/spl-token';
import { treasuryInventory } from '../src/intake-inventory.js';

test('finalized stock includes available fixed tradeable titles in the treasury associated account',async()=>{
  const key=()=>Keypair.generate().publicKey, owner=key();
  const [held,academy,listed,other,freeze,empty,unknown]=Array.from({length:7},key);
  const catalogue=[held,academy,listed,other,freeze,empty].map(m=>({mint:String(m),position:'GK',kind:m===academy?'club-bound':'tradeable'}));
  const encode=(layout,fields)=>{
    const data=Buffer.alloc(layout.span);
    layout.encode({...layout.decode(data),...fields},data);
    return {data,owner:TOKEN_PROGRAM_ID};
  };
  const accounts=[held,academy,listed,other,freeze,empty,unknown].map(m=>({
    pubkey:m===other?key():getAssociatedTokenAddressSync(m,owner),
    account:encode(AccountLayout,{mint:m,owner,amount:m===empty?0n:1n,state:m===freeze?2:1,
      ...(m===listed && {delegateOption:1,delegate:key(),delegatedAmount:1n})})}));
  let mintAuthorityOption=0;
  const rpc={getGenesisHash:async()=>'pilot',getTokenAccountsByOwner:async(wallet,filter,commitment)=>{
    assert.ok(wallet.equals(owner));assert.ok(filter.programId.equals(TOKEN_PROGRAM_ID));assert.equal(commitment,'finalized');
    return {context:{slot:417},value:accounts};
  },getMultipleAccountsInfo:async(keys,options)=>{
    assert.deepEqual(keys,[held]);assert.deepEqual(options,{commitment:'finalized',minContextSlot:417});
    return [encode(MintLayout,{isInitialized:true,supply:1n,mintAuthorityOption})];
  }};
  const snapshot=await treasuryInventory(rpc,owner,'pilot',catalogue);
  assert.deepEqual(snapshot.stock,[{mint:String(held),position:'GK'}]);
  assert.equal(snapshot.slot,417);
  mintAuthorityOption=1;
  await assert.rejects(treasuryInventory(rpc,owner,'pilot',catalogue),/fixed unique supply/);
  await assert.rejects(treasuryInventory(rpc,owner,'pilot',[...catalogue,catalogue[0]]),/repeated/);
  await assert.rejects(treasuryInventory(rpc,owner,'other',catalogue),/network/);
  accounts.push(accounts[0]);
  await assert.rejects(treasuryInventory(rpc,owner,'pilot',catalogue),/Repeated title/);
});
