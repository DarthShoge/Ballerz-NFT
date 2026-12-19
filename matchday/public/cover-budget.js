// Local comparisons only. No wallet connector, storage, request or ledger dependency.
// Reserves outside the unrestricted vault cannot increase its available funds.
const whole=value=>Number.isSafeInteger(value)&&value>=0;
const asBB=value=>typeof value==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(value)?BigInt(value):null;
export function sourceBalance(source){
  const numbers=[source.funded,source.remitted,source.refunded].map(asBB);
  if(numbers.includes(null)||!['club','bursary'].includes(source.source))return null;
  const [funded,used,returned]=numbers;
  if(used+returned>funded)return null;
  return funded-used-returned;
}
export function wages(players){
  let total=0;
  for(const p of players){
    if(!whole(p.wage)||!whole(total+p.wage))return null;
    total+=p.wage;
  }
  return total;
}
export function costOptions({annual,price,weeks,share}){
  if(![annual,price,weeks,share].every(whole)||!price||annual<3000||annual>40000||
    !weeks||weeks>52||share>100||!whole(annual+price))return null;
  // One whole-BB upper bound on the borrower's share. Actual loan accounting
  // carries fractions to settlement. Never round each week independently.
  const borrowed=Math.ceil(annual*weeks*share/5200);
  return {borrowed,purchase:price+annual};
}
export function headroom(club,market,offer,now,office){
  const f=club.cash;
  if(!f||!office?.wallet||office.wallet!==market.wallet||!office.clubs.includes(club)||
    !whole(office.now)||office.now>market.now||now-office.now>=60000||
    club.role!=='owner'||club.frozen||club.id!==market.club||
    club.rev!==market.rev||club.squad.version!==market.squad||market.blocked||
    club.squad.incoming!=='eligible'||club.squad.recruitment||!offer.canRespond||
    offer.selected||!market.listings.includes(offer)||offer.terms.seller===club.id||
    f.status!=='eligible'||f.reason||f.pending||f.arrears!==0||
    ![f.available,f.balance,f.reserved,f.committed,f.expires*1000,market.now,now].every(whole)||
    !whole(f.reserved+f.committed)||f.available!==Math.max(0,f.balance-f.reserved-f.committed)||
    now<market.now||now-market.now>=60000||f.expires*1000<=now||
    !whole(offer.total)||offer.total!==offer.wages+offer.price||
    String(offer.price)!==offer.terms.price||String(offer.wages)!==offer.terms.wage||
    !whole(f.expires)||!whole(Number(offer.terms.until))||Number(offer.terms.until)<=now)return null;
  return f.available;
}
export function banLine(status,arrears){
  if(status==='banned'&&whole(arrears)&&arrears>0)return 'Incoming transfers blocked. '+arrears.toLocaleString('en-GB')+
    ' BB overdue. Partial payment leaves the ban in place. The ban lifts after the full payment is verified and completed years reconcile.';
  if(status==='eligible'&&arrears===0)return 'No recorded wage arrears. Other checks still apply.';
  return 'Check the payroll record before any incoming transfer.';
}

const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const format=n=>n.toLocaleString('en-GB')+' BB';
export function offerBudget(club,market,offer,office,when,now){
  const box=el('details');box.className='cover-budget';
  const title=el('summary','Compare cover costs');
  const span=el('select'),portion=el('select');
  for(const n of [1,2,4,8,13,26,52])span.add(new Option(n+' game week'+(n===1?'':'s'),n));
  for(const n of [0,25,50,75,100])portion.add(new Option(n+'%',n));
  span.value='4';portion.value='50';
  const label=(name,field)=>{const text=el('label',name);text.append(field);return text;};
  const controls=el('div');controls.className='cover-filters';
  controls.append(label('Example loan length',span),label('Your wage share',portion));
  const summary=el('div');summary.setAttribute('role','status');
  const total=wages(club.squad.players);
  box.append(title,el('p','Estimate at '+when(market.now)+'. The loan is a hypothetical comparison with no fee. No loan offer has been made.'),
    el('p',total===null?'Current wage total unknown.':'Registered squad · '+format(total)+' in listed annual wages.'),
    el('p',club.role==='owner'?banLine(club.squad.incoming,club.cash?.arrears):
      club.squad.incoming==='eligible'?'Wage check clear. Only the owner sees the vault balance.':'Check incoming restrictions with the owner.'),
    controls,summary,el('p','The purchase estimate reserves a full year. Settlement checks the locked rate and remaining time. Escrow, refunds in progress, projected prizes and restricted grants add nothing to the available vault balance.'),
    el('p','The owner must review current terms separately. These controls never send interest or sign a deal.'));
  function update(){
    const cost=costOptions({annual:offer.wages,price:offer.price,weeks:Number(span.value),share:Number(portion.value)});
    const free=headroom(club,market,offer,now(),office);
    summary.replaceChildren(el('p',free===null?'Headroom unavailable. The owner needs a current vault and an open, eligible offer.':
      'Unrestricted balance after holds · '+format(free)));
    if(!cost){summary.append(el('p','Check the recorded wage and price.'));return;}
    const row=(name,n)=>{
      const result=free===null?'':free>=n?' · '+format(free-n)+' left':' · '+format(n-free)+' short';
      summary.append(el('p',name+' · '+format(n)+result));
    };
    row('Current squad · Additional cost',0);
    row('Loan · Approximate wage share, rounded up',cost.borrowed);
    row('Permanent · Price and annual reserve',cost.purchase);
  }
  box.ontoggle=update;
  portion.onchange=span.onchange=update;
  update();
  const expires=Math.min(market.now+60000,office.now+60000,Number(offer.terms.until),club.cash?.expires*1000||Infinity);
  if(expires>now())setTimeout(()=>{if(box.isConnected)update();},expires-now()+10);
  return box;
}
