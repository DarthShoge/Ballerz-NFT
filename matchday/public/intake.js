const status=document.querySelector('#status');
const names={GK:'Goalkeepers',DF:'Defenders',MF:'Midfielders',FW:'Forwards'};
try {
  const response=await fetch('/api/intake',{cache:'no-store'});
  if (!response.ok) throw Error();
  const plan=await response.json();
  if (!plan) status.textContent='The club office has not published an intake yet.';
  else {
    status.textContent='Scheduled ranking opening · '+new Date(plan.opensAt).toLocaleString();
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
  }
} catch {status.textContent='The supply report could not be loaded. Refresh to try again.';}
