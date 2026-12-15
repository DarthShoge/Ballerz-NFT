import {localTime} from './club-time.js';
import {squadPath,marketPath} from './squad-links.js';
import {connectInjected,keyOf} from './listing-wallet.js';
import {base64,reviewedTransfer,signedTransfer} from './transfer-message.js';
import {getWallets} from '/vendor/wallet-standard.js';

const registry=getWallets();
const el=(tag,text='',cn='')=>Object.assign(document.createElement(tag),{textContent:text,className:cn});
const money=n=>n.toLocaleString('en-GB')+' test BB';
const link=(label,href)=>Object.assign(el('a',label,'action'),{href});
const action=(label,onclick)=>Object.assign(el('button',label,'primary'),{type:'button',onclick});
const clubUrl=club=>marketPath(club.id);
const waiting=(q,side)=>q[side+'Signed']?'Signed':'Waiting';
const signerStatus=q=>'Seller · '+waiting(q,'seller')+'   /   Buyer · '+waiting(q,'buyer');

async function signLocal(tx,wallet,active){
  const standard=registry.get().find(w=>w.name==='Solflare');
  const feature=standard?.features['solana:signTransaction'];
  const chain='solana:localnet';
  if(feature && standard.chains?.includes(chain)){
    const {accounts}=await standard.features['standard:connect'].connect();
    const account=accounts[0];
    if(account?.address!==wallet || !account.chains.includes(chain) || !active())
      throw Error('Check the club wallet and refresh your quote.');
    const [result]=await feature.signTransaction({account,chain,transaction:new Uint8Array(tx.serialize({requireAllSignatures:false}))});
    if(standard.accounts[0]?.address!==wallet)throw Error('Wallet changed. Reconnect to review the transfer.');
    return solanaWeb3.Transaction.from(result.signedTransaction);
  }
  // Offline signing only. The injected API does not submit the transaction.
  // No public cluster is selected or used as a fallback.
  const provider=window.solflare;
  if(!provider?.signTransaction)throw Error('Local transaction signing is unavailable in this wallet.');
  const key=await connectInjected(provider);
  const current=()=>keyOf(provider.publicKey)?.toBase58()===wallet;
  if(key.toBase58()!==wallet || !current() || !active())throw Error('Check the club wallet and refresh your quote.');
  const signed=await provider.signTransaction(tx);
  if(!current())throw Error('Wallet changed. Reconnect to review the transfer.');
  return signed;
}

async function request(club,listing,signed){
  const response=await fetch('/api/office/settlement',{method:'POST',cache:'no-store',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({club:club.id,listing,action:signed?'sign':'review',signed})});
  if(response.status===401)location.reload();
  if(!response.ok)throw Error('The quote is no longer available. Refresh the transfer market.');
  return response.json();
}

export function settlementPanel(detail,context){
  const {club,wallet,offer,settlement}=context;
  const approval=settlement.approvals.find(a=>a.listing===offer.listing);
  const side=offer.terms.seller===club.id?'seller':'buyer';
  const root=el('section','','trade-review');
  root.tabIndex=-1;
  const note=el('p','','note');note.setAttribute('role','status');
  root.append(el('h3','Transfer approval'),note);detail.append(root);
  if(!approval){
    if(settlement.history.some(h=>h.listing===offer.listing && ['pending','confirmed'].includes(h.state))){
      note.textContent='Settlement is in progress. See Transfer activity for the transaction reference.';
      return;
    }
    note.textContent='Waiting for a fresh quote from the local validator. The playtest operator must prepare it before both owners can sign.';
    root.append(el('small','Listing reference'),el('code',offer.listing),link('Check status',location.href));
    root.lastChild.onclick=e=>{e.preventDefault();location.reload();};
    return;
  }
  note.textContent=signerStatus(approval);
  if(approval[side+'Signed']){
    root.append(el('p',approval.buyerSigned && approval.sellerSigned?
      'Both owners signed. Awaiting sponsor checks and finality.':'Waiting for the other owner.'));
    return;
  }
  if(club.role!=='owner'){
    root.append(el('p','Only your club owner can sign.'));return;
  }
  const review=action('Review transfer',async()=>{
    review.disabled=true;
    try{
      const q=await request(club,offer.listing);
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(q.wire+'|'+q.maximum));
      if(base64(new Uint8Array(digest))!==approval.digest)throw Error('The quote changed. Refresh before signing.');
      const tx=reviewedTransfer(q,{club,wallet,approval,offer,network:settlement.network});
      if(!root.isConnected)return;
      if(q[side+'Signed']){location.reload();return;}
      const active=()=>root.isConnected && !document.documentElement.hidden && document.body.dataset.wallet===wallet &&
        Date.now()<Math.min(q.until,Number(document.body.dataset.expires));
      if(!active())throw Error('The quote expired. Refresh to request current terms.');
      const heading=el('h3',side==='seller'?'Your club receives':'Your club commits');
      const total=el('strong',money(side==='seller'?q.proceeds:q.total),'transfer-total');
      const details=el('details');
      details.append(el('summary','Accounts and transaction reference'));
      for(const [name,value] of [['Player mint',q.terms.mint],['Selling club',q.terms.seller],['Buying club',q.buyerId],
        ['Seller key',q.sellerKey],['Buyer key',q.buyerKey],['Fee sponsor',q.league],['Test BB mint',q.bb],
        ['Treasury book',q.book],['Program',q.program],['Local genesis',q.genesis],['Agreement',q.agreement]])
        details.append(el('small',name),el('code',value));
      const clock=el('p','Sign before '+localTime(q.until));
      const sign=action(side==='seller'?'Sign sale':'Sign purchase',async()=>{
        sign.disabled=true;
        clearInterval(timer);
        if(!active()){note.textContent='Quote expired. Refresh before signing.';return;}
        note.textContent='Check the local test transfer in your Ballerz wallet.';
        let submitted=false;
        try{
          const returned=await signLocal(tx,wallet,active);
          if(!active())throw Error('Quote or session changed. Refresh and review again.');
          const signed=signedTransfer(q,returned);
          history.replaceState(null,'',clubUrl(club));
          submitted=true;
          const updated=await request(club,offer.listing,signed);
          if(updated.agreement!==q.agreement || !updated[side+'Signed'])throw Error();
          note.textContent='Your signature is recorded. '+signerStatus(updated);
          if(updated.sellerSigned && updated.buyerSigned)
            note.append(el('p','Waiting for the sponsor and finality. Check status before trying again.'));
          sign.remove();
        }catch{
          note.textContent=submitted?'Response unavailable. Check status before signing again.':
            'No approval submitted. Check local signing support, your wallet and the expiry. Never override a wallet warning.';
        }
      });
      const check=action('Check status',()=>{history.replaceState(null,'',clubUrl(club));location.reload();});
      check.className='secondary';
      const breakdown=el('dl');
      for(const [label,value] of [['Price',q.price],['Treasury',q.recovered],['Seller receives',q.proceeds],
        ['Wages held',q.wages],['Buyer total',q.total]])breakdown.append(el('dt',label),el('dd',money(value)));
      root.replaceChildren(heading,total,el('p',q.terms.name+' · @'+q.terms.handle+' → @'+q.buyer),breakdown,
        el('p','Wages reserved through '+localTime(q.yearEnd)+'.'));
      if(q.writtenOff)root.append(el('p','Treasury write-off '+money(q.writtenOff)+'. The seller owes no grant shortfall.'));
      root.append(el('p','Local validator only. Ballerz pays the fee and account rent up to '+q.maximum.toLocaleString('en-GB')+
          ' test lamports. No commission.'),clock,details,note,sign,check);
      const timer=setInterval(()=>{
        if(!active()){
          clearInterval(timer);
          sign.disabled=true;
          clock.textContent='Quote expired or wallet changed. Check status before signing.';
        }
      },1000);
      heading.tabIndex=-1;
      heading.focus();
      heading.scrollIntoView({block:'start'});
    }catch(e){note.textContent=e.message;}
  });
  root.append(review);
}

export function transferHistory(container,club,history){
  container.replaceChildren();container.hidden=!history.length;
  if(!history.length)return;
  container.append(el('h2','Transfer activity'));
  for(const entry of history){
    const {state,side}=entry;
    const labels={pending:'Waiting for finality',confirmed:'Updating both squads',registered:'Registered',
      failed:'Failed · no transfer',expired:'Expired · no transfer'};
    const section=el('details');
    section.open=state==='pending' || state==='confirmed';
    section.append(el('summary',entry.name+(side==='buyer'?' from @':' to @')+entry.other+' · '+labels[state]));
    section.append(el('p','Price '+money(entry.price)),el('small','Transaction'),el('code',entry.signature));
    if(entry.reference)section.append(el('p','Effective '+localTime(entry.effective)),el('small','Agreement'),
      el('code',entry.reference),el('p',side==='seller'?'Proceeds '+money(entry.proceeds)+' · Grant repaid '+money(entry.recovered):
        'Wages held '+money(entry.reserved)));
    if(state==='registered' && side==='buyer' && club.squad.players.some(p=>p.arrival===entry.signature))
      section.append(link('Open player',squadPath(club.id,entry.player)));
    if(section.open)section.append(el('p','Refresh for the latest result. The worker will reconcile this transaction before another sale.'));
    container.append(section);
  }
}
