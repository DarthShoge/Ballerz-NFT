import {matchesPath} from './squad-links.js';
import {fanPanel,operations} from './ground-day.js';
import {signClubAction,Unconfirmed} from './club-workspace.js';
import {preference} from './manager-context.js';
import {groundArt} from './ground-art.js';
import {durations,hourMs,stands,tiers,estimate,groundOrder,sidePrice,sectionsFor} from './ground-rules.js';

const $=id=>document.getElementById(id);
const fmt=n=>n.toLocaleString('en-GB');
const bb=n=>fmt(n)+' test BB';
const label=g=>g.name+' · '+fmt(g.capacity)+' seats';
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const options=tiers.map((t,i)=>new Option(i?t.name+' · '+fmt(t.seats)+' seats':'Custom',i));
let busy=false,dirty=false;
const duration=h=>h<24?h+'h':Math.floor(h/24)+'d'+(h%24?' '+h%24+'h':'');
const local=ms=>new Date(ms).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function projects(c,now){
  if(!c.works)return;
  const panel=$('projects'),{levels,works,name,active}=c.works;
  panel.hidden=false;
  panel.append(el('h3',name+' · Works in progress'));
  const rows=[];
  for(const [i,w] of works.entries()){
    if(!w)continue;
    const row=el('article',''),left=el('b',''),bar=document.createElement('progress');
    bar.max=w.opens-w.start;
    bar.setAttribute('aria-label',stands[i]+' construction');
    row.append(el('span',stands[i]+' · '+fmt(tiers[levels[i]].seats/4)+' seats'),left,bar,el('small','Opens '+local(w.opens)+' local time'));
    panel.append(row);rows.push({w,bar,left});
  }
  panel.append(el('p',active?'Closed stands cannot sell tickets. Locked fixtures keep their original crowd.':'Municipal use will continue until you switch back.'));
  function tick(){
    let ready=false;
    for(const {w,bar,left} of rows){
      const remaining=w.opens-now();
      bar.value=bar.max-remaining;
      left.textContent=remaining<=0?'Ready':remaining<hourMs?Math.ceil(remaining/60000)+' min':duration(Math.ceil(remaining/hourMs));
      if(remaining<=0)ready=true;
    }
    if(!ready){setTimeout(tick,Math.min(30000,Math.max(1000,Math.min(...rows.map(r=>r.w.opens))-now())));return;}
    if(!busy && !dirty && !$('review').open && $('builder').hidden &&
      (!c.matchday || $('operations').querySelector('select')?.value===c.matchday.policy)){location.reload();return;}
    const refresh=el('button','Refresh completed stands');refresh.className='secondary';
    refresh.onclick=()=>location.reload();
    panel.append(el('p','Refresh to update capacity. Unsaved plans will be cleared.'),refresh);
  }
  tick();
}

let turn=0;
function draw(g,mode,selected=-1,choose=null){
  function render(){
    $('art').replaceChildren(groundArt(g,turn,selected,choose));
  }
  $('left').onclick=()=>{turn=(turn+3)%4;render();};
  $('right').onclick=()=>{turn=(turn+1)%4;render();};
  render();
  $('mode').textContent=mode;
  $('name').textContent=g.name;
  $('capacity').textContent=fmt(g.capacity)+' seats · '+(g.municipal?'Free access':
    g.levels.filter(Boolean).length+' of 4 stands');
}
function review(data,c,action,params,lines){
  if(busy)return;
  $('terms').replaceChildren(...lines.map(line=>el('p',line)));
  $('cancel').onclick=()=>$('review').close();
  $('approve').onclick=async()=>{
    if(busy)return;
    busy=true;
    $('review').close();
    $('content').inert=true;
    $('status').textContent='Review the ground change in Solflare.';
    $('status').scrollIntoView({block:'center'});
    try{
      await signClubAction(data,c,action,params);
      location.reload();
    }catch(e){
      $('status').textContent=e.message;
      if(e instanceof Unconfirmed){
        const retry=el('button','Reload stadium');
        retry.className='secondary';retry.onclick=()=>location.reload();
        $('status').append(' ',retry);
      }else{
        $('content').inert=false;busy=false;
      }
    }
  };
  $('review').showModal();
}
function builder(data,c,now){
  const s=c.construction;
  $('builder').hidden=false;
  $('balance').textContent=bb(s.remaining)+' available for construction';
  if(s.id){
    $('switch').hidden=false;
    $('switch').textContent=s.active?'Use municipal ground':'Return to '+s.name;
    $('switch').onclick=()=>review(data,c,'chooseGround',
      {venue:s.id,version:String(s.version),use:s.active?'municipal':'owned'},
      [$('switch').textContent+' for new home fixtures.','Your built stands stay available. No payment or refund.']);
  }
  $('ledger').hidden=!s.receipts.length;
  for(const r of s.receipts){
    $('receipts').append(el('p',new Date(r.at).toLocaleDateString('en-GB')+' · '+bb(r.build)+' construction · '+bb(r.reserve)+' upkeep reserved'));
  }
  $('preset').append(...options);
  options.forEach((o,i)=>{o.disabled=i>0 && s.levels.some((v,j)=>v>i || (s.works[j] && v!==i));});
  const original=sectionsFor(s);
  let sections=sectionsFor(s),selected=0;
  const ends=stands.map((side,i)=>{
    const b=el('button',side);b.onclick=()=>choose(i);$('ends').append(b);return b;
  });
  const selectors=stands.map((side,i)=>{
    const select=document.createElement('select');
    select.setAttribute('aria-label',side+' stand');
    select.disabled=!!s.works[i];
    tiers.forEach((t,j)=>{
      const price=sidePrice(i,j)-sidePrice(i,s.levels[i]);
      const option=new Option(t.name+(j?' · '+fmt(t.seats/4)+' seats':'')+(price>0?' · '+fmt(price)+' BB':''),j);
      option.disabled=j<s.levels[i];select.add(option);
    });
    $('stands').append(select);
    select.onchange=preview;
    return select;
  });
  function choose(i){
    selected=i;
    for(const input of $('detail').querySelectorAll('input,#roof,#decks,button'))input.disabled=!!s.works[i];
    $('colour').value=sections[i].colour;
    $('roof').value=sections[i].roof;
    $('decks').value=sections[i].decks;
    $('stand-name').value=sections[i].name;
    selectors.forEach((sel,j)=>{sel.hidden=i!==j;});
    preview();
  }
  function preview(){
    const levels=selectors.map(select=>Number(select.value));
    const plan={levels,name:$('title').value.trim(),colour:s.colour,roof:s.roof,sections:structuredClone(sections)};
    const hours=durations(s,plan);
    const costs=levels.map((level,i)=>sidePrice(i,level)-sidePrice(i,s.levels[i]));
    ends.forEach((b,i)=>{
      b.setAttribute('aria-pressed',String(i===selected));
      b.replaceChildren(el('b',stands[i]),el('span',levels[i]?fmt(tiers[levels[i]].seats/4)+' seats':'Open end'),
        el('small',s.works[i]?'Opens '+local(s.works[i].opens):costs[i]?'+'+fmt(costs[i])+' BB':levels[i]?'Built':'From '+fmt(sidePrice(i,1))+' BB'));
    });
    $('side').textContent=stands[selected]+' stand · '+fmt(tiers[levels[selected]].seats/4)+' seats';
    const reserve=(tiers[levels[selected]].upkeep-tiers[s.levels[selected]].upkeep)/4;
    $('side-price').textContent=s.works[selected]?'Under construction until '+local(s.works[selected].opens):
      fmt(costs[selected])+' BB build · '+fmt(reserve)+' BB extra reserve · '+(hours[selected]?duration(hours[selected]):'No closure');
    const q=estimate(s.levels,levels);
    q.remaining=s.remaining-q.due;
    const changed=q.due || plan.name!==s.name || JSON.stringify(sections)!==JSON.stringify(original);
    dirty=!!changed;
    const available=levels.reduce((sum,v,i)=>sum+(s.works[i]||hours[i]?0:tiers[v].seats/4),0);
    const impact=s.id&&!s.active?'You will stay at the municipal ground.':
      c.matchday.condition<20?'Municipal ground until repairs.':available?fmt(available)+' seats before condition limits during works.':'Municipal ground until the first stand opens.';
    const timeline=$('timeline');
    timeline.replaceChildren();
    if(hours.some(Boolean)){
      timeline.append(el('strong','New works · '+duration(Math.max(...hours))+(hours.filter(Boolean).length>1?' in parallel':'')),el('p',impact));
      hours.forEach((h,i)=>{if(h)timeline.append(el('p',stands[i]+' · '+duration(h)+' · Opens around '+local(now()+h*hourMs)));});
    }
    $('preset').value=levels.every(i=>i===levels[0])?levels[0]:0;
    draw({...plan,capacity:q.capacity},q.capacity?'Design preview':'Select an open end',selected,i=>{
      choose(i);
      selectors[i].focus({preventScroll:true});
      if(innerWidth<=860)$('detail').scrollIntoView({block:'center'});
    });
    $('estimate').textContent=fmt(q.capacity)+' planned seats · '+bb(q.upkeep)+' seasonal upkeep';
    $('quote').replaceChildren();
    for(const [key,value] of [['Construction',q.build],['First-season reserve',q.reserve],['Remaining after approval',q.remaining]]){
      const row=el('div',key);row.append(el('strong',bb(value)));$('quote').append(row);
    }
    const reason=!q.capacity?'Start with any one stand or choose a preset.':
      sections.some(section=>section.name.length<3)?'Each stand needs a name of at least three characters.':
      q.remaining<0?'Over budget by '+bb(-q.remaining)+'. Reduce the planned expansion.':
      plan.name.length<3?'Enter a ground name of at least three characters.':
      !changed?'Select an upgrade or change the design.':'';
    $('reason').textContent=reason;
    $('build').disabled=!!reason;
    $('build').textContent=q.due?'Review build · '+bb(q.due):'Review design';
    $('build').onclick=()=>review(data,c,'buildStands',groundOrder(s,plan),[
      'Finished ground · '+label({...plan,capacity:q.capacity}),
      ...(hours.some(Boolean)?[impact,'Starts on approval. Stands are closed during construction.']:[]),
      ...(q.capacity<2500?['This has fewer seats than the free municipal ground. You can switch back after building.']:[]),
      ...sections.map((section,i)=>stands[i]+' · '+section.name+' · '+fmt(tiers[levels[i]].seats/4)+' seats · '+
        section.decks+' deck(s) · '+section.roof+' · '+section.colour+' · '+bb(costs[i])+(hours[i]?' · '+duration(hours[i])+' closure':'')),
      'Build '+bb(q.build)+' and reserve '+bb(q.reserve)+' for first-season upkeep. Remaining '+bb(q.remaining)+'.',
      'Built stands cannot be removed. No token transfer or automatic renewal.'
    ]);
  }
  function reset(){
    $('title').value=s.name;
    sections=sectionsFor(s);
    selectors.forEach((select,i)=>{select.value=s.levels[i];});
    choose(0);
  }
  $('preset').onchange=()=>{
    if(Number($('preset').value))selectors.forEach(select=>{select.value=$('preset').value;});
    preview();
  };
  $('title').oninput=preview;
  for(const id of ['colour','roof','stand-name','decks'])$(id).oninput=()=>{
    const section=sections[selected];
    section.name=$('stand-name').value.trim();
    section.colour=$('colour').value;
    section.roof=$('roof').value;
    section.decks=Number($('decks').value);
    preview();
  };
  $('undo-side').onclick=()=>{
    sections[selected]={...original[selected]};
    selectors[selected].value=s.levels[selected];
    choose(selected);
  };
  $('reset').onclick=reset;
  reset();
}
async function open(){
  const reply=await fetch('/api/office',{cache:'no-store'});
  if(!reply.ok)throw Error('Sign in again to view this ground.');
  const data=await reply.json();
  if(data.wallet!==document.body.dataset.wallet)throw Error('Wallet changed. Reload the page.');
  const id=location.hash.slice(1);
  const c=data.clubs.find(club=>id?club.id===id:club.role==='owner');
  if(!c?.ground)throw Error('Choose a registered club in Club office.');
  $('sites').href='/facilities.html#'+c.id;
  $('profile').href=$('club').href='/club.html#profile-'+c.id;
  $('profile').textContent=c.name+' · Club profile';
  $('home').textContent=label(c.ground);
  if(c.ground.sections){
    const list=document.createElement('ul');
    c.ground.sections.forEach((part,i)=>{
      if(c.ground.levels[i])list.append(el('li',stands[i]+' · '+part.name+' · '+fmt(tiers[c.ground.levels[i]].seats/4)+' seats'));
    });
    $('home').after(list);
  }
  $('status').textContent='';
  const homeView=!c.ground.municipal && c.works?{...c.ground,works:c.works}:c.ground;
  draw(homeView,'Home ground');
  const approve=(...args)=>review(data,c,...args);
  fanPanel(c,approve);
  const start=performance.now(),now=()=>data.now+(performance.now()-start);
  projects(c,now);
  if(c.role==='owner' && !c.frozen){
    builder(data,c,now);
    operations(c,approve);
    $('ground-nav').hidden=false;
    function tab(build){
      $('builder').hidden=!build;
      $('operations').hidden=build;
      $('build-tab').setAttribute('aria-pressed',String(build));
      $('match-tab').setAttribute('aria-pressed',String(!build));
      if(!build)draw(homeView,'Home ground');
      else $('title').oninput();
    }
    $('build-tab').onclick=()=>tab(true);
    $('match-tab').onclick=()=>tab(false);
    tab(!c.construction.id && !c.matchday.history.length);
  }
  else{
    $('visitor').hidden=false;
    if(c.community.canVisit){
      for(const mine of data.clubs.filter(x=>x.squad?.active && !x.frozen)){
        const link=el('a',mine.friendlies.some(f=>f.opponent===c.id)?'Review invitations':'Arrange a friendly as '+mine.name);
        link.className='secondary';link.href=matchesPath(mine.id)+'&rival='+encodeURIComponent(c.id);
        $('visitor').append(' ',link);
      }
    }
    $('visit').textContent=c.frozen?'Construction is paused during an ownership change.':'Home of '+c.name+'. Visit the club to arrange a friendly.';
  }
  $('training').onclick=()=>preference(data.wallet).set(c.id);
  $('academy').href='/club.html#squad-'+c.id;
  document.querySelector('.facilities').hidden=!c.squad?.active;
  $('content').hidden=false;
}
addEventListener('hashchange',()=>location.reload());
addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
open().catch(e=>{$('status').textContent=e.message;});
