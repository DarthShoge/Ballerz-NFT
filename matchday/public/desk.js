import {withBar} from './rating-bar.js';
import {startFriendly} from './club-workspace.js';
import {staffPanel} from './assistant.js';
import {initial,el,link,group,icon,crest,markSeen,isRead} from './club-shell.js';
import {ordinal,rounds} from './desk-model.js';
import {squadPath,plannerPath} from './squad-links.js';
import {friendlyPath} from './club-calendar.js';
import {localTime} from './club-time.js';
import {visit,briefing} from './manager-brief.js';
import {clubForm,optionsFor} from './coast-form.js';
import {compareLines} from './selection-review.js';
import {seasonBook} from './season-book.js';
import {seasonUse} from './season-use.js';
import {stages,suggestedDay} from './manager-week.js';
import {wages,banLine} from './cover-budget.js';

const desk=document.getElementById('desk');
const bb=n=>n.toLocaleString('en-GB')+' BB';
let m,detailed=false;
try{detailed=localStorage.getItem('coast.detail')==='yes';}catch{/* Browser preference only. */}
function button(label,onclick,cls=''){
  return Object.assign(el('button',label,cls),{onclick,type:'button'});
}
function top(label,tools){
  const heading=el('h1',m.title);
  const date=m.clock.toLocaleDateString('en-GB',{weekday:'long'});
  const title=group('',el('small',label+'   /   '+date,'over'),heading);
  return group('desk-title',title,tools);
}
function section(title,action){
  const header=group('row',el('h2',title));
  if(action)header.append(action);
  return group('story',header);
}
function item(name,note,href,symbol){
  const a=link('',href,'entry');
  if(symbol)a.append(icon(symbol));
  a.append(group('copy',el('b',name),el('span',note)),icon('right'));
  return a;
}
function reports(full=false){
  const read=()=>{markSeen(m.news.map(n=>n.id));render();};
  const feed=section(full?'Inbox':'Squad news',full?button('Mark all read',read):link('All messages','/#inbox'));
  if(full)feed.append(el('p','Read marks stay in this browser. They never approve an action or dismiss a deadline.'));
  if(m.brief.friendly)feed.append(item(m.brief.friendly.label,'Match centre',m.brief.friendly.href,'Fixtures'));
  if(m.club?.form?.[0]?.kind==='friendly' && m.brief.result)
    feed.append(item(m.brief.result.label,'Last friendly · See who played',m.brief.result.href,'Result'));
  for(const n of m.news.slice(0,full?undefined:detailed?6:3)){
    const row=item(n.label,n.body,n.href,n.icon);
    if(full&&!isRead(n.id))row.querySelector('.copy').prepend(el('small','New','over'));
    row.onclick=()=>markSeen([n.id]);
    feed.append(row);
  }
  if(!m.news.length){
    feed.append(el('p','Your club updates will appear here.'));
    if(!full)feed.append(item(m.action,'Your next decision',m.href,'Desk'));
  }
  return feed;
}
function compare(event){
  const trigger=event.currentTarget;
  const dialog=el('dialog','','desk-pair');
  dialog.setAttribute('aria-labelledby','pair-title');
  const title=el('h2',m.rival.scouting.question);
  title.id='pair-title';
  const close=button('Close',()=>dialog.close());
  const pair=m.pair.map(x=>m.club.squad.players.find(p=>p.id===x.id));
  const table=el('table'),head=el('tr');
  head.append(el('th','Out of 100'),...pair.map(p=>el('th',p.name)));
  table.append(head);
  for(const [key,a,b] of [['Speciality',...pair.map(p=>p.profile)],...compareLines(pair,m.club.form.slice(0,5))]){
    const row=el('tr');
    row.append(el('th',key),withBar(el('td',a),a),withBar(el('td',b),b));table.append(row);
  }
  const actions=group('buttons');
  if(m.pair[0].starter && m.pair[1].starter===false){
    const hash='#'+new URLSearchParams({starter:pair[0].id,bench:pair[1].id});
    actions.append(button('Compare on team sheet',e=>openMatch(e,hash),'solid'));
  }
  actions.append(link('Review saved XI',plannerPath(m.club.id,pair[0].id)));
  dialog.append(group('row',el('small',m.tag,'over'),close),title,el('p',m.rival.scouting.tendency),table,
    el('p','Minutes and ratings cover the last five club reports. A dash means no appearance was recorded. You lock the XI separately.'),actions);
  dialog.onclose=()=>{dialog.remove();trigger.focus({preventScroll:true});};
  desk.append(dialog);dialog.showModal();
}
function lead(){
  const action=m.ready && m.action==='Pick team'?button(m.action,openMatch,'solid'):link(m.action,m.href,'solid');
  action.append(icon('next'));
  const controls=group('buttons',action);
  if(m.pair?.length===2 && !m.next.fixture)controls.append(button('Compare starters',compare));
  if(m.feature)controls.append(link('View '+m.feature.name,squadPath(m.club.id,m.feature.id)));
  if(m.ready)controls.append(link('View squad',squadPath(m.club.id)));
  if(m.ready){
    if(m.brief.friendly)controls.append(link('Resume friendly',m.brief.friendly.href));
    else controls.append(button('Practice friendly',async e=>{
      const b=e.currentTarget;
      b.disabled=true;
      try{await startFriendly(m.club.id);}
      catch{b.replaceWith(link('Check friendly status','/matches.html#club='+encodeURIComponent(m.club.id)));}
    }));
  }
  const art=el('figure','','ground');
  art.append(crest(),el('figcaption',m.club?m.title+' · Coast League':'Coast League · Season one'));
  const headline=group('headline',el('small',m.tag,'over'),el('h2',m.headline),el('p',m.summary),controls);
  const lead=group('lead',headline,art);
  if(m.pair?.length===2 && !m.next.fixture){
    const panel=section(m.rival.scouting.question,link('Tactics',plannerPath(m.club.id)));
    panel.classList.add('duel');
    panel.append(el('p',m.next.opponent+' · '+m.rival.scouting.tendency));
    const pair=group('duel-pair');
    for(const p of m.pair){
      const a=link('',squadPath(m.club.id,p.id),'candidate');
      a.append(el('small',p.profile+(p.starter===null?'':p.starter?' · Saved XI':' · Reserve'),'over'),el('b',p.name));
      for(const r of p.readings)a.append(group('row',el('span',r.name),withBar(el('strong',r.range??r.value),r.range)));
      pair.append(a);
    }
    panel.append(pair,el('small','Available options by combined skill · Out of 100'));
    lead.append(panel);
  }
  if(!m.ready){
    const steps=section('Your first week');
    steps.append(item(m.club?m.title+' registered':'Choose a club name','Club office · Confirm in Solflare','/club.html#registration','Desk'),
      item('Build your squad','18 signings · 1,000,000 test BB',m.club&&!m.club.frozen?'/recruit.html':m.href,'Recruitment'),
      item('Play your season','Nine opponents · 18 rounds · Play at your own pace','/division.html','Fixtures'));
    lead.append(steps);
  }else lead.append(reports());
  return lead;
}
async function openMatch(event,hash=''){
  const b=event.currentTarget;
  if(b.disabled)return;
  b.disabled=true;
  try{
    const r=await fetch('/api/division',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({season:m.league.season,round:m.next.round})});
    if(!r.ok)throw Error();
    const {fixture}=await r.json();
    location.assign(friendlyPath({id:fixture})+hash);
  }catch{
    const warning=el('p','Check your saved fixture before retrying. ');
    warning.setAttribute('role','alert');warning.append(link('Open league','/division.html'));
    b.replaceWith(warning);
  }
}
function fixture(){
  const box=section(m.next?'Next fixture':'Season complete',link('Calendar','/division.html#calendar'));
  if(m.next){
    const team=(name,ours)=>group('badge-name',crest(ours?null:name),el('b',name));
    const {names,home,round}=m.next;
    box.append(group('pair',team(names[0],home),el('b','v'),team(names[1],!home)),
      group('fixture-note',el('span',home?'Home':'Away'),el('b','Round '+round+' of 18')));
    if(m.lock)box.append(el('p',m.lock,'sheet-lock'));
    if(m.rival?.scouting){
      const {style,tendency}=m.rival.scouting;
      const line=m.rival.form.length?m.rival.form.map(g=>g.result).join(' '):'No league matches yet';
      box.append(item(style+' · '+(m.completed?ordinal(m.rival.position):'Season opener'),line,
        '/division.html#team-'+m.next.opponentId,'Fixtures'));
      if(detailed)box.append(el('p',tendency));
    }
  }else box.append(el('p','All 18 rounds played.'));
  return box;
}
function rail(){
  const result=section('Last result');
  if(m.last)result.append(item(m.last.line,'Round '+m.completed+' · Match report',m.lastUrl??'/division.html'));
  else result.append(el('p','Your opening fixture is still to come.'));
  const form=section('League form',link('Table','/division.html#standings'));
  const marks=group('form-marks');
  for(const g of m.calendar.slice(Math.max(0,m.completed-5),m.completed)){
    const mark=el('span',g.result,'mark-'+g.result);mark.title=g.line;marks.append(mark);
  }
  form.append(group('row',el('b',m.completed?ordinal(m.position)+' · '+m.points+' points':'No matches played'),marks));
  if(m.ready&&m.completed)form.append(link('Season record','/#season','record-link'));
  if(detailed){
    const table=el('table');table.setAttribute('aria-label','Current standings');
    for(const [i,t] of m.table.entries()){
      const row=el('tr','',t.club==='manager'?'ours':'');
      for(const v of [i+1,t.name,t.points+' pts'])row.append(el('td',v));
      table.append(row);
    }
    form.append(table);
  }
  const week=section('Your week',m.ready?link('Week plan','/#week'):null);
  if(m.ready){
    const {today,target,remaining}=m.pace;
    week.append(item(today>7?'Season progress':'Day '+today+' of 7',
      (remaining?'Aim for round '+target:'On pace')+' · No automatic kickoffs','/division.html#calendar'));
    if(detailed){
      const p=group('week-blocks');
      for(const [i,n] of rounds.entries())p.append(el('span','R'+n,n<=m.completed?'done':i===today-1?'today':''));
      week.append(p);
    }
    week.append(item('Training report',m.work?m.work.available+' of 6 sessions left · Week ends '+localTime(m.training.end):'Check training availability','/weekly.html'),
      item('Role planner','Check the XI and playing time',plannerPath(m.club.id)));
  }else week.append(item('Recruitment budget','1,000,000 test BB · Up to two cornerstones',m.href));
  if(m.club?.squad?.recruitment && !m.club.frozen)week.append(staffPanel(m.office,m.club,m.work,m.training?.week));
  const rail=group('rail',fixture(),result,form,week);
  if(m.league.recovery?.state==='warning')rail.append(item('Check save recovery','The last recovery check failed. Keep your original save.','/division.html','Inbox'));
  rail.append(link('Open Devnet league','/division.html','league-link'));
  return rail;
}
function finances(){
  const {allowanceBB,spentBB,expiredBB}=m.receipt;
  const summary=section('Recruitment budget');
  summary.append(group('ledger',...[[allowanceBB,'Startup allowance'],[spentBB,'Signed players'],[expiredBB,'Expired']].map(([n,label])=>
    group('',el('small',label,'over'),el('b',bb(n))))));
  const claims=section('Treasury claims');
  const use=seasonUse(m);
  const usage=use?.complete&&use.feesMatch?use:null;
  if(usage){
    const unused=usage.filters.get('unused')[1];
    const held=unused.reduce((n,r)=>n+r.fee,0);
    const line=unused.length?unused.length+(unused.length===1?' player is':' players are')+
      ' still waiting for a league debut. Their signing fees total '+bb(held)+'.':'Every signing has played in the league.';
    summary.append(el('p',line,'signing-review'),link('Compare fees and league minutes','/#season'));
  }else if(m.completed)summary.append(link('Check the season record','/#season'));
  claims.append(el('p','On a sale the treasury recovers the funded cost first. Your club keeps the excess. A genuine independent sale clears any shortfall without debt or a ban. For connected clubs, the unpaid claim follows the player. A sale never replenishes the grant.'));
  for(const {player,fundedBB} of m.receipt.claims){
    const p=m.club.squad.players.find(p=>p.id===player);
    const form=usage?.rows.find(r=>r.player.id===player)?.form;
    const line=!usage?'':!form?' · Awaiting league debut':' · '+form.starts+(form.starts===1?' start':' starts')+' · '+form.minutes+' min';
    if(p)claims.append(item(p.name,bb(fundedBB)+line+' · See resale examples',squadPath(m.club.id,p.id),'Finances'));
  }
  if(!m.receipt.claims.length)claims.append(el('p','All recruits were free. No treasury claims.'));
  claims.append(el('p','Test BB only. These players have no tradeable titles. Wages are separate from signing fees.'));
  const payroll=section('Squad wages');
  const total=wages(m.club.squad.players);
  payroll.append(el('p',total===null?'Check outstanding wage records.':total===0?
    'The Coast League charges no wages for drafted players. Your recruitment grant only covered their initial signing fees.':
    bb(total)+' in listed annual wages for this squad.'),
    el('p',banLine(m.club.squad.incoming,m.club.cash?.arrears)),
    el('p','No spendable vault or wage reserve is issued for this trial. Future prizes and Devnet receipts are excluded.'),
    el('small','Club records at '+localTime(m.office.now),'over'));
  return group('finance',summary,payroll,claims);
}
function briefingRows(primary){
  const rows=[];
  if(m.brief.deadlines.length){
    const notices=group('due',...m.brief.deadlines.map(n=>link(n.label,n.href)));
    notices.setAttribute('role','region');notices.setAttribute('aria-label','Important notices');
    rows.push(notices);
  }
  if(primary && m.since && (m.brief.updates.length||detailed)){
    const updates=group('changes',el('small','Since your last visit','over'));
    for(const u of m.brief.updates)updates.append(link(u.label,u.href));
    if(!m.brief.updates.length)updates.append(el('span','No new reports'));
    if(detailed)updates.append(el('span',localTime(m.since)));
    rows.push(updates);
  }
  return rows;
}
function weekPlan(){
  const plan=stages(m);
  const current=suggestedDay(m),nav=group('week-nav'),detail=group('day-detail');
  const title=m.completed===18?'All 18 rounds played':'Next up · Round '+(m.completed+1);
  const intro=group('week-intro',el('h2',title),el('p',
    'Seven suggested sessions, starting when you signed your squad. Play faster or take a break. No fixture starts until you lock your team sheet.'));
  nav.setAttribute('role','group');nav.setAttribute('aria-label','Select a session');
  function choose(d){
    for(const [i,b] of Array.from(nav.children).entries())b.setAttribute('aria-pressed',String(i===d.day-1));
    const lead=group('day-focus',el('span','Day '+d.day+' · Rounds '+d.start+'–'+d.end,'over'),
      el('h2',d.title),el('p',d.description),link(d.label,d.href,'solid'));
    const upcoming=section('Fixtures',link('All rounds','/division.html#calendar'));
    for(const {game:g,played,current,href,previous} of d.games){
      const status=played?'Match report':current?(g.fixture?'Resume match':'Next fixture'):'Preview only';
      upcoming.append(item(g.line,'Round '+g.round+' · '+status,href,played?'Result':'Fixtures'));
      if(previous)upcoming.append(link('Last meeting · '+previous.title,previous.href,'previous-game'));
    }
    const done=el('small',d.done+' of '+d.games.length+' played','over');
    const summary=group('day-summary',done,upcoming);
    if(d.active && m.next)summary.append(link(m.action,m.href,'solid'));
    if(m.completed===18 && d.day===7)summary.append(link('Final standings','/division.html#standings','solid'));
    detail.replaceChildren(lead,summary);
  }
  for(const d of plan){
    const b=button('',()=>choose(d));
    b.append(el('b','Day '+d.day),el('span',d.complete?'Done':d.active?'Next':'R'+d.start+'–'+d.end));
    if(d.active)b.setAttribute('aria-current','step');
    nav.append(b);
  }
  choose(plan[current-1]);
  return group('week-page',intro,nav,detail,el('p',
    'Match results save after full time. If you leave a live match, the clock keeps running while the server is on. The training week follows the game clock. Check Training for its cutoff.'));
}
function render(){
  const page=location.hash==='#inbox'?'Inbox':location.hash==='#finances'&&m.ready?'Finances':
    location.hash==='#season'&&m.ready?'Season record':location.hash==='#week'&&m.ready?'Week plan':'Manager’s desk';
  document.title=page+' · '+m.title+' · Ballerz';
  if(page!=='Manager’s desk'){
    desk.replaceChildren(top(page,link('Back to desk','/')),...briefingRows(false),
      page==='Inbox'?reports(true):page==='Season record'?seasonBook(m):page==='Week plan'?weekPlan():finances());return;
  }
  const view=group('views');
  for(const mode of ['Brief','Detailed']){
    const b=button(mode,()=>{
      detailed=mode==='Detailed';
      try{localStorage.setItem('coast.detail',detailed?'yes':'no');}catch{/* This visit only. */}
      render();desk.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    });
    b.setAttribute('aria-pressed',String((mode==='Detailed')===detailed));
    view.append(b);
  }
  desk.replaceChildren(top(page,view),...briefingRows(true),group('paper',lead(),rail()));
  if(!document.hidden)visit(m.scope,m.office.now,true);
}
initial.then(model=>{
  m=model;
  if(m.next && !m.club?.frozen){
    m.rival=clubForm(m.league,m.next.opponentId);
    m.pair=optionsFor(m.club,m.rival?.scouting);
  }
  m.since=visit(m.scope,m.office.now,false);
  m.brief=briefing(m.office,m.club,m.since,m.work);
  render();
  const expires=Math.min(...[...m.brief.deadlines.map(d=>d.at),m.training?.end]
    .filter(at=>at>m.office.now));
  if(Number.isFinite(expires))setTimeout(()=>location.reload(),Math.min(2147483647,expires-m.office.now+300));
  addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)location.reload();});
  addEventListener('hashchange',()=>{render();scrollTo(0,0);});
}).catch(()=>{
  desk.replaceChildren(el('h1','Your desk is unavailable'),link('Reload your club','/'),el('p',''),link('Open Devnet league','/division.html'));
});
