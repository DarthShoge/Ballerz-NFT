import {destination} from './manager-context.js';

const bb=value=>value.toLocaleString('en-GB')+' test BB';
const title=word=>word.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,s=>s.toUpperCase());

// Reward pools, the vault snapshot and actual disbursements are separate records.
// Never derive a spendable balance by adding up historical receipts.
export function ledgerFor(club,now){
  if(!club?.wallet || !['owner','manager'].includes(club.role) || club.frozen)return null;
  const w=club.wallet,f=club.role==='owner'?club.cash:null;
  const metrics=[
    ['Rewards received',w.unrestricted],['Earned and unpaid',w.accrued],
    ['Reserved in pools',w.reserved],['Paid to providers',w.restricted]
  ];
  const groups=[
    ['income','Club income',w.receipts.filter(r=>!r.restricted)],
    ['providers','Provider payments',w.receipts.filter(r=>r.restricted)]
  ];
  if(w.transfers?.length)groups.push(['transfers','Player transfers',w.transfers]);
  const snapshot=[];
  let notice='Only the club owner can review and approve a withdrawal.';
  if(f){
    groups.push(['withdrawals','Withdrawals',f.receipts]);
    if(f.balance!==undefined)snapshot.push(['Vault balance',f.balance],['Wage reserves',f.reserved]);
    snapshot.push(['Other commitments',f.committed],['Overdue wages',f.arrears]);
    const stale=!Number.isSafeInteger(f.expires) || now>=f.expires*1000;
    if(f.pending)notice='Withdrawal pending. Refresh for a finalized receipt before trying again.'+
      (f.arrears?' Wage debt also blocks incoming transfers.':'');
    else if(f.arrears)notice='Wage debt blocks incoming transfers and withdrawals. Settle the balance to lift the ban.';
    else if(f.reason)notice=f.reason;
    else if(stale || f.balance===undefined || f.status!=='eligible')notice='Awaiting a current vault and wage check.';
    else{
      snapshot.push(['Available to withdraw',f.available]);
      notice=f.available?'Review the amount and sign in Club office.':'No funds available to withdraw.';
    }
  }
  return {metrics,groups,snapshot,notice};
}

export function ledgerRows(group,query){
  const [key,,rows]=group;
  const withdrawal=key==='withdrawals';
  const search=query.trim().toLowerCase();
  if(key==='transfers')return rows.map(r=>({
    title:r.sold?'Player sale · Net proceeds':'Player purchase · Price',amount:bb(r.amount),
    source:r.sold?'Price '+bb(r.price)+' · Grant repaid '+bb(r.recovered)+' · Written off '+bb(r.writtenOff):
      'Wages held '+bb(r.reserved)+' · Total committed '+bb(r.price+r.reserved),
    reference:'Reference · '+r.reference,signature:r.signature
  })).filter(row=>Object.values(row).some(v=>String(v).toLowerCase().includes(search)));
  return rows.map(r=>({
    amount:bb(r.amount),title:withdrawal?'Owner withdrawal':title(r.purpose),
    source:withdrawal?'Club vault':title(r.source),signature:r.signature,
    reference:withdrawal?'After payment · '+bb(r.after):'Reference · '+r.reference
  })).filter(row=>Object.values(row).some(v=>String(v).toLowerCase().includes(search)));
}

const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
function values(list){
  const node=el('dl');
  for(const [label,value] of list){
    const item=el('div');
    item.append(el('dt',label),el('dd',bb(value)));node.append(item);
  }
  return node;
}
export function renderFinances(container,data,club){
  const ledger=ledgerFor(club,data.now);
  container.replaceChildren();container.hidden=!ledger;
  if(!ledger)return;
  const {metrics,groups,snapshot,notice}=ledger;
  container.append(el('h2','Club finances'),
    el('p','Test BB only. Reward totals cover the club’s history. Reserved and unpaid rewards stay in their funding pools.'),
    values(metrics));
  if(snapshot.length)container.append(el('h3','Owner vault'),values(snapshot));
  const wallet=el('a',snapshot.length?'Open owner controls':'View club wallet');
  wallet.href=destination(club,snapshot.length?'cash':'wallet');
  container.append(el('p',notice),wallet);
  const receipts=el('details'),filter=el('select'),query=el('input'),rows=el('div'),count=el('p');
  receipts.append(el('summary','Finalized payments ('+groups.reduce((n,g)=>n+g[2].length,0)+')'));
  for(const [key,label,list] of groups)filter.append(new Option(label+' ('+list.length+')',key));
  filter.setAttribute('aria-label','Payment type');
  query.type='search';query.placeholder='Search purpose, source or reference';query.setAttribute('aria-label','Find payment');
  count.setAttribute('role','status');
  rows.className='payments';
  rows.tabIndex=0;rows.setAttribute('role','region');rows.setAttribute('aria-label','Payment history');
  function render(){
    const group=groups.find(g=>g[0]===filter.value);
    const matches=ledgerRows(group,query.value);
    rows.replaceChildren();rows.scrollTop=0;
    count.textContent=matches.length?matches.length+' of '+group[2].length+' payments':
      query.value.trim()?'No matching payments.':'No finalized payments in this category.';
    for(const r of matches){
      const row=el('article');
      row.append(el('strong',r.title+' · '+r.amount),el('p','Source · '+r.source),
        el('p',r.reference),el('p','Finalized transaction · '+r.signature));
      rows.append(row);
    }
  }
  filter.onchange=render;query.oninput=render;
  const fields=el('div');fields.className='payment-fields';fields.append(filter,query);
  receipts.append(fields,count,rows);container.append(receipts);
  render();
}
