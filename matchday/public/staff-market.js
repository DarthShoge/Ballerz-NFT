import {responseTerms} from './staff-welfare.js';
import {evaluateOffer,negotiationTerms} from './staff-negotiation.js';
import {capacity,payrollCap,restriction} from './staff-market-rules.js';

const amount=n=>n.toLocaleString('en-GB');
const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const date=at=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const job=kind=>kind==='youth'?'Scouts':'Coaches';
const special=p=>(p.skills?.join(' · ')??p.hours+'h reports')+' · '+p.positions.join(' / ');
const terms=p=>amount(p.wage)+' test BB/week · '+p.weeks+' weeks · '+amount(p.wage*p.weeks)+' total';

function welfare(c,p,review){
  const state=c.facilities.people[p.id],owner=c.role==='owner';
  const box=el('div','','staff-care'+(state.request?' concerned':''));
  const title=state.request==='raise'?'Pay review requested':state.request==='release'?'Release requested':'Staff check-in';
  box.append(el('strong',title),el('p',state.reason));
  const scores=el('div','','staff-scores');
  for(const [label,value] of [['Happiness',state.happiness],['Manager trust',state.trust]]){
    const cell=el('div',label+' · '+value+'/100');
    const bar=Object.assign(el('progress'),{max:100,value});
    bar.setAttribute('aria-label',p.name+' '+label);
    cell.append(bar);
    scores.append(cell);
  }
  box.append(scores);
  if(state.renewal)box.append(el('small',state.renewal>0?'More inclined to renew':'Less inclined to renew'));
  if(state.links.length){
    const links=el('details');
    links.append(el('summary','Player relationships · '+state.links.length));
    for(const link of state.links)links.append(el('p',link.name+' · '+link.strength+'/100'));
    box.append(links);
  }
  if(state.request==='raise')box.append(el('p','Requested wage · '+amount(state.requestedWage)+' test BB/week'));
  if(c.frozen)return box;
  const actions=el('div','','staff-actions');
  function action(choice,label,note,disabled=false){
    const button=el('button',label,choice==='raise'?'primary':'secondary');
    button.disabled=disabled;
    button.onclick=()=>review('staffResponse',responseTerms(p,state,choice),label+'?',p.name+' · '+title,note);
    actions.append(button);
  }
  if(state.canMeet && (c.role==='manager' || !c.manager))action('meet','Hold check-in',
    'Listen to concerns and build trust. A meeting can ease frustration for one game week. Pay stays unchanged.');
  if(state.request && owner){
    if(state.request==='raise'){
      action('raise','Approve raise','Increase weekly pay from '+amount(p.wage)+' to '+amount(state.requestedWage)+
        ' test BB now through '+date(p.ends)+'. Any future offer stays unchanged.',!state.canRaise);
      if(!state.canRaise)box.append(el('p','Other commitments leave too little payroll for this raise.'));
    }else{
      action('release','Agree release','End this contract immediately. The post and weekly budget reopen. Existing plans and reports are kept.',state.locked);
      if(state.locked)box.append(el('p','An existing offer or contract prevents early release.'));
    }
    action('decline','Decline request','Keep the current terms. This may hurt trust and the staff member may ask again next week.');
  }
  if(state.request && !owner)box.append(el('p','Only the owner can change contract terms.'));
  box.append(actions);
  return box;
}

function negotiation(row,person,site,starts,current,review){
  const staff=site.staff,previous=staff.bids.find(x=>x.id===person.id);
  const max=capacity(person,staff).available;
  const input=Object.assign(el('input'),{type:'number',min:'1',max:String(max),step:'1',
    value:String(previous?.wage??Math.min(max,person.wage))});
  input.setAttribute('aria-label',person.name+' weekly wage');
  const label=el('label','Weekly offer · test BB');
  label.append(input);
  const reply=el('p'),counter=el('button','Match counteroffer','secondary');
  const verb=previous?'Revise ':starts?(current?'Renew ':'Approach '):'Review ';
  const button=el('button',verb+person.name,'primary');
  const box=el('div','','negotiation');
  box.append(label,reply,counter,button);
  function update(){
    const wage=input.valueAsNumber;
    const {minimum}=evaluateOffer(person,site,wage);
    const valid=Number.isSafeInteger(wage) && wage>0 && wage<=max;
    const low=valid && wage<minimum;
    button.disabled=!valid || low;
    counter.hidden=!low;
    reply.textContent=!valid?'Enter a whole wage from 1 to '+amount(max)+'.':
      low?'Counteroffer · '+amount(minimum)+' test BB per week.':
      (starts?'Will consider':'Will accept')+' · '+amount(wage*person.weeks)+' total · '+amount(max-wage)+' weekly budget left';
    counter.onclick=()=>{input.value=String(minimum);update();};
    button.onclick=()=>review('negotiateStaff',negotiationTerms(person,site,wage),
      (starts?verb:'Hire ')+person.name+'?',person.qualification+' · '+special(person)+' · '+terms({...person,wage}),
      (starts?'Reserves this post and wages. Decision due '+date(starts)+'. If accepted, the deal starts then. ':
        'Starts immediately. ')+'Early release requires mutual agreement. No automatic renewal or token transfer.');
  }
  input.oninput=update;
  update();
  row.append(box);
}

export function showMarket(c,review){
  const site=c.facilities,{contracts,incoming,offers,windows,available}=site.staff;
  const root=document.getElementById('sites');
  document.querySelector('.campus h1').textContent='Staff market';
  document.title='Staff market · Ballerz';
  document.getElementById('budget').textContent=amount(available)+' / '+amount(payrollCap)+' test BB available per week';
  document.getElementById('info').hidden=true;
  const intro=el('div','','staff-intro');
  intro.append(el('p','In the final 24 hours, staff compare offers using wages, club prestige, facilities and loyalty. Offers reserve a post and wages. Revise yours until expiry. Free agents decide immediately.'));
  if(c.role!=='owner')intro.append(el('p','Only the owner can sign contracts.'));
  const filter=el('select');
  filter.setAttribute('aria-label','Filter staff');
  filter.add(new Option('All candidates','all'));
  filter.add(new Option('Eligible now','eligible'));
  filter.add(new Option('On staff','active'));
  const requests=Object.values(site.people).filter(x=>x.request).length;
  filter.add(new Option('Staff requests ('+requests+')','requests'));
  if(new URLSearchParams(location.search).has('requests'))filter.value='requests';
  filter.add(new Option('Open to approaches','approach'));
  filter.add(new Option('My offers','bids'));
  if(incoming.length)filter.add(new Option('Incoming contracts','incoming'));
  intro.append(filter);
  const guide=el('details','','staff-guide');
  guide.append(el('summary','How staff earn reputation'),
    el('p','Coaches earn 1 point per player per game week for a skill gain from their clinic. Scouts earn 3 when a promoted reserve improves in the recommended focus.'),
    el('p','At 3, 7, 12 and 18 points, staff gain reputation and ask for 100 more test BB per week on new deals. They can earn higher qualifications, learn drills or speed up reports. Existing wages stay fixed.'));
  root.append(intro,guide);
  if(requests){
    const shortcut=el('button','Review staff requests · '+requests,'secondary');
    shortcut.onclick=()=>{filter.value='requests';filter.onchange();};
    guide.before(shortcut);
  }
  if(site.staff.decisions.length){
    const log=el('section','','decisions');
    log.append(el('h3','Recent decisions'));
    for(const result of site.staff.decisions)log.append(el('p',result.name+' · '+result.outcome+
      ' · Your offer '+amount(result.wage)+' test BB/week · '+date(result.at)+' · '+(result.reason??'Decision recorded')));
    root.append(log);
  }
  const lists=[];
  for(const kind of ['coaching','youth']){
    const column=el('article'),banner=el('div','','banner'),list=el('section','','staff-list');
    column.id=kind;
    const level=site[kind].level;
    const team=contracts.filter(p=>p.kind===kind);
    const future=incoming.filter(p=>p.kind===kind);
    const spend=team.reduce((sum,p)=>sum+p.wage,0);
    banner.append(el('small',(kind==='youth'?'Youth academy':'Coaching')+' · Level '+level),
      el('h2',job(kind)),el('span',team.length+' / '+level+' posts filled · '+amount(spend)+' test BB/week'));
    if(future.length)banner.append(el('p',future.length+' incoming · '+amount(future.reduce((n,p)=>n+p.wage,0))+' test BB/week committed'));
    const held=site.staff.bids.filter(x=>x.kind===kind);
    if(held.length)banner.append(el('p',held.length+' pending · '+amount(held.reduce((n,x)=>n+x.wage,0))+' test BB/week reserved'));
    column.append(banner,list);
    root.append(column);
    lists.push(()=>{
      list.replaceChildren();
      const open=offers.filter(p=>p.kind===kind && ![...team,...future].some(x=>x.id===p.id));
      for(const p of [...team,...future,...open]){
        const next=offers.find(x=>x.id===p.id);
        const starts=windows[p.id],pending=future.includes(p),current=team.includes(p);
        const fit=evaluateOffer(next,site,next.wage);
        const reason=restriction({...next,wage:fit.minimum},site);
        const bid=held.find(x=>x.id===p.id);
        if(filter.value==='bids' && !bid)continue;
        if(filter.value==='requests' && (!current || !site.people[p.id].request))continue;
        if(filter.value==='eligible' && reason || filter.value==='active' && !current ||
          filter.value==='approach' && !starts || filter.value==='incoming' && !pending)continue;
        const row=el('div','','offer');
        row.append(el('small','Level '+p.level+' · '+p.qualification),el('h3',p.name),
          el('strong',special(p)),el('p',current?amount(p.wage)+' test BB/week · '+p.weeks+'-week contract':terms(p)));
        row.append(el('strong',fit.traits.name+' · Values '+fit.traits.priority.toLowerCase()),
          el('p','Prestige '+site.staff.prestige+'/100 · Facility '+fit.level+'/5'+
            (fit.service?' · '+fit.service+' weeks of service at expiry':'')));
        const record=el('div','','reputation');
        record.append(el('strong',p.reputation+' · '+p.points+' pts'),
          el('span',p.next?'Next at '+p.next:'Top reputation'));
        const progress=el('progress');
        progress.max=p.next??18;
        progress.value=Math.min(p.points,progress.max);
        progress.setAttribute('aria-label',p.name+' reputation');
        row.append(record,progress);
        if(pending){
          row.classList.add('employed');
          row.append(el('strong','Joining '+date(p.starts)+' · Until '+date(p.ends)));
        }else{
          if(current){
            row.classList.add('employed');
            row.append(el('strong','On staff until '+date(p.ends)),welfare(c,p,review));
            if(site.staff.taken.includes(p.id))row.append(el('p','Leaving for another club at expiry.'));
          }
          if(starts)row.append(el('p','Decision '+date(starts)+(current?' · Asking '+terms(next):'')));
          if(bid)row.append(el('strong','Your pending offer · '+amount(bid.wage)+' test BB/week'));
          if(reason && (!current || starts))row.append(el('span',reason,'constraint'));
          else if(!reason && c.role==='owner' && !c.frozen)negotiation(row,next,site,starts,current,review);
        }
        list.append(row);
      }
      if(!list.childElementCount)list.append(el('p',filter.value==='active'?'No active contracts.':
        filter.value==='requests'?'No staff requests.':filter.value==='bids'?'No offers pending.':filter.value==='approach'?'No contracts in their final week.':'No matching candidates.'));
    });
  }
  filter.onchange=()=>lists.forEach(draw=>draw());
  filter.onchange();
}
