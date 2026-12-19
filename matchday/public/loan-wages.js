import { connectLoanWallet } from './loan-wallet.js';
import { wageStatementMessage } from './wage-statement-message.js';
import { careerOutlook } from './career-outlook.js';
import {sourceBalance} from './cover-budget.js';

const el=id=>document.getElementById(id);
const time=ms=>new Date(ms).toISOString().slice(0,16).replace('T',' ')+' UTC';
const money=row=>BigInt(row.wholeBB).toLocaleString()+' test BB'+(row.remainder==='0'?'':' plus a fraction of 1 BB');
let version=0,unwatch;
function close() {
  version++;unwatch?.();unwatch=undefined;
  for (const id of ['title','cutoff','total','lines','notice','settlement','sources','incoming','estimates']) el(id).replaceChildren();
  el('yearly').hidden=true;
  el('funding').hidden=true;
  el('report').hidden=true;el('open').disabled=false;
}
async function post(path,data) {
  const res=await fetch('/api/loans/wages'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result=await res.json();if (!res.ok) throw Error(result.error);return result;
}
el('lookup').onsubmit=async event=>{
  event.preventDefault(); close();const attempt=version;
  const chosen=el('year').value;
  el('open').disabled=true;
  try {
    const signer=await connectLoanWallet();if (attempt!==version) return;
    unwatch=signer.watch(close);
    const wallet=signer.address,ticket=await post('/challenge',{wallet,...(chosen && {year:Number(chosen)})});if (attempt!==version) return;
    if (!Number.isSafeInteger(ticket.scope) || ticket.scope<1 || (chosen && ticket.scope!==Number(chosen))) throw Error('Wage year changed. Reopen the statement.');
    const bytes=await signer.sign(new TextEncoder().encode(wageStatementMessage(location.origin,wallet,ticket)));if (attempt!==version) return;
    const result=await post('',{wallet,nonce:ticket.nonce,signature:btoa(String.fromCharCode(...bytes)),...(chosen && {year:Number(chosen)})});
    if (attempt!==version) return;
    const club=({northbank:'Northbank Athletic',eastport:'Eastport Rovers'})[result.club] ?? result.club;
    el('title').textContent=club+' · Wage year '+result.year;
    const rate=value=>value===null?'awaiting evidence':value.toLocaleString()+' test BB';
    for (const row of result.wageEstimates ?? []) {
      const li=document.createElement('li');
      li.textContent=row.name+' · Year '+result.year+' locked rate: '+rate(row.lockedAnnualBB)+
        ' · Year '+(result.year+1)+(row.nextLockedAnnualBB!=null?' locked rate: ':' estimate: ')+rate(row.nextAnnualBB);
      el('estimates').append(li);
      const outlook=document.createElement('p');
      outlook.textContent='Renewal planning · '+careerOutlook(row.career);
      li.append(outlook);
    }
    el('yearly').hidden=!result.wageEstimates?.length;
    const incoming=result.incomingTransfers;
    if (incoming.status==='banned')
      el('incoming').textContent='Incoming transfers blocked · '+BigInt(incoming.overdueBB).toLocaleString()+' test BB in overdue wages across all years. Partial repayment leaves the ban in place. Incoming transfers reopen after all overdue wages clear and completed years reconcile.';
    else if (incoming.status==='eligible') el('incoming').textContent='Incoming transfers clear of wage arrears.';
    else el('incoming').textContent='Incoming transfers awaiting wage reconciliation.';
    for (const reserve of result.reserves) {
      for (const row of reserve.sources) {
        const li=document.createElement('li');
        const bb=value=>BigInt(value).toLocaleString()+' test BB';
        li.textContent=reserve.name+' · '+(row.source==='club'?'Club funds':'Wage bursary')+' · Funded '+bb(row.funded)+
          ' · Remitted '+bb(row.remitted)+' · Refunded '+bb(row.refunded);
        const balance=sourceBalance(row);
        li.textContent+=balance===null?' · Reconcile reserve':' · Remaining in reserve '+bb(balance)+' (restricted)';
        el('sources').append(li);
      }
    }
    el('funding').hidden=!result.reserves.length;
    el('cutoff').textContent='Through '+time(result.asOf)+' · Year ends '+time(result.end);
    el('total').textContent=result.total?'Total accrued · '+money(result.total):'Total awaiting a published wage rate.';
    const settled=result.settlement;
    if (settled) {
      const bb=value=>BigInt(value).toLocaleString()+' test BB';
      el('settlement').textContent='Due '+bb(settled.due)+' · Paid '+bb(settled.paid)+' · Arrears '+bb(settled.arrears)+
        (settled.reservePaid && settled.reservePaid!=='0'?' · Paid from purchase reserves '+bb(settled.reservePaid):'')+
        ' · Reconciled '+time(settled.checkedAt)+' at finalized slot '+settled.slot+'. Only verified payments are included.';
    } else {
      el('settlement').textContent=result.year===result.currentYear?'This wage year is still open.':'Awaiting year-end reconciliation.';
    }
    for (const line of result.lines) {
      const li=document.createElement('li');
      li.textContent=line.name+' · '+time(line.from)+' to '+time(line.until)+' · '+line.status+(line.amount?' · '+money(line.amount):'');
      el('lines').append(li);
    }
    if (!result.lines.length) el('notice').textContent='No loan wage entries for this club in the selected year.';
    el('report').hidden=false;
  } catch(error) {if (attempt===version) el('notice').textContent=error.message;}
  finally {if (attempt===version) el('open').disabled=false;}
};
el('close').onclick=close;
window.addEventListener('pagehide',close);
