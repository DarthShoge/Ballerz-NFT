import { PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, unpackAccount, unpackMint } from '@solana/spl-token';

// The operator's catalogue identifies the pilot's player titles and their
// positions. Finalized SPL custody determines which of them the treasury holds.
export async function treasuryInventory(rpc,owner,genesis,catalogue) {
  if (await rpc.getGenesisHash()!==genesis) throw Error('Unexpected intake inventory network.');
  const titles=new Map();
  if (!Array.isArray(catalogue)) throw Error('Provide the pilot title catalogue.');
  for (const item of catalogue) {
    const mint=String(new PublicKey(item.mint));
    if (mint!==item.mint || titles.has(mint) || !['GK','DF','MF','FW'].includes(item.position) ||
        !['tradeable','club-bound'].includes(item.kind)) throw Error('Invalid or repeated catalogue title.');
    titles.set(mint,{position:item.position,kind:item.kind});
  }
  const {context,value}=await rpc.getTokenAccountsByOwner(owner,{programId:TOKEN_PROGRAM_ID},'finalized');
  if (!Number.isSafeInteger(context.slot) || context.slot<0) throw Error('Missing finalized inventory slot.');
  const candidates=[];
  for (const {pubkey,account} of value) {
    const held=unpackAccount(pubkey,account);
    if (titles.get(String(held.mint))?.kind==='tradeable' && held.amount===1n && held.owner.equals(owner) && held.isInitialized &&
        !held.isFrozen && !held.delegate && pubkey.equals(getAssociatedTokenAddressSync(held.mint,owner)))
      candidates.push(held.mint);
  }
  if (new Set(candidates.map(String)).size!==candidates.length) throw Error('Repeated title in the finalized inventory.');
  for (let i=0;i<candidates.length;i+=100) {
    const keys=candidates.slice(i,i+100);
    const data=await rpc.getMultipleAccountsInfo(keys,{commitment:'finalized',minContextSlot:context.slot});
    keys.forEach((key,j)=>{
      const mint=unpackMint(key,data[j]);
      if (!mint.isInitialized || mint.supply!==1n || mint.decimals!==0 || mint.mintAuthority || mint.freezeAuthority)
        throw Error('The catalogue contains a held tradeable title without a fixed unique supply.');
    });
  }
  return {slot:context.slot,treasury:String(owner),genesis,titles,
    stock:candidates.map(key=>({mint:String(key),position:titles.get(String(key)).position}))};
}
