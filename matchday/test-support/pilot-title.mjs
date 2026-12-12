import assert from 'node:assert/strict';
import { Keypair, PublicKey } from '@solana/web3.js';
import { AccountLayout, MintLayout, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { sportingRegister } from '../src/sporting-register.js';
export function pilotTitle(db) {
  db.exec('CREATE TABLE IF NOT EXISTS fixtures (id TEXT, state TEXT, version INTEGER)');
  const register=sportingRegister(db);
  const [parent,borrower]=[Keypair.generate(),Keypair.generate()];
  const mint=Keypair.generate().publicKey, owner=parent.publicKey;
  const pilot={genesis:'validator',bbMint:'game-bb',sponsor:'operator',players:{[mint]:'northbank-7'},
    wallets:{[owner]:'eastport',[borrower.publicKey]:'northbank'},
    loanManagers:{eastport:String(owner),northbank:String(borrower.publicKey)}};
  const sale={...pilot,bb:pilot.bbMint,player:'northbank-7',mint:String(mint),reference:'settled',
    seller:'northbank',buyer:'eastport',terms:{buyer:String(owner)}};
  register.observe(sale);
  const holding={balance:1n,slot:27,owner};
  const zero=PublicKey.default;
  function account(layout,fields) {
    const data=Buffer.alloc(layout.span);
    layout.encode(fields,data);
    return {owner:TOKEN_PROGRAM_ID,data};
  }
  const rpc={getGenesisHash:async()=>pilot.genesis,getMultipleAccountsInfoAndContext:async(keys,options)=>{
    const owner=holding.owner;
    assert.deepEqual(keys,[mint,getAssociatedTokenAddressSync(mint,owner)]);
    assert.equal(options.commitment,'finalized');
    assert.ok([25,27].includes(options.minContextSlot));
    return {context:{slot:holding.slot},value:[
      account(MintLayout,{mintAuthorityOption:0,mintAuthority:zero,supply:1n,decimals:0,isInitialized:true,
        freezeAuthorityOption:0,freezeAuthority:zero}),
      account(AccountLayout,{mint,owner,amount:holding.balance,delegateOption:0,delegate:zero,state:1,
        isNativeOption:0,isNative:0n,delegatedAmount:0n,closeAuthorityOption:0,closeAuthority:zero})]};
  }};
  return {rpc,register,sale,pilot,holding,parent,borrower};
}
