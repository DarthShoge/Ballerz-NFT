import { rankingMessage } from './intake-ranking-message.js';

const status=document.querySelector('#status');
const names={GK:'Goalkeepers',DF:'Defenders',MF:'Midfielders',FW:'Forwards'};
try {
  const response=await fetch('/api/intake',{cache:'no-store'});
  if (!response.ok) throw Error();
  const plan=await response.json();
  if (!plan) status.textContent='The club office has not published an intake yet.';
  else {
    status.textContent=(Date.now()<plan.opensAt?'Rankings open':'Ranking opening')+' · '+new Date(plan.opensAt).toLocaleString();
    document.querySelector('#summary').textContent=plan.retirements+' retirement replacements and '+plan.expansionPlaces+
      ' separately approved expansion places. Retirement records through game year '+plan.throughYear+'.';
    for (const row of plan.rows) {
      const tr=document.createElement('tr'),heading=document.createElement('th');
      heading.scope='row';heading.textContent=names[row.position];tr.append(heading);
      for (const n of [row.replacement,row.expansion,row.fromStock+row.expansionStock]) {
        const cell=document.createElement('td');cell.textContent=n;tr.append(cell);
      }
      document.querySelector('tbody').append(tr);
    }
    document.querySelector('#stock').textContent=plan.availableStock+' eligible treasury titles at finalized slot '+
      plan.inventorySlot+'. New titles needed for replacements: '+plan.newReplacements+'.';
    document.querySelector('#supply').hidden=false;
    if (plan.ranking) showDraw(plan.ranking);
  }
} catch {status.textContent='The supply report could not be loaded. Refresh to try again.';}

function showDraw(pool) {
  const titles=new Map(pool.prospects.map(p=>[p.mint,p]));
  const list=(id,items)=>{
    const target=document.getElementById(id);
    for (const label of items) {
      const li=document.createElement('li');li.textContent=label;target.append(li);
    }
  };
  const label=m=>{const p=titles.get(m);return p.name+' · '+p.position+' · ability '+p.ability+' · '+p.scoutingReport+
    ' · '+p.afterCredit.toLocaleString()+' BB after credit';};
  document.getElementById('deadline').textContent='Ranking deadline · '+new Date(pool.closesAt).toLocaleString();
  if (pool.eliteRule) {
    const access=document.getElementById('elite-access');
    access.textContent='A qualifying retiree earns reserve access with two seasons of at least 26 weeks at 750 ability for the same club. Three eligible unfunded intakes end reserve access. A funded miss preserves priority and the regular signing credit survives expiry.';
    access.hidden=false;
  }
  document.getElementById('funding').textContent=pool.funding?
    'A separate joint BB account secures each shortlist. Signing a ranking by itself does not move funds.':
    'Rehearsal only. This draw cannot settle a purchase.';
  if(pool.mine?.length){
    document.getElementById('my-rankings').hidden=false;
    list('holds',pool.mine.map(r=>{
      const p=titles.get(r.mint);
      const prefix=r.club+' · revision '+r.revision+' · '+r.bb.toLocaleString()+' BB · ';
      if(p)return prefix+p.name+' · '+(r.status==='registered'?'Signed and registered':'Awarded, awaiting confirmed registration')+
        ' · fee '+p.afterCredit.toLocaleString()+' BB · wages '+p.wages.toLocaleString()+' BB · excess '+(r.bb-p.afterCredit).toLocaleString()+' BB';
      return prefix+({'refund eligible':'No award. Check your wallet for a refund or request release from the operator.',
        withdrawn:'Withdrawn. Funds can be released after allocation.',ranked:'Funding verified. Awaiting allocation.'})[r.status];
    }));
  }
  list('reserved',pool.reserved.map(label));
  list('regular',(pool.result?.regular ?? pool.regular).map(m=>titles.get(m).name));
  document.getElementById('order').textContent='Each club can pick once per pass. Oldest funded claim first. Tied clubs draw in this order: '+pool.clubOrder.join(', ')+'.';
  document.getElementById('seed').textContent=pool.seed;
  if (pool.result) {
    const picks=pool.result.picks.map(p=>'Pass '+p.pass+' · '+p.club+' · '+titles.get(p.mint).name);
    list('picks',picks.length?picks:['No reserved prospects were allocated.']);
    document.getElementById('outcome').hidden=false;
  }
  if (!pool.result && Date.now()<pool.closesAt) rankingForm(pool,titles);
  document.getElementById('draw').hidden=false;
}

function rankingForm(pool,titles) {
  const el=id=>document.getElementById(id);
  const choices=[];
  for (const club of pool.clubOrder) el('club').add(new Option(club,club));
  function render() {
    el('choice').replaceChildren();el('preferences').replaceChildren();
    for (const mint of pool.reserved.filter(m=>!choices.includes(m))) el('choice').add(new Option(titles.get(mint).name,mint));
    for (const mint of choices) {
      const p=titles.get(mint),li=document.createElement('li');
      li.textContent=p.name+' · fee '+p.fee+' BB · after credit '+p.afterCredit+' BB · wages '+p.wages+' BB';
      el('preferences').append(li);
    }
    const max=Math.max(0,...choices.map(m=>titles.get(m).afterCredit));
    el('maximum').textContent=choices.length?'Highest fee after credit · '+max.toLocaleString()+
      ' BB. Budget separately for the winning player’s full wages.':'';
    el('add').disabled=choices.length===pool.reserved.length;el('undo').disabled=!choices.length;
  }
  el('add').onclick=()=>{choices.push(el('choice').value);render();};
  el('undo').onclick=()=>{choices.pop();render();};
  el('rank-form').onsubmit=async event=>{
    event.preventDefault();
    const button=event.submitter;
    button.disabled=true;
    try {
      const request={opensAt:pool.opensAt,club:el('club').value,claim:el('claim').value.trim(),
        revision:el('revision').valueAsNumber,choices:[...choices]};
      const {connectLoanWallet}=await import('./loan-wallet.js');
      const wallet=await connectLoanWallet();
      const message=rankingMessage(pool,request,wallet.address);
      const bytes=await wallet.sign(new TextEncoder().encode(message));
      const data=JSON.stringify({...request,signature:btoa(String.fromCharCode(...bytes))},null,2);
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));
      link.download='ballerz-ranking-'+request.revision+'.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      el('ranking-status').textContent='Signed file ready. Send it to the pilot operator for submission.';
    } catch (error) {el('ranking-status').textContent=error.message;}
    finally {button.disabled=false;}
  };
  render();el('rank-form').hidden=false;
}
