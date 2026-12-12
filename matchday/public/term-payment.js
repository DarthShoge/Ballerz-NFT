function add(parent,tag,text){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
}
const names={enrol:'Place title in custody',approve:'Renew contract',claim:'Fund claim',withdraw:'Withdraw claim',sale:'Settle sale'};
const bb=n=>n.toLocaleString('en-GB')+' test BB';
const time=ms=>new Date(ms).toLocaleString('en-GB',{timeZone:'UTC'})+' UTC';

export function checkedPayment(tx,r,wallet){
  if(tx.instructions.length!==1 || tx.feePayer?.toBase58()!==r.league)throw Error('Unexpected transaction.');
  const ix=tx.instructions[0],data=ix.data,action=r.action;
  const matches=(i,k)=>ix.keys[i]?.pubkey.toBase58()===k;
  const amount=i=>Number(new DataView(data.buffer,data.byteOffset,data.byteLength).getBigUint64(i,true));
  const [tag,size,n]={enrol:[0,153,11],approve:[2,25,8],claim:[4,145,10],withdraw:[5,9,10],sale:[7,121,12]}[action]??[];
  if(tag===undefined || data.length!==size || tag!==data[0] || ix.keys.length!==n || ix.programId.toBase58()!==r.program ||
    !matches(1,r.league) || !matches(2,r.mint) || !ix.keys[5].isSigner ||
    !matches(3,'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') ||
    (action==='sale'?(!matches(5,r.seller)||!matches(6,r.buyer)||![r.buyer,r.seller].includes(wallet)||
      amount(9)!==r.sale || amount(17)!==r.wages):!matches(5,wallet)) ||
    (action==='enrol' && (amount(9)*1000!==r.end || amount(17)!==r.grant || !matches(6,r.currency))) ||
    (action==='approve' && (amount(9)!==r.amount || amount(17)*1000!==r.end)) ||
    (action==='claim' && amount(137)!==r.amount)) throw Error('The transaction differs from the terms. Reopen the report.');
}
export function payments(parent,jobs,wallet,submit){
  parent.replaceChildren();
  for(const {id,review:r,template} of jobs){
    const card=add(parent,'section','');
    add(card,'h3',names[r.action]+' · '+r.player);
    if(r.slots)add(card,'p','Free signing slots · Club '+r.slots.club+'/2 · Group '+r.slots.group+'/2. This claim uses one of each.');
    if(r.action==='enrol')add(card,'p','The program controls the title until settlement. Unrenewed titles return to treasury. Existing grant · '+bb(r.grant)+'.');
    if(r.action==='approve')add(card,'p','Annual wage · '+bb(r.price)+' · '+r.role+'. Reserve up to '+bb(r.amount)+' now. Unused BB returns to this wallet.');
    if(r.action==='claim')add(card,'p','No transfer fee. Reserve '+bb(r.amount)+' · '+r.role+'. Losing claims receive a full refund. '+
      (r.close?'Earliest sale or loan · '+time(r.close+604800000):'The first funded claim starts a 24-hour window.')+' Locked for seven days from signing.');
    if(r.action==='withdraw')add(card,'p','Release the signing slot and refund '+bb(r.refund)+'.');
    if(r.action==='sale')add(card,'p','Price · '+bb(r.sale)+' · Wage reserve · '+bb(r.wages)+'. Seller receives '+bb(r.sellerProceeds)+
      '. Grant recovered · '+bb(r.recovered)+'. Grant carried · '+bb(r.carried)+'.');
    if(!['claim','withdraw'].includes(r.action))add(card,'p','Term ends '+time(r.end));
    add(card,'p','Solana Devnet · League pays transaction fees.');
    const details=add(card,'details','');add(details,'summary','Check account addresses');
    for(const k of ['mint','program','league','currency','payroll','treasury','seller','buyer'])if(r[k])add(details,'p',k+' · '+r[k]);
    const button=add(card,'button','Approve in Solflare'),status=add(card,'p','');
    button.onclick=async()=>{
      button.disabled=true;
      try{
        const tx=solanaWeb3.Transaction.from(Uint8Array.from(atob(template),c=>c.charCodeAt(0)));
        checkedPayment(tx,r,wallet.address);
        const before=tx.serializeMessage(),signed=await wallet.payment(tx);
        const signature=signed.signatures.find(s=>s.publicKey.toBase58()===wallet.address)?.signature;
        if(!signature || !before.equals(signed.serializeMessage()))throw Error('Wallet changed the transaction.');
        await submit({id,wallet:wallet.address,signature:btoa(String.fromCharCode(...signature))});
      }catch(e){status.textContent=e.message;button.disabled=false;}
    };
  }
}
