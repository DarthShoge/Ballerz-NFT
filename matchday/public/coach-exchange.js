import {localTime} from './club-time.js';

const labels={appoint:'Appoint as coach',sell:'Offer rights for sale',withdraw:'Withdraw sale',
  buy:'Buy coaching rights',list:'List for rental',unlist:'Withdraw rental',rent:'Reserve this coach',
  assign:'Assign to my club',cancel:'Cancel and refund',deliver:'Collect report'};
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const bb=amount=>amount+' test BB';
const period=s=>localTime(Number(s.start))+' – '+localTime(Number(s.end));

export function coachExchange(club,approve){
  const market=club.coachMarket;
  const panel=node('details');
  panel.id='coaches-'+club.id;
  panel.className='coach-exchange';
  panel.append(node('summary','Retired coaches · '+market.owned+' at your club'),
    node('h3',bb(market.available)+' available · '+bb(market.held)+' held'),
    node('p','Separate trial balance. A coaching right stays with the club through owner changes. No tokens or real payments.'),
    node('p','Book one exclusive game week for one position report. Collect before expiry or cancel for a full refund. The host receives 90% on delivery. The platform receives 10%.'));
  if(!club.squad.active)panel.append(node('p','Activate your squad before hiring or buying.'));
  if(!market.cards.length)panel.append(node('p','No coaches available. Retired footballers who opt in appear at their final club first.'));
  for(const card of market.cards){
    const entry=node('article');
    entry.append(node('small',card.candidate?'Consented · awaiting appointment':card.mine?'Your coach':'Held by '+card.holder),
      node('h3',card.name+' · '+card.position),
      node('p','Retired in year '+card.year+' at '+card.origin+' · '+card.years+' years · '+card.appearances+' appearances'));
    if(card.asking)entry.append(node('p','Rights for sale · '+bb(card.asking)));
    for(const slot of card.appointments){
      entry.append(node('p',period(slot)+' · '+slot.state+' · '+bb(slot.fee)));
      if(slot.report)entry.append(node('blockquote',slot.report));
    }
    if(card.actions.length){
      const form=node('form'),label=node('label','Choose an action'),pick=node('select');
      pick.setAttribute('aria-label','Action for '+card.name);
      pick.add(new Option('Choose terms',''));
      pick.required=true;
      for(const [i,a] of card.actions.entries()){
        const dated=['list','unlist','rent','assign','deliver','cancel'].includes(a.operation);
        const title=labels[a.operation]+(dated?' · '+localTime(Number(a.start)):'')+' · '+bb(a.price);
        pick.add(new Option(title,String(i)));
      }
      const preview=node('p'),submit=node('button','Review in wallet');
      preview.setAttribute('role','status');submit.hidden=true;
      pick.onchange=()=>{
        const a=card.actions[pick.value];
        submit.hidden=!a;
        if(!a){preview.textContent='';return;}
        const terms={
          appoint:'Accept one coaching right for this club. The footballer stays retired.',
          sell:'A buyer can take this right at the stated price until you withdraw.',
          buy:'The full price goes to the selling club.',
          withdraw:'Remove the sale offer.',unlist:'Remove the available slot.',
          assign:'Reserve this week for your own club at no cost.',
          cancel:'Release the unused booking and return the full amount.',
          deliver:'Receive private advice. Delivery ends the refund window.',
          list:'A booking locks this coach for the whole slot.',
          rent:'The fee is held until you collect the report.'
        };
        const dated=['list','unlist','rent','assign','deliver','cancel'].includes(a.operation);
        preview.textContent=labels[a.operation]+' · '+card.name+' · '+bb(a.price)+'. '+terms[a.operation]+
          (dated?' '+period(a)+'.':'')+(Number(a.commission)?' Host '+bb(a.price-a.commission)+
            ' · platform '+bb(a.commission)+'.':'');
      };
      label.append(pick);form.append(label,preview,submit);
      form.onsubmit=e=>{
        e.preventDefault();
        const action=card.actions[pick.value];
        if(action)approve(action);
      };
      entry.append(form);
    }else entry.append(node('p','No action available. Check dates, budget and club eligibility.'));
    panel.append(entry);
  }
  const e=market.economy;
  const audit=node('details');
  audit.append(node('summary','Receipts and market totals'),
    node('p','Clubs may buy up to '+market.limit+' coaching rights in total. Largest holding · '+e.largest+' of '+e.supply+'.'),
    node('p','All clubs · '+bb(e.reserved)+' reserved · '+bb(e.held)+' held · '+bb(e.income)+' earned · '+
      bb(e.platform)+' platform fees · '+bb(e.refunds)+' refunded.'));
  for(const r of market.receipts)audit.append(node('p',localTime(r.at)+' · '+r.player+' · '+r.kind+' · '+bb(r.change)));
  panel.append(audit);
  return panel;
}
