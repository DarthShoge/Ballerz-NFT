import {withBar} from './rating-bar.js';
import {settlementPanel,transferHistory} from './transfer-review.js';
import {windowText} from './role-capacity.js';
import {workspace,signClubAction,Unconfirmed} from './club-workspace.js';
import {destination} from './manager-context.js';
import {playerForm} from './club-form.js';
import {clubNavigation} from './club-navigation.js';
import {marketPath,squadPath,plannerPath} from './squad-links.js';
import {marketTerms} from './market-terms.js';
import {localTime} from './club-time.js';
import {signatureSkills,signingTier} from './recruit-profiles.js';
import {coverDesk} from './cover-options.js';
import {offerBudget} from './cover-budget.js';

const $=id=>document.getElementById(id);
const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const link=(text,href)=>Object.assign(el('a',text,'action'),{href});
const button=(text,onclick,primary=false)=>Object.assign(el('button',text,primary?'primary':'secondary'),{type:'button',onclick});
const money=n=>Number(n).toLocaleString('en-GB')+' BB';
const bar=(...items)=>{const box=el('div','','desk-actions');box.append(...items);return box;};
const status=text=>{$('status').textContent=text;};
const detail=$('detail');
function facts(entries){
  const list=el('dl');
  for(const [term,value,range,max] of entries)list.append(el('dt',term),withBar(el('dd',value),range,max));
  return list;
}
async function refresh(context,restore){
  const start=Date.now(),tick=performance.now();
  const {club,data,player}=context;
  const response=await fetch('/api/office/market?club='+encodeURIComponent(club.id),{cache:'no-store'});
  if(response.status===401)location.reload();
  if(!response.ok)throw Error('Check your access and refresh the market.');
  const market=await response.json();
  const now=()=>market.now+Math.max(Date.now()-start,Math.ceil(performance.now()-tick));
  if(market.club!==club.id || market.wallet!==data.wallet || market.rev!==club.rev || market.squad!==club.squad.version)
    throw Error('Your club changed. Refresh to check the current squad.');
  const owner=club.role==='owner';
  const {listings,tracked,eligible,version}=market;
  const {players,pool}=club.squad;
  const own=listings.filter(o=>o.terms.seller===club.id);
  const external=listings.filter(o=>o.terms.seller!==club.id);
  const options=pool.filter(p=>market.options.includes(p.id));
  const trackedOptions=tracked.map(id=>options.find(p=>p.id===id)??{id,name:'Option closed',closed:true});
  const coast=!!club.squad.recruitment?.season;
  const roster=players.map(p=>({...p,own:true,offer:!coast&&own.find(o=>o.terms.player===p.id)}));
  const targets=external.map(o=>({...o,id:o.listing,name:o.terms.name,wage:o.wages,offer:o}));
  const groups={
    Players:{list:roster,title:'My squad',hint:'Select a player to check their title, wage and transfer status.'},
    Listings:{list:targets,title:'Other clubs',hint:'Owners can register interest at the listed price. Each club sees only its own responses.'},
    Recruitment:{list:options,title:'Recruitment',hint:'Compare the starter pool with your squad. Shortlisting never places a bid.'},
    Shortlist:{list:trackedOptions,title:'Shortlist',hint:'Saved privately for the owner and manager of this club.'}
  };
  const requested=player?'Players':targets.length?'Listings':'Players';
  let tab=restore?.tab??requested;
  const params=new URLSearchParams(location.hash.slice(1));
  const target=params.get('listing');
  const closed=coast?[]:market.closed??[];
  const missed=closed.find(r=>r.listing===target);
  const past=market.settlement.history.find(h=>h.listing===target);
  const absent=!restore && params.has('listing') && !targets.some(o=>o.id===target);
  if(!restore && params.has('listing') && (player || !params.has('club') || params.getAll('listing').length!==1 ||
      (absent&&!past&&!missed)))throw Error('This listing is no longer available. Open the transfer market from Manager home.');
  let selected=restore?.id??player?.id??target;
  let compared=restore?.compared??player?.id;
  let busy=false;
  const url=id=>marketPath(club.id,tab==='Players'?id:null,tab==='Listings'?id:null);
  $('club').textContent=club.name+' · '+club.role;
  clubNavigation($('links'),club,marketPath);
  $('headline').textContent=club.name;
  const replies=own.reduce((n,o)=>n+o.interests.length,0);
  $('activity').textContent=own.length+' listed · '+replies+(replies===1?' reply':' replies')+
    ' · Interest sent on '+external.filter(o=>o.interests.length).length+' · '+tracked.length+' shortlisted';
  $('eligibility').replaceChildren(el('strong',market.blocked?'Incoming checks':'Open for interest'),
    el('p',market.blocked??'Transfer checks are repeated before a buyer is selected.'));
  if(!owner)$('eligibility').append(el('p','You can edit the shortlist. Only the owner can approve terms.'));
  if(coast){
    if(target)throw Error('This listing does not belong to the Coast League. Open Recruitment from your desk.');
    document.title='Squad cover · Ballerz';
    document.querySelector('h1').textContent='Squad cover';
    $('activity').textContent=players.length+' registered · '+money(club.squad.recruitment.spentBB)+' recruitment cost';
    $('eligibility').replaceChildren(el('strong','Internal options only'),
      el('p','Compare your signed players. No new fees, bids or changes to a locked team sheet.'));
    $('outside-market').hidden=true;
    for(const key of ['Listings','Recruitment','Shortlist'])delete groups[key];
    groups.Players.hint='Select a player to see their recruitment cost, transfer status and development options.';
    tab='Players';
    coverDesk($('cover'),club,player);
  }
  for(const a of coast||absent?[]:market.settlement.approvals){
    const listing=listings.find(o=>o.listing===a.listing);
    if(!listing?.selected)continue;
    const seller=listing.terms.seller===club.id;
    const signed=seller?a.sellerSigned:a.buyerSigned;
    $('eligibility').append(button((signed || !owner?'View status · ':'Review · ')+listing.terms.name,()=>{
      switchTo(seller?'Players':'Listings','',seller?listing.terms.player:listing.listing);
      const panel=detail.querySelector('.trade-review');
      panel?.scrollIntoView({block:'center'});
      panel?.focus({preventScroll:true});
    }));
  }
  if(!coast)transferHistory($('transfer-log'),club,absent?(past?[past]:[]):market.settlement.history);
  const lost=$('lost-targets');
  lost.replaceChildren();
  lost.hidden=!closed.length;
  if(closed.length){
    lost.append(el('h2','Still looking for cover?'),
      el('p','Recent searches with no active interest. Check the position again before choosing a replacement. No new offer or transfer has been made here.'));
    for(const entry of absent?(missed?[missed]:[]):closed){
      const row=el('details');
      row.open=absent;
      row.append(el('summary',entry.name+' · '+entry.position+' · Interest ended'),
        el('p','The previous request is closed. A destination is unknown without a registered transfer.'));
      const links=[];
      for(const [key,name] of [['Players','My squad'],['Shortlist','Shortlist'],['Recruitment','Recruitment pool'],['Listings','Other clubs']]){
        const rows=groups[key].list.filter(p=>!p.closed && p.position===entry.position);
        if(!rows.length)continue;
        links.push(button(name+' · '+entry.position+' ('+rows.length+')',()=>{
          // Opening an alternative is always a new review. Do not carry a
          // reference, price, consent or selection over from a missed target.
          $('views').hidden=$('market-search').hidden=false;
          switchTo(key,entry.position);
          $('position').focus();
        }));
      }
      row.append(bar(...links));lost.append(row);
    }
    if(absent&&!missed)lost.hidden=true;
  }
  $('content').hidden=false;
  async function sign(action,params,success){
    if(busy)return;
    busy=true;
    $('content').inert=true;
    $('refresh').disabled=true;
    status('Review the club action in your Ballerz wallet.');
    try{
      await signClubAction(data,club,action,{version,...params});
    }catch(e){
      busy=false;
      $('refresh').disabled=false;
      if(e instanceof Unconfirmed)$('content').hidden=true;
      $('content').inert=false;
      status(e.message);
      $('status').scrollIntoView({block:'center'});
      return;
    }
    $('content').hidden=true;
    try{
      await refresh(await workspace(),{tab,id:selected,compared});
      status(success);
      if(selected && detail.querySelector('h2'))detail.focus();
    }catch{
      status('Approval recorded. Refresh to view current terms.');
    }finally{
      $('content').inert=false;
      $('refresh').disabled=false;
    }
  }
  function ownState(p){
    return p.offer?(p.offer.selected?'Buyer chosen':p.offer.interests.length?'Interest received':'Listed'):
      p.grantClaimBB?'Startup grant':p.kind==='club-bound'?'Club-bound':p.unavailable || (eligible.includes(p.id)?'Available to list':'Checks pending');
  }
  function describe(p){
    if(p.closed)return ['Unavailable','Remove'];
    if(p.own)return [ownState(p),p.offer?money(p.offer.price):money(p.wage)+' / year'];
    if(p.offer)return [money(p.price),p.selected?'Buyer chosen':p.interests.length?'Interest sent':p.club];
    return [money(p.fee),tracked.includes(p.id)?'Shortlisted':p.kind==='prospect'?'Prospect':'Starter'];
  }
  function compare(p){
    const local=players.filter(x=>x.position===p.position).sort((a,b)=>b.ability-a.ability);
    if(!local.length)return;
    const field=el('label','Compare with your '+p.position);
    const select=el('select');
    for(const q of local)select.add(new Option(q.name+(q.unavailable?' · '+q.unavailable:''),q.id));
    if(local.some(x=>x.id===compared))select.value=compared;
    field.append(select);
    const summary=el('div');
    const diff=n=>(n>0?'+':'')+n;
    function draw(){
      const q=local.find(x=>x.id===select.value);
      summary.replaceChildren(facts([['Ability',p.ability+' vs '+(q.abilityRange?.join('–')??q.ability+' ('+diff(p.ability-q.ability)+')'),q.abilityRange,1000],
        ['Age',p.age+' vs '+q.age],['Annual wage difference',(p.wage>q.wage?'+':'')+money(p.wage-q.wage)]]),
        link('View '+q.name,squadPath(club.id,q.id)),playerForm(club,q.id,'Your player · '+q.name));
    }
    select.onchange=()=>{compared=select.value;draw();};draw();
    detail.append(el('h3','Squad comparison'),bar(field),summary);
  }
  function publish(p){
    const label=el('label','Asking price in test BB');
    const input=Object.assign(el('input'),{inputMode:'numeric',maxLength:16,value:p.fee?String(p.fee):''});
    label.append(input);
    const preview=el('p','','estimate');
    const review=button('Review listing',()=>{
      const price=Number(input.value);
      const until=market.now+86400000;
      if(until<=Date.now()){status('Refresh before listing.');return;}
      input.disabled=review.disabled=true;
      const terms=marketTerms(p,club,price,until);
      confirmation.replaceChildren(el('p','Publish '+p.name+' for '+money(price)+' until '+localTime(until)+
        '. Other clubs will see this title, age, position, ability, wage and grant.'),
        el('code',p.mint),bar(button('Sign listing',()=>sign('marketList',terms,'Listing published.'),true),
          button('Edit',()=>{confirmation.replaceChildren();input.disabled=review.disabled=false;input.focus();})));
    });
    const confirmation=el('div');
    function quote(){
      const price=Number(input.value);
      review.disabled=!/^[1-9][0-9]*$/.test(input.value) || !Number.isSafeInteger(price+p.wage);
      preview.textContent=review.disabled?'Enter a positive whole-BB amount.':
        'On an independent sale, '+money(Math.min(price,p.fee))+' goes to the treasury and '+money(Math.max(0,price-p.fee))+
        ' to your club before other obligations. '+(price<p.fee?'The club owes no grant shortfall. ':'')+
        'The buyer also reserves up to '+money(p.wage)+' for wages.';
    }
    input.oninput=quote;quote();
    detail.append(el('h3','List this player'),bar(label,review),preview,confirmation);
  }
  function showOffer(o,own){
    const {listing,terms,interests}=o;
    const quoted=market.settlement.approvals.some(a=>a.listing===listing);
    detail.append(el('h3',o.selected?'Buyer chosen · Settlement pending':'Listed by '+o.club));
    if(!quoted)detail.append(facts([['Price',money(o.price)],['Annual wage',money(o.wages)],['Buyer total · full year',money(o.total)],
        ['Starter grant',money(terms.grant)],['Closes',localTime(Number(terms.until))]]),
      el('code',terms.mint),el('p','Listing and interest are non-binding. The final quote uses only the remaining wage year.','note'));
    if(!own&&!quoted&&!o.selected)detail.append(offerBudget(club,market,o,data,localTime,now));
    if(o.selected)settlementPanel(detail,{club,wallet:data.wallet,offer:o,settlement:market.settlement});
    if(own){
      if(!quoted)detail.append(el('p','Independent sale estimate · Treasury '+money(o.estimate.recovered)+
        ' · Club '+money(o.estimate.sellerProceeds),'estimate'));
      for(const bid of interests){
        detail.append(el('h3',bid.name+' · @'+bid.buyerHandle));
        if(!bid.chosen && owner)detail.append(bar(button('Choose buyer',()=>sign('marketSelect',
          {listing,...terms,interest:bid.interest,buyer:bid.buyer,buyerHandle:bid.buyerHandle},
          'Buyer chosen. Independent settlement is still required.'),true)));
      }
      if(owner)detail.append(bar(button('Cancel listing',()=>sign('marketCancel',{listing},'Listing cancelled.'))));
    }else if(interests.length){
      detail.append(el('p','Your interest is recorded.'));
      if(owner)detail.append(bar(button('Withdraw interest',()=>sign('marketWithdraw',
        {listing,interest:interests[0].interest},'Interest withdrawn.'))));
    }else if(owner && o.canRespond){
      detail.append(bar(button('Sign purchase interest',()=>sign('marketInterest',{listing,...terms},'Interest sent.'),true)));
    }else if(owner)detail.append(el('p',market.blocked??'Separate control is required.'));
  }
  function inspect(p){
    detail.replaceChildren();
    if(!p){
      detail.append(el('h2','No players found'),el('p','Try another view or clear the filters.'));
      if(coast)return;
      if(!options.length)detail.append(bar(link('Check recruitment',destination(club,'recruit'))));
      else detail.append(bar(button('Explore recruitment',()=>switchTo('Recruitment'))));
      return;
    }
    detail.append(el('small',p.own?ownState(p):p.offer?p.club:'Recruitment pool'),el('h2',p.name));
    if(!p.closed){
      detail.append(withBar(el('p',p.position+' · Age '+p.age+' · Ability '+(p.abilityRange?.join('–')??p.ability)+' · '+money(p.wage)+' / year'),p.abilityRange,1000));
    }
    if(p.own){
      if(p.draftAttributes){
        detail.append(el('p',signingTier(p.recruitmentBB)+' · '+p.profile),
          facts(signatureSkills(p).map(s=>[s.label,s.score+' / 100',s.score])));
      }
      detail.append(bar(link('Player profile',squadPath(club.id,p.id)),link('Plan role',plannerPath(club.id,p.id))));
      detail.append(playerForm(club,p.id));
      const plan=club.squad.rolePlan;
      if(plan){
        const label=plan.xi.includes(p.id)?'Starting XI':'Reserves';
        detail.append(el('p',label+' · '+plan.formation,'note'));
        for(const role of plan.promises.filter(row=>row.id===p.id))
          detail.append(el('p','Draft role · '+role.role+' · '+windowText(role),'note'));
      }
      if(p.offer)showOffer(p.offer,true);
      else if(p.grantClaimBB)detail.append(el('p','Treasury first claim · '+money(p.grantClaimBB)+'. Review resale examples in the player profile. Demo players have no tradeable title.','estimate'));
      else if(coast)detail.append(el('p','Club-bound · No transfer or loan. Compare alternatives above.','estimate'));
      else if(p.kind==='club-bound')detail.append(el('p','This player belongs to the club and cannot be sold or loaned.','estimate'),
        bar(button('Compare recruitment options',()=>{compared=p.id;switchTo('Recruitment',p.position);})));
      else if(!eligible.includes(p.id))detail.append(el('p',p.unavailable??'Check admission, title delivery, payroll and availability.'));
      else if(owner)publish(p);
    }else if(p.offer){showOffer(p.offer,false);compare(p);}
    else{
      if(!p.closed)detail.append(facts([['Estimated ceiling',p.range.join('–'),p.range,1000],['Signing fee',money(p.fee)],
        ['Fee and wages',money(p.fee+p.wage)]]));
      detail.append(bar(tracked.includes(p.id)?
        button('Remove from shortlist',()=>sign('marketForget',{player:p.id},'Removed from shortlist.')):
        button('Add to shortlist',()=>sign('marketFollow',{player:p.id,name:p.name},'Added to your club shortlist.'),true),
        ...(p.closed?[]:[link('Compare in recruitment',destination(club,'recruit')+'&option='+encodeURIComponent(p.id))])));
      if(!p.closed)compare(p);
    }
  }
  function redraw(){
    const {list,title,hint}=groups[tab];
    $('heading').textContent=title;
    $('hint').textContent=hint;
    if(tab==='Recruitment' || tab==='Shortlist')$('hint').append(' ',link('Recruitment desk',destination(club,'recruit')));
    const pos=$('position').value,q=$('search').value.trim().toLowerCase();
    const rows=list.filter(p=>(!pos || p.position===pos) && (p.name+' '+(p.club??'')).toLowerCase().includes(q));
    const current=rows.find(p=>p.id===selected)??rows[0];
    selected=current?.id;
    $('count').textContent=rows.length+' of '+list.length;
    const results=$('results');
    results.replaceChildren();
    for(const p of rows){
      const row=button('',()=>{
        selected=p.id;
        for(const child of results.children)child.setAttribute('aria-pressed',String(row===child));
        history.replaceState(null,'',url(p.id));
        inspect(p);detail.focus();
      });
      row.setAttribute('aria-pressed',String(current===p));
      const [note,cost]=describe(p);
      const name=el('span',p.name),label=el('span',note);
      name.append(withBar(el('small',p.closed?p.id:p.position+' · '+(p.draftAttributes?p.profile:(p.abilityRange?.join('–')??p.ability)+' ability')),
        !p.closed&&!p.draftAttributes?p.abilityRange:null,1000));
      label.append(el('small',cost));
      row.append(name,label);results.append(row);
    }
    const active=results.querySelector('[aria-pressed=true]');
    if(active)results.scrollTop=active.offsetTop-results.offsetTop;
    history.replaceState(null,'',url(selected));
    inspect(current);
  }
  function switchTo(next,pos='',id){
    tab=next;selected=id;
    $('search').value='';$('position').value=pos;
    for(const b of $('views').children)b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
    redraw();
  }
  $('views').replaceChildren(...Object.entries(groups).map(([key,g])=>{
    const b=button(g.title+' ('+g.list.length+')',()=>switchTo(key));
    b.dataset.tab=key;b.setAttribute('aria-pressed',String(key===tab));return b;
  }));
  $('filters').onsubmit=e=>e.preventDefault();
  $('search').oninput=$('position').onchange=redraw;
  // A stale deep link must never select a different live offer by default.
  $('views').hidden=$('market-search').hidden=absent;
  if(absent){
    detail.replaceChildren();
    $('results').replaceChildren();
    $('eligibility').replaceChildren(el('strong',missed?'Previous interest ended':'See transfer activity'),
      link('Open the current market',marketPath(club.id)));
  }else redraw();
}
$('refresh').onclick=()=>location.reload();
addEventListener('hashchange',()=>location.reload());
addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
workspace().then(async ctx=>{await refresh(ctx);status('');}).catch(e=>status(e.message));
