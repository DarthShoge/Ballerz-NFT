import {features,visitorBadge} from './ground-discovery.js';
import {editor,profile,matchesClub} from './identity-editor.js';
import {customCrest} from './coast-badge.js';
import {friendlyPath,friendlyStatus} from './club-calendar.js';
import {coachExchange} from './coach-exchange.js';
import {localTime as date} from './club-time.js';
import {clubNavigation} from './club-navigation.js';
import {squadPath,matchesPath} from './squad-links.js';
import {preference} from './manager-context.js';
import {leaguePanel} from './league.js';
import {squadPanel} from './starters.js';
import {founderPanel} from './founder.js';
import {connectLoanWallet} from './loan-wallet.js';
import {clubMessage} from './club-message.js';

const byId=id=>document.getElementById(id);
const workspace=byId('workspace'),status=byId('status'),search=byId('search');
let data,busy=false;
function el(tag,...items){
  const node=document.createElement(tag);
  node.append(...items);
  return node;
}
const p=text=>el('p',text);
const details=(title,...nodes)=>el('details',el('summary',title),...nodes);
function button(label,fn,secondary=false){
  const b=el('button',label);
  b.type='button';b.onclick=fn;
  if(secondary)b.className='secondary';
  return b;
}
function field(label,name,value='',optional=false){
  const input=el('input');
  input.name=name;input.value=value;input.required=!optional;input.autocomplete='off';
  input.maxLength=name==='evidence'?400:100;
  return el('label',label,input);
}
function form(title,fn,...inputs){
  const f=el('form',...inputs,el('button',title));
  f.onsubmit=e=>{e.preventDefault();fn(Object.fromEntries(new FormData(f)));};
  return f;
}
import {readOffice} from './player-ratings.js';
class OfficeUnavailable extends Error {}
async function api(path,body){
  let res,out;
  try{
    res=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
    if(res.status===401){location.reload();throw Error();}
    out=await res.json();
    if(path==='office'&&!body)readOffice(out);
  }catch{
    throw new OfficeUnavailable();
  }
  if(res.status>=500)throw new OfficeUnavailable();
  if(!res.ok)throw Error(out.error||'Request failed.');
  if(path==='office' && !body && out.wallet!==document.body.dataset.wallet){
    location.reload();throw Error('Wallet changed. Sign in again.');
  }
  return out;
}
function recovery(){
  // A POST may have committed before the reply was lost. Invalidate every
  // stale action and recover by reading the server, never replaying a signature.
  data=null;
  workspace.replaceChildren();byId('alerts').replaceChildren();byId('list').replaceChildren();
  status.replaceChildren('Club office is unavailable. A signed change may already be saved. Check the current status before signing again. ',
    button('Reload club status',()=>run(()=>refresh())));
  status.querySelector('button').focus();
}
async function run(fn){
  if(busy)return;
  busy=true;
  document.querySelectorAll('main button').forEach(b=>b.disabled=true);
  try{await fn();}catch(e){
    if(e instanceof OfficeUnavailable)recovery();
    else status.textContent=e.message;
  }
  finally{
    document.querySelectorAll('main button').forEach(b=>b.disabled=false);
    busy=false;
  }
}
function sign(c,action,params={}){
  run(async()=>{
    status.textContent='Check the action and wallet in Solflare before signing.';
    const {address,sign}=await connectLoanWallet();
    if(address!==data.wallet || address!==document.body.dataset.wallet)
      throw Error('Reconnect your Ballerz wallet before approving this club change.');
    const nonce=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
    const order={origin:location.origin,wallet:address,epoch:data.epoch,action,id:c?.id??'',rev:c?.rev??0,
      params,nonce,expires:Date.now()+90000};
    const bytes=await sign(new TextEncoder().encode(clubMessage(order)));
    await api('office',{order,signature:btoa(String.fromCharCode(...bytes))});
    if(action==='accept'){location.reload();return;}
    await refresh('Club office updated.');
    if(action==='coachMarket'){
      const target=byId('coaches-'+c.id);
      if(target){target.open=true;focusSection(target.id);}
    }
    if(['reserve','replaceReservation','release','appeal'].includes(action) && !c)focusSection('registration');
    if(action==='squadFree'){
      const team=data.clubs.find(item=>item.id===c.id && item.role==='owner' && item.squad?.active);
      if(team){
        preference(data.wallet).set(team.id);
        history.replaceState(null,'','#squad-'+team.id);
        focusSection('squad-'+team.id);
        status.append(' Your first team is ready. ',Object.assign(el('a','Open my first team'),{href:squadPath(team.id)}));
        if(document.getElementById('division-link'))
          status.prepend(Object.assign(el('a','Play my league'),{href:'/division.html'}),' · ');
      }
    }
    if(action==='confirm'||action==='foundClub'){
      const owner=data.clubs.find(item=>item.role==='owner');
      if(owner){
        preference(document.body.dataset.wallet).set(owner.id);
        const home=el('a','Go to manager home');home.href='/';
        status.append(' '+owner.name+(c?' renamed. ':' registered. '),home);
        if(!c){
          if(owner.squad?.recruitment?.pending){location.assign('/recruit.html');return;}
          history.replaceState(null,'','#squad-'+owner.id);
          focusSection('squad-'+owner.id);
        }else status.scrollIntoView({block:'center'});
      }
    }
  });
}
function focusSection(id){
  const target=byId(id);
  if(!target)return;
  target.tabIndex=-1;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'start'});
}
function steps(index){
  const list=el('ol');
  list.className='setup-steps';
  list.setAttribute('aria-label','Club setup');
  for(const [i,title] of ['Name','Register','Squad'].entries()){
    const item=el('li',el('span',i<index?'✓':String(i+1)),title);
    if(i===index)item.setAttribute('aria-current','step');
    if(i<index)item.className='complete';
    list.append(item);
  }
  return list;
}
function alternative(h){
  const box=el('div');
  box.className='alternative';
  function show({suggestion:name,suggestedHandle:handle}){
    if(!name || !handle){
      box.replaceChildren(p('No alternative names available. Refresh the office to check again.'));
      return;
    }
    const more=button('Another suggestion',()=>run(async()=>{
      const next=await api('office');
      if(next.hold?.ticket!==h.ticket || next.epoch!==data.epoch){
        await refresh('Your application changed. Review the current status.');return;
      }
      show(next);
    }),true);
    const choose=button('Review name change',()=>{
      box.replaceChildren(el('small','Check before signing'),el('h3','Reserve '+name+' instead?'),
        p('This withdraws the review for '+h.name+' (@'+h.handle+') and reserves @'+handle+' for 10 minutes. You still need to sign separately to register.'),
        p('If this name is taken, your existing review stays open.'),
        button('Sign and replace reservation',()=>sign(null,'replaceReservation',{
          ticket:h.ticket,previousName:h.name,previousHandle:h.handle,expires:h.expires,name,handle})),
        button('Keep my review',()=>show({suggestion:name,suggestedHandle:handle}),true));
      box.querySelector('button').focus();
    });
    box.replaceChildren(el('small','Want to play sooner?'),el('h3',name),p('@'+handle),
      p('This suggestion passed the name check. You can rename your club later and keep the same squad.'),choose,more);
  }
  show(data);
  return box;
}
function naming(c){
  const h=data.hold;
  if(h){
    if(h.club!==(c?.id??''))return p('Finish your other reservation first.');
    const {name,handle,expires}=h;
    const box=el('div',el('h3',name+' · @'+handle),p((h.ticket?'Under review until ':'Reserved until ')+date(expires)));
    box.append(p(h.ticket?(c?'Your rename needs a review. Check your inbox or release the name.':
      'Your club is not registered yet. To keep this name, wait for a decision in your inbox. If approved, you have 10 minutes to register.'):
      c?'Confirm to update this club. Your squad and club ID stay the same.':'Your club is not registered yet. Sign once more before the reservation expires.'));
    if(!c && h.ticket)box.append(alternative(h));
    if(!h.ticket)box.append(c?button('Confirm rename',()=>sign(c,'confirm',{name,handle,expires})):
      editor(h,identity=>sign(null,'foundClub',{name,handle,expires,identity})));
    box.append(button('Release name',()=>sign(c,'release',{handle,expires}),true));
    return box;
  }
  const name=field('Club name','name',c?.name??data.suggestion??'');
  const handle=field('Handle (optional)','handle','',true);
  const box=el('div',p('Use a suggestion or enter a name. Leave the handle blank to derive it from the name. A reservation lasts 10 minutes after approval.'),
    form('Reserve name',params=>sign(c,'reserve',params),name,handle));
  box.append(button('Suggest another name',()=>run(async()=>{
    const next=await api('office');
    name.querySelector('input').value=next.suggestion??'';
    handle.querySelector('input').value='';
  }),true));
  for(const t of data.appeals.filter(t=>t.club===(c?.id??''))){
    box.append(details('Appeal @'+t.handle,form('Submit appeal',params=>sign(c,'appeal',{...params,ticket:t.ticket}),field('Supporting evidence','evidence'))));
  }
  return box;
}
function directory(){
  const list=byId('list');
  list.replaceChildren();
  const q=search.value.trim().toLowerCase();
  if(!q){
    const followed=data.clubs.filter(c=>c.community?.following);
    const picks=features(data.clubs);
    function shortcut(title,c){
      const a=Object.assign(el('a',c.name),{href:'/stadium.html#'+c.id});
      const card=el('article',el('small',title),el('div',a),p(c.ground.name+' · Prestige '+c.community.prestige+'/100'));
      if(c.community.landmark)card.append(el('strong','★ Landmark visitor'));
      else if(c.ground.id && c.community.prestige>=50)card.append(p('★ Landmark stamp available'));
      if(c.community.lastCrowd!=null)card.append(p('Last home crowd · '+c.community.lastCrowd.toLocaleString('en-GB')));
      list.append(card);
    }
    for(const c of followed)shortcut('Following · '+visitorBadge(c.community.stamps),c);
    picks.forEach((c,i)=>shortcut(i?'Discover a quieter ground':'Featured ground',c));
    if(picks.length || followed.length)list.append(el('h3','All clubs'));
  }
  for(const c of data.clubs){
    if(!matchesClub(c,q))continue;
    const link=el('a',c.name);
    link.href='#profile-'+c.id;
    const row=el('article',link,p('@'+c.handle+' · '+c.role));
    if(c.identity)row.prepend(customCrest(c.identity));
    if(c.aliases.length)row.append(p('Previously '+c.aliases.map(a=>a.name+' @'+a.handle).join(', ')));
    if(c.role!=='owner')row.append(details('Report this name',form('Submit report',params=>sign(c,'report',params),field('Evidence for the reviewer','evidence'))));
    list.append(row);
  }
  if(!list.childElementCount)list.append(p(q?'No matching clubs.':'No clubs registered yet.'));
}
function walletPanel({wallet:w,launch}){
  const bb=n=>n.toLocaleString('en-GB')+' test BB';
  const pane=el('div',el('small','Club wallet'),el('h3',bb(w.unrestricted)+' received'),
    p('Funded rewards only. Practice matches pay no BB.'),
    p('Reserved '+bb(w.reserved)+' / Earned and unpaid '+bb(w.accrued)),
    p('Restricted payments to providers '+bb(w.restricted)));
  pane.className='treasury';
  const history=details('Payment receipts');
  if(!w.receipts.length)history.append(p('No settled test BB payments yet.'));
  for(const r of w.receipts)history.append(el('article',el('strong',bb(r.amount)+' / '+r.purpose),
    p('Source / '+r.source),p('Reference / '+r.reference),p('Finalized transaction / '+r.signature)));
  pane.append(history,details('What carries over?',p('Your club identity and sporting history carry over. Test BB cannot convert to live BB.'),
    p(launch.matches.length+' fixtures / '+launch.convertedBB+' live BB from testing. Any grant needs a separate funded allocation.')));
  return pane;
}
function panel(c){
  const owner=c.role==='owner';
  const box=el('section',el('small',c.role+' · @'+c.handle),el('h2',c.name));
  box.id='club-'+c.id;
  if(c.ground)box.append(el('p',groundLink(c)));
  if(c.facilities)box.append(el('p',Object.assign(el('a','Coaching and youth facilities'),{href:'/facilities.html#'+c.id})));
  box.append(Object.assign(el('a','View club profile'),{href:'#profile-'+c.id}));
  if(owner && !c.frozen){
    const design=details(c.identity?'Edit club identity':'Design crest and kits');
    design.ontoggle=()=>{
      if(design.open && design.childElementCount===1)
        design.append(editor(c,identity=>sign(c,'styleClub',{identity})));
    };
    box.append(design);
  }
  if(c.invited)box.append(button('Accept '+c.invited+' role',()=>sign(c,'join',{role:c.invited})));
  if(c.pending){
    const t=c.pending;
    box.append(el('h3',t.recovery?'Recovery requested':'Handover proposed'),p('New owner · '+t.wallet),
      p('Can accept from '+date(t.due)+'. Acceptance ends all appointments and requires a fresh sign-in.'));
    if(owner)box.append(button(t.recovery?'Challenge and remove guardian':'Cancel handover',()=>sign(c,'challenge')));
    if(t.target){
      box.append(p('Club free-agent slots remaining over seven days · '+t.slots+' of 2. Group limits also apply.'));
      if(t.due>data.now)box.append(p('Refresh after the deadline to accept.'));
      else box.append(button('Accept ownership',()=>sign(c,'accept')));
    }
  }
  if(c.frozen)box.append(p('Changes to appointments and names are paused.'));
  const season=data.league && leaguePanel(c,data,{el,p,details,date});
  if(season)box.append(season);
  if(c.squad && !c.frozen){
    const squad=squadPanel(c,data.now,{el,p,button,details,date,sign});
    squad.id='squad-'+c.id;
    if(c.squad.active){
      const nav=el('nav');
      clubNavigation(nav,c);
      squad.prepend(nav);
    }
    else if(owner){
      const progress=el('div',steps(2),el('strong',c.name+' is registered'),
        p(c.squad.recruitment?'Recruit your 18 players to open the league.':'Your permanent club ID is saved. Choose the free squad to open your role planner, market and matches.'));
      progress.className='club-progress';
      squad.prepend(progress);
    }
    box.append(squad);
  }
  if(owner && !c.frozen)box.append(founderPanel(c,data.founderStats,{el,p,button,details,date,sign}));
  if(c.matches && !c.squad?.recruitment?.pending){
    const wallet=walletPanel(c);
    wallet.id='wallet-'+c.id;box.append(wallet);
    if(c.cash){
      const cash=cashPanel(c);cash.id='cash-'+c.id;box.append(cash);
    }
    box.append(p('Coach recommendation · '+(c.focus??'None yet')),p((c.squad.active?'New friendlies use your eligible first team.':'Preview your free squad in a friendly before activation.')+
      ' Friendlies award no BB or progress. The line-up pool is fixed when you create the fixture.'));
    if(!c.frozen)box.append(button('Play club friendly',()=>run(async()=>{
      const {id}=await api('fixtures',{clubId:c.id,opponent:'computer'});
      location.assign('/?fixture='+encodeURIComponent(id)+'&club=1');
    })));
    c.matches.forEach((m,i)=>{
      const a=el('a','Friendly '+(c.matches.length-i)+' · '+(m.finished?'Result':'Resume'));
      a.href=friendlyPath(m);
      box.append(el('p',a,' · '+(m.opponent??'Eastport Rovers')+' · '+friendlyStatus(m)));
    });
  }
  if(!c.frozen && (owner||c.role==='coach')){
    const select=el('select',...['Defending','Passing','Finishing'].map(t=>el('option',t)));
    select.name='focus';if(c.focus)select.value=c.focus;
    box.append(details('Coaching',form('Send recommendation',params=>sign(c,'recommend',params),el('label','Training focus',select))));
  }
  if(owner && !c.frozen){
    if(c.coachMarket)box.append(coachExchange(c,terms=>sign(c,'coachMarket',terms)));
    const roles=details('Staff and recovery',p('Use separate wallets. A guardian can propose a new owner after a lost key. You have at least 72 hours to challenge.'));
    for(const role of ['manager','coach','guardian']){
      roles.append(p('Current '+role+' · '+(c[role]??'Vacant')),form('Invite '+role,params=>sign(c,'appoint',{role,...params}),field('New '+role+' public address','wallet')));
      if(c.invites?.[role])roles.append(p('Invited '+c.invites[role]));
      if(c[role]||c.invites?.[role])roles.append(button('Remove '+role+' and clear invitation',()=>sign(c,'appoint',{role,wallet:''}),true));
    }
    const rename=details('Rename club',naming(c));
    rename.id='rename-'+c.id;
    rename.open=data.hold?.club===c.id || location.hash==='#'+rename.id;
    box.append(roles,rename,details('Transfer ownership',p('Appointments end when the new owner accepts. An outstanding founder offer is skipped and counts if funded play has started.'),
      form('Propose handover',params=>sign(c,'handover',params),field('New owner public address','wallet'))));
  }
  if(c.role==='guardian' && !c.pending?.recovery)box.append(p('Recovery cancels any handover and pauses club changes for at least 72 hours.'),
    form('Start recovery',params=>sign(c,'recover',params),field('Replacement public address','wallet')));
  box.append(details('Club identity',p('Permanent ID · '+c.id),p('Metadata digest · '+c.metadata)));
  return box;
}
async function refresh(message=''){
  data=await api('office');
  workspace.replaceChildren();
  for(const c of data.clubs)if(c.role!=='spectator'||c.pending?.target||c.invited)workspace.append(panel(c));
  if(!data.league){
    workspace.append(el('section',el('h2','League season'),p('Waiting for the inaugural draw. Once 80 places are confirmed, your group, fixtures and deadlines will appear here.')));
  }else if(!workspace.querySelector('.season')){
    const pick=el('select'),target=el('div');
    const names=new Map(data.clubs.map(c=>[c.id,c.name]));
    for(const id of data.league.draw.flat()){
      const option=el('option',names.get(id)??id);option.value=id;pick.append(option);
    }
    pick.onchange=()=>target.replaceChildren(leaguePanel({id:pick.value},data,{el,p,details,date}));
    pick.onchange();
    workspace.append(el('section',el('h2','League season'),el('label','Follow a club',pick),target));
  }
  if(!data.clubs.some(c=>c.role==='owner')){
    const start=el('section',steps(data.hold && !data.hold.ticket?1:0),
      el('h2',data.hold?.ticket?'Name under review':data.hold?'Finish registration':'Found your club'),naming(null));
    start.id='registration';workspace.prepend(start);
  }
  const alerts=byId('alerts');
  alerts.replaceChildren(...data.notices.map(n=>el('article',el('small',date(n.at)),p(n.body))));
  if(!data.notices.length)alerts.append(p('No new notices.'));
  alerts.append(button('Refresh office',()=>run(()=>refresh()),true));
  directory();status.textContent=message;
  displayProfile();
  if(!message && location.hash){
    const target=byId(location.hash.slice(1).split('&')[0]);
    if(target && workspace.parentElement.contains(target)){
      if(target.tagName==='DETAILS')target.open=true;
      target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start'});
    }
  }
}
function groundLink(c){
  const label=c.ground.name+' · '+c.ground.capacity.toLocaleString('en-GB')+' seats';
  return Object.assign(el('a',(c.role==='owner'?'Manage stadium · ':'Visit stadium · ')+label),
    {href:'/stadium.html#'+c.id});
}
function displayProfile(){
  byId('club-profile')?.remove();
  if(!location.hash.startsWith('#profile-')||!data)return;
  const c=data.clubs.find(item=>'#profile-'+item.id===location.hash);
  const section=el('section',el('h2','Club profile'));
  section.id='club-profile';
  section.append(c?profile(c):p('Club unavailable.'));
  if(c?.ground)section.append(el('p',groundLink(c)));
  if(c && !['owner','manager'].includes(c.role)){
    for(const mine of data.clubs.filter(item=>item.squad?.active && !item.frozen)){
      const existing=mine.friendlies.some(f=>f.opponent===c.id);
      const link=el('a',existing?'Review invitations for '+mine.name:'Arrange a friendly as '+mine.name);
      link.href=matchesPath(mine.id)+'&rival='+encodeURIComponent(c.id);
      section.append(el('p',link));
    }
  }
  section.append(Object.assign(el('a','Close profile'),{href:'#search'}));
  workspace.prepend(section);
  focusSection(section.id);
}
addEventListener('hashchange',displayProfile);
search.oninput=()=>{if(data)directory();};
run(()=>refresh());
addEventListener('pageshow',e=>{if(e.persisted)run(()=>refresh());});
addEventListener('hashchange',()=>{if(location.hash.startsWith('#recruit-'))run(()=>refresh());});

function cashPanel(c){
  const f=c.cash,bb=n=>n.toLocaleString('en-GB')+' test BB';
  const box=el('section',el('h3','Owner withdrawals'));
  if(f.balance!==undefined){
    box.append(p('Club vault '+bb(f.balance)+' · Wages held '+bb(f.reserved)+' · Other commitments '+bb(f.committed)),
      p('Restricted grants and external escrows are separate.'));
    if(!f.reason && !f.pending)box.append(el('strong','Available to withdraw '+bb(f.available)));
  }
  if(f.arrears)box.append(p('Unpaid wages '+bb(f.arrears)+'. Incoming transfers and withdrawals are blocked.'));
  if(f.pending)box.append(p('Withdrawal awaiting settlement. Refresh to check the receipt.'));
  else if(f.reason)box.append(p(f.reason));
  else if(f.available){
    const input=el('input'),review=el('div');
    input.type='number';input.min='1';input.step='1';input.max=String(f.available);
    input.oninput=()=>review.replaceChildren();
    const prepare=()=>run(async()=>{
      const amount=Number(input.value),id=c.id;
      if(!Number.isSafeInteger(amount) || amount<1 || amount>f.available)throw Error('Enter an available whole BB amount.');
      const q=await api('office/withdrawal',{id,amount});
      if(Number(input.value)!==amount)return;
      review.replaceChildren(p('Send '+bb(amount)+' to your registered wallet '+q.owner),
        p('Vault after payment '+bb(q.after)+' · Still available '+bb(f.available-amount)),
        p('Approval expires '+date(q.expires*1000)),
        button('Sign withdrawal in Solflare',()=>run(async()=>{
          const wallet=await connectLoanWallet();
          if(wallet.address!==q.owner || Number(input.value)!==amount || Date.now()>=q.expires*1000)
            throw Error('Check your account and review again.');
          const tx=solanaWeb3.Transaction.from(Uint8Array.from(atob(q.wire),s=>s.charCodeAt(0)));
          const signed=await wallet.payment(tx);
          await api('office/withdrawal',{id,amount,signed:btoa(String.fromCharCode(...signed.serialize({requireAllSignatures:false})))});
          await refresh('Owner approval received. Awaiting finalized payment.');
        })));
    });
    box.append(el('label','Withdraw test BB',input),button('Review withdrawal',prepare),review);
  }
  if(f.receipts.length)box.append(details('Withdrawal receipts',...f.receipts.map(r=>el('article',
    el('strong',bb(r.amount)+' paid'),p('Vault after '+bb(r.after)),p('Finalized '+r.signature)))));
  return box;
}
