// Build the only permitted message from the visible offer and the operator's
// pinned test network. No memo, transfer to a wallet or extra instruction.
const token='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const associated='ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const check=ok=>{if(!ok)throw Error('The signing request changed. Reload the market and review both clubs.');};
const amount=n=>Number.isSafeInteger(n) && n>=0;
const u64=n=>{
  check(amount(n));
  const out=new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0,BigInt(n),true);
  return out;
};
const join=(...parts)=>new Uint8Array(parts.flatMap(p=>Array.from(p)));
export const base64=bytes=>btoa(String.fromCharCode(...bytes));

export function reviewedTransfer(q,{offer,approval,network,club,wallet},sdk=globalThis.solanaWeb3){
  const {PublicKey,Transaction,TransactionInstruction,SystemProgram}=sdk;
  const pk=k=>new PublicKey(k);
  const bytes=k=>pk(k).toBytes();
  const own=offer.terms.seller===club.id;
  const selected=offer.interests.find(b=>b.chosen);
  check(q.wallet===wallet && club.role==='owner' && offer.selected && selected &&
    q.listing===offer.listing && q.listing===approval.listing && q.agreement===approval.agreement &&
    q.until===approval.until && q.side===(own?'seller':'buyer') && wallet===(own?q.sellerKey:q.buyerKey) &&
    q.buyerId===selected.buyer && q.buyer===selected.buyerHandle && (own || q.buyerId===club.id) &&
    Object.entries(offer.terms).every(([k,v])=>q.terms[k]===v));
  check(network?.network==='test' && ['program','genesis','league','bb'].every(k=>q[k]===network[k]) &&
    new Set([q.sellerKey,q.buyerKey,q.league]).size===3 && q.buyerId!==q.terms.seller);
  const price=Number(q.terms.price),grant=Number(q.terms.grant),annual=Number(q.terms.wage);
  const end=q.yearEnd/1000,expires=q.until/1000,recovered=Math.min(price,grant);
  check([price,grant,annual,end,expires,q.quoted,q.maximum,q.total].every(amount) && price>0 && q.price===price &&
    q.maximum>0 && q.maximum<=6000000 && q.quoted<expires && expires<=end && expires<=q.quoted+60 &&
    q.until<=Number(q.terms.until) && end-q.quoted<=52*86400 && annual>=3000 && annual<=40000 &&
    q.wages===Math.ceil(annual*(end-q.quoted)/(52*86400)) && q.total===price+q.wages &&
    q.recovered===recovered && q.proceeds===price-recovered && q.writtenOff===grant-recovered);
  const pda=(prefix,...seeds)=>PublicKey.findProgramAddressSync(
    [new TextEncoder().encode(prefix),...seeds],pk(q.program))[0];
  const ata=(owner,mint)=>PublicKey.findProgramAddressSync([bytes(owner),bytes(token),bytes(mint)],pk(associated))[0];
  const seller=pda('club',bytes(q.league),bytes(q.terms.seller));
  const buyer=pda('club',bytes(q.league),bytes(q.buyerId));
  const mint=q.terms.mint;
  const key=(k,isWritable=false,isSigner=false)=>({pubkey:pk(k),isWritable,isSigner});
  const write=k=>key(k,true);
  const league=key(q.league,true,true);
  const setup=(owner,asset)=>new TransactionInstruction({programId:pk(associated),
    keys:[league,write(ata(owner,asset)),key(owner),key(asset),key(SystemProgram.programId),key(token)],
    data:Uint8Array.of(1)});
  const sale=new TransactionInstruction({programId:pk(q.program),keys:[
    write(seller),league,key(q.buyerKey,false,true),key(SystemProgram.programId),key(token),
    write(buyer),write(ata(buyer,q.bb)),write(ata(seller,q.bb)),write(ata(seller,mint)),write(ata(buyer,mint)),
    write(pda('wage',bytes(buyer),u64(q.buyerRevision))),write(pda('starter',bytes(mint))),
    key(q.sellerKey,false,true),write(ata(q.book,q.bb)),key(pda('founder',bytes(q.book),bytes(q.terms.seller))),
    key(pda('founder',bytes(q.book),bytes(q.buyerId)))
  ],data:join([15],u64(q.sellerRevision),u64(q.buyerRevision),u64(price),bytes(mint),u64(annual),u64(end),
    u64(q.quoted),u64(grant),u64(expires),bytes(q.agreement),u64(q.sellerVersion),u64(q.buyerVersion))});
  const tx=new Transaction({feePayer:pk(q.league),recentBlockhash:q.blockhash})
    .add(setup(buyer,mint),setup(q.book,q.bb),sale);
  check(base64(tx.serialize({requireAllSignatures:false}))===q.wire);
  return tx;
}

export function signedTransfer(q,signed){
  const sigs=signed.signatures.filter(s=>s.signature);
  check(sigs.length===1 && String(sigs[0].publicKey)===q.wallet && signed.verifySignatures(false));
  const bytes=signed.serialize({requireAllSignatures:false});
  // Legacy framing is fixed here at three 64-byte signatures. Verify the
  // immutable original even when a wallet mutates the object it was given.
  check(bytes[0]===3);
  const blank=new Uint8Array(bytes);
  blank.fill(0,1,193);
  check(base64(blank)===q.wire);
  return base64(bytes);
}
