import {showMarket} from './staff-market.js';
import {specialists,eligible,drills,skillFor,scoutHours,scoutCapacity,reviewHours} from './development-rules.js';
import {facilities,goals,buildTerms} from './facility-rules.js';
import {signClubAction,Unconfirmed} from './club-workspace.js';
import {trainingPath} from './squad-links.js';

const $=id=>document.getElementById(id);
const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const amount=n=>n.toLocaleString('en-GB');
const duration=h=>h%24?h+'h':h/24+'d';
const label=p=>p.position+' · '+p.name;
const button=(name,onclick)=>Object.assign(el('button',name,'secondary'),{type:'button',onclick});

const when=at=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
function train(c,player,goal){
  return Object.assign(el('a','Train'),{href:trainingPath(c.id,player.trainingId)+'&focus='+skillFor(goal)});
}

function clinic(c,review){
  const {level,revision,plans}=c.facilities.coaching;
  const box=el('section'),select=el('select'),members=el('div','','members'),brief=el('p');
  select.setAttribute('aria-label','Choose specialist');
  const hires=c.facilities.staff.contracts.filter(p=>p.kind==='coaching');
  const coaches=[...hires.flatMap(p=>p.skills.map(goal=>({...p,goal}))),...specialists.slice(0,level)];
  for(const coach of coaches)select.add(new Option(coach.contract?coach.name+' · '+coach.goal:coach.name));
  const assign=button('Prepare clinic'),summary=el('p');
  select.onchange=()=>{
    const coach=coaches[select.selectedIndex];
    brief.textContent=coach.goal+' · '+drills[coach.goal];
    const players=c.squad.players.filter(p=>eligible(p,coach));
    members.replaceChildren();
    const checks=players.map(player=>{
      const input=Object.assign(el('input'),{type:'checkbox',value:player.id});
      const title=el('label');
      title.append(input,label(player));
      members.append(title);
      return input;
    });
    function update(){
      const group=players.filter((p,i)=>checks[i].checked);
      const ids=group.map(x=>x.id);
      const used=plans.filter(p=>!ids.includes(p.player)).length+group.length;
      const limit=facilities.coaching[level].slots;
      summary.textContent=group.length+' / 6 selected · '+used+' / '+limit+' plans after clinic';
      assign.disabled=!group.length || group.length>6 || used>limit;
      assign.onclick=()=>review(coach.contract?'staffClinic':'specialistClinic',{
        ...(coach.contract && {contract:coach.contract,goal:coach.goal}),coach:coach.name,players:ids.join(','),revision,version:c.squad.version},
        coach.name+' · '+coach.goal,group.map(p=>p.name).join(', '),
        'Replace the selected players’ plans. Book each session separately in weekly training.');
    }
    members.onchange=update;
    update();
  };
  select.onchange();
  box.append(el('h3','Specialist clinics'),select,brief,members,summary,assign);
  return box;
}

function scouting(c,review){
  const {level,observations,graduates,plans,revision}=c.facilities.youth;
  const {academy,players,version}=c.squad;
  const box=el('section'),capacity=scoutCapacity[level],busy=observations.filter(x=>!x.report).length;
  box.append(el('h3','Academy scouting · '+busy+' / '+capacity+' busy'),
    el('p','Club reports take '+scoutHours+'h. Hired scouts work faster in their specialist positions, one reserve at a time. Refresh after the deadline.'));
  const unscouted=academy.filter(p=>!observations.some(x=>x.player===p.id));
  if(!c.frozen && unscouted.length && busy<capacity){
    const select=el('select');
    select.setAttribute('aria-label','Reserve to scout');
    for(const p of unscouted)select.add(new Option(label(p),p.id));
    const scouts=c.facilities.staff.contracts.filter(x=>x.kind==='youth');
    const agent=el('select');
    agent.setAttribute('aria-label','Assigned scout');
    select.onchange=()=>{
      const player=unscouted.find(p=>p.id===select.value);
      agent.replaceChildren(new Option('Club scout · '+scoutHours+'h',''));
      for(const scout of scouts.filter(s=>s.positions.includes(player.position))){
        const busy=observations.some(x=>x.contract===scout.contract && !x.report);
        agent.add(Object.assign(new Option(scout.name+' · '+(busy?'Busy':scout.hours+'h'),scout.contract),{disabled:busy}));
      }
    };
    select.onchange();
    box.append(select,agent,button('Scout reserve',()=>{
      const scout=scouts.find(s=>s.contract===agent.value),hours=scout?.hours??scoutHours;
      review(scout?'staffScout':'academyScout',{version,player:select.value,hours:String(hours),
        ...(scout && {contract:scout.contract,scout:scout.name})},
        'Scout reserve',label(unscouted.find(p=>p.id===select.value)),
        (scout?.name??'Club scout')+' uses one scouting slot for '+hours+'h. The report stays private.');
    }));
  }
  for(const {player,opens,report,scout} of observations){
    const prospect=academy.find(p=>p.id===player),row=el('details');
    row.append(el('summary',label(prospect)+' · '+(report?report.goal:'Due '+when(opens))));
    if(scout)row.append(el('p','Scout · '+scout));
    if(report){
      const {mentor,goal,depth,required}=report,senior=players.find(x=>x.id===mentor);
      row.append(el('p',report.formation+' · '+report.style+' · '+depth+' available for '+required+' starting '+
        prospect.position+(required===1?' place. ':' places. ')+
        (depth<=required?'Prioritise cover. ':'Competition for places. ')+drills[goal]));
      if(senior){
        row.append(el('p','Suggested mentor · '+label(senior)));
        const current=plans.find(x=>x.player===player);
        if(!c.frozen && (current || plans.length<facilities.youth[level].slots)){
          row.append(button('Use recommendation',()=>review('facilityPlan',{kind:'youth',player,mentor,goal,version,revision},
            'Confirm mentor pairing',prospect.name+' with '+senior.name+' · '+goal,
            'A new pairing or goal starts a '+reviewHours+'h review. Promotion stays available.')));
        }else if(!c.frozen)row.append(el('p','Free a mentor slot to use this report.'));
      }
    }
    box.append(row);
  }
  if(graduates.length)box.append(el('h3','Academy graduates'));
  for(const g of graduates){
    const p=players.find(x=>x.id===g.player),row=el('div','','line');
    row.append(el('span',p.name+' · '+g.goal+' · '+(g.reviewed?'Reviewed':'Promoted early')+
      (g.trained?' · First session complete':' · First session due')));
    if(!c.frozen && p.trainingId)row.append(train(c,p,g.goal));
    box.append(row);
  }
  return box;
}

function ladder(stages,current,kind){
  const details=el('details'),table=el('table');
  details.append(el('summary','All levels and build times'),table);
  const head=table.insertRow();
  for(const title of ['Level','Test BB','Time','Slots'])head.append(el('th',title));
  for(const step of stages){
    const row=table.insertRow();
    if(current===step.level)row.className='current';
    const title=row.insertCell();
    title.append(step.level+' · '+step.name);
    if(step.level)title.append(el('small',kind==='coaching'?specialists[step.level-1].name:scoutCapacity[step.level]+' scouting slots'));
    for(const value of [amount(step.cost),step.hours?duration(step.hours):'Open',step.slots])row.insertCell().textContent=value;
  }
  return details;
}

function planner(c,kind,review,now){
  const box=el('section'),squad=c.squad,youth=kind==='youth';
  const {plans,revision,level}=c.facilities[kind];
  const limit=facilities[kind][level].slots;
  const players=youth?squad.academy:squad.players;
  box.append(el('h3',(youth?'Mentor pairings':'Development plans')+' · '+plans.length+' / '+limit));
  const change=(player,goal='',mentor='')=>{
    const target=players.find(x=>x.id===player),senior=squad.players.find(x=>x.id===mentor);
    review('facilityPlan',{kind,player,goal,mentor,version:squad.version,revision},
      goal?'Save plan':'Remove plan',target.name+(goal?' · '+goal:'')+(senior?' with '+senior.name:''),
      youth && goal?'Changing the mentor or goal starts a fresh '+reviewHours+'h review. Promotion stays available.':
        'Only your owner and manager can view these plans. No training session or payment.');
  };
  for(const plan of plans){
    const player=players.find(x=>x.id===plan.player);
    const line=el('div','','line');
    line.append(el('span',player.name+' · '+plan.goal+(youth?' with '+squad.players.find(x=>x.id===plan.mentor).name:'')));
    if(plan.coach)line.append(el('small',plan.coach));
    if(!c.frozen){
      if(!youth && player.trainingId)line.append(train(c,player,plan.goal));
      line.append(button('Remove',()=>change(player.id)));
    }
    box.append(line,el('p',drills[plan.goal]));
    if(youth && !plan.reviewAt)box.append(el('p','Update this pairing to start a mentor review.'));
    if(youth && plan.reviewAt){
      if(now<plan.reviewAt)box.append(el('p','Mentor review due '+when(plan.reviewAt)));
      else{
        const count=squad.players.filter(p=>p.position===player.position && !p.unavailable).length;
        box.append(el('p','Review complete · '+count+' available at '+player.position+'. First senior focus · '+plan.goal));
        if(squad.sheet && !squad.sheet.result && now>=squad.sheet.deadline){
          box.append(el('p','Promotion reopens when the locked fixture finishes.'));
        }else if(c.role==='owner' && !c.frozen)box.append(button('Promote '+player.name,()=>review('squadPromote',
          {version:squad.version,player:player.id},'Promote to first team',label(player),
          'Move this reserve to the senior squad. Weekly training needs a separate booking.')));
      }
    }
  }
  if(c.frozen || !players.length)return box;
  const form=el('form');
  function field(name,options){
    const title=el('label',name),select=el('select');
    for(const p of options)select.add(new Option(label(p),p.id));
    title.append(select);
    form.append(title);
    return select;
  }
  const player=field(youth?'Academy player':'First-team player',players);
  const mentor=youth?field('Senior mentor',squad.players):null;
  const goal=field('Development focus',[]),save=el('button','Save plan','secondary');
  player.onchange=()=>{
    const existing=plans.find(x=>x.player===player.value);
    goal.replaceChildren(...goals(players.find(x=>x.id===player.value)).map(g=>new Option(g,g)));
    if(existing){
      goal.value=existing.goal;
      if(mentor)mentor.value=existing.mentor;
    }
    save.disabled=!existing && plans.length>=limit;
    save.textContent=existing?'Update plan':save.disabled?'Remove a plan to make space':'Save plan';
  };
  player.onchange();
  form.append(save);
  form.onsubmit=e=>{e.preventDefault();change(player.value,goal.value,mentor?.value);};
  box.append(form);
  if(youth)box.append(Object.assign(el('a','Review academy promotions'),{href:'/club.html#squad-'+c.id}));
  return box;
}

async function open(){
  const response=await fetch('/api/office',{cache:'no-store'});
  if(!response.ok)throw Error('Sign in to view club facilities.');
  const data=await response.json(),loaded=performance.now();
  if(data.wallet!==document.body.dataset.wallet)throw Error('Wallet changed. Reload this page.');
  const id=location.hash.slice(1);
  const c=data.clubs.find(x=>id?x.id===id:x.role==='owner');
  if(!c?.facilities)throw Error('Select a registered club in Club office.');
  const site=c.facilities,owner=c.role==='owner';
  $('profile').textContent=c.name;
  $('profile').href='/club.html#profile-'+c.id;
  $('ground').href='/stadium.html#'+c.id;
  if(owner)$('budget').textContent=amount(site.remaining)+' test BB · Facilities balance';
  $('status').textContent=c.frozen?'Approvals paused during ownership transfer.':
    c.squad && !c.squad.active?'Activate your free squad in Club office to start planning.':'';
  $('info').hidden=false;
  $('cancel').onclick=()=>$('review').close();
  function review(action,params,title,terms,note){
    $('heading').textContent=title;
    $('terms').textContent=c.name+' · '+terms;
    $('note').textContent=note;
    $('review').showModal();
    $('approve').onclick=async()=>{
      $('review').close();
      $('sites').inert=true;
      $('status').textContent='Waiting for your signature…';
      try{
        await signClubAction(data,c,action,params);
        location.reload();
      }catch(e){
        $('status').textContent=e.message;
        $('sites').inert=e instanceof Unconfirmed;
        $('status').scrollIntoView();
      }
    };
  }
  if(site.staff){
    const market=new URLSearchParams(location.search).has('staff');
    document.querySelector('.campus nav').append(' · ',Object.assign(el('a',market?'Club facilities':'Staff market'),
      {href:'/facilities.html'+(market?'':'?staff')+'#'+c.id}));
    if(market)return showMarket(c,review);
    const count=Object.values(site.people).filter(x=>x.request).length;
    if(count)$('status').append(' ',Object.assign(el('a','Staff requests · '+count),
      {href:'/facilities.html?staff&requests#'+c.id}));
  }
  for(const [kind,stages] of Object.entries(facilities)){
    const {level,work}=site[kind],stage=stages[level],next=stages[level+1];
    const name=kind==='youth'?'Youth academy':'Coaching';
    const article=el('article'),banner=el('div','','banner'),body=el('section');
    article.id=kind;
    banner.append(el('small',name+' · Level '+level+' / '+(stages.length-1)),el('h2',stage.name),
      el('span',stage.slots+(kind==='youth'?' mentor pairing':' development plan')+(stage.slots===1?'':'s')));
    article.append(banner,body);
    if(work){
      const bar=el('progress'),time=el('p');
      bar.max=work.opens-work.started;
      bar.setAttribute('aria-label',name+' build progress');
      body.append(el('h3','Building · '+next.name),bar,time);
      const date=new Date(work.opens).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
      function tick(){
        const left=work.opens-data.now-(performance.now()-loaded);
        bar.value=bar.max-Math.max(0,left);
        if(left<=0){
          time.replaceChildren(button('Refresh to open '+next.name,()=>location.reload()));
          return;
        }
        const mins=Math.ceil(left/60000);
        time.textContent=Math.floor(mins/60)+'h '+mins%60+'m left · Opens '+date;
        setTimeout(tick,Math.min(30000,left));
      }
      tick();
    }else if(next){
      const terms=amount(next.cost)+' test BB · '+duration(next.hours)+' · '+next.slots+' slots on completion';
      body.append(el('h3','Next · '+next.name),el('p',terms));
      if(owner && !c.frozen){
        const start=button('Upgrade '+kind,()=>review('facilityUpgrade',buildTerms(site,kind),
          name+' · Level '+next.level,next.name+' · '+terms,
          'Charged immediately from your facilities allowance. '+amount(site.remaining-next.cost)+' test BB will remain. No tokens move.'));
        start.className='primary';
        body.append(start);
      }
    }else body.append(el('h3','Fully upgraded'));
    body.append(ladder(stages,level,kind));
    const access=kind==='coaching'?specialists.slice(0,level).map(x=>x.name).join(', ')||'Manual coaching':
      scoutCapacity[level]+' concurrent scouting '+(level?'assignments':'assignment');
    body.prepend(el('p',access+(next?' · Next unlock · '+(kind==='coaching'?specialists[level].name:
      scoutCapacity[level+1]+' scouting slots'):'')));
    if(c.squad?.active){
      if(kind==='coaching' && level && !c.frozen)article.append(clinic(c,review));
      if(kind==='youth')article.append(scouting(c,review));
      article.append(planner(c,kind,review,data.now));
    }
    $('sites').append(article);
  }
}
addEventListener('hashchange',()=>location.reload());
addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
open().catch(e=>{$('status').textContent=e.message;});
