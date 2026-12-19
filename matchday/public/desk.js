import {initial,el,link,group,icon,crest,markSeen,isRead} from './club-shell.js';
import {ordinal,rounds} from './desk-model.js';
import {squadPath,plannerPath} from './squad-links.js';
import {friendlyPath} from './club-calendar.js';
import {localTime} from './club-time.js';
import {visit,briefing} from './manager-brief.js';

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
function lead(){
  const action=m.ready && m.action==='Pick team'?button(m.action,openMatch,'solid'):link(m.action,m.href,'solid');
  action.append(icon('next'));
  const controls=group('buttons',action);
  if(m.ready)controls.append(link('View squad',squadPath(m.club.id)));
  const art=el('figure','','ground');
  art.append(crest(),el('figcaption',m.club?m.title+' · Coast League':'Coast League · Season one'));
  const headline=group('headline',el('small',m.tag,'over'),el('h2',m.headline),el('p',m.summary),controls);
  const lead=group('lead',headline,art);
  if(!m.ready){
    const steps=section('Your first week');
    steps.append(item(m.club?m.title+' registered':'Choose a club name','Club office · Confirm in Solflare','/club.html#registration','Desk'),
      item('Build your squad','18 signings · 1,000,000 test BB',m.club&&!m.club.frozen?'/recruit.html':m.href,'Recruitment'),
      item('Play your season','Nine opponents · 18 rounds · Play at your own pace','/division.html','Fixtures'));
    lead.append(steps);
  }else lead.append(reports());
  return lead;
}
async function openMatch(event){
  const b=event.currentTarget;
  if(b.disabled)return;
  b.disabled=true;
  try{
    const r=await fetch('/api/division',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({season:m.league.season,round:m.next.round})});
    if(!r.ok)throw Error();
    const {fixture}=await r.json();
    location.assign(friendlyPath({id:fixture}));
  }catch{
    const warning=el('p','Check your saved fixture before retrying. ');
    warning.setAttribute('role','alert');warning.append(link('Open league','/division.html'));
    b.replaceWith(warning);
  }
}
function fixture(){
  const box=section(m.next?'Next fixture':'Season complete',link('Calendar','/division.html#calendar'));
  if(m.next){
    const team=(name,home)=>group('badge-name',crest(home),el('b',name));
    const {names,home,round}=m.next;
    box.append(group('pair',team(names[0],home),el('b','v'),team(names[1],!home)),
      group('fixture-note',el('span',home?'Home':'Away'),el('b','Round '+round+' of 18')));
    if(m.lock)box.append(el('p',m.lock,'sheet-lock'));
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
  if(detailed){
    const table=el('table');table.setAttribute('aria-label','Current standings');
    for(const [i,t] of m.table.entries()){
      const row=el('tr','',t.club==='manager'?'ours':'');
      for(const v of [i+1,t.name,t.points+' pts'])row.append(el('td',v));
      table.append(row);
    }
    form.append(table);
  }
  const week=section('Your week');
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
  const rail=group('rail',fixture(),result,form,week);
  rail.append(link('Open Devnet league','/division.html','league-link'));
  return rail;
}
function finances(){
  const {allowanceBB,spentBB,expiredBB}=m.receipt;
  const summary=section('Recruitment budget');
  summary.append(group('ledger',...[[allowanceBB,'Startup allowance'],[spentBB,'Signed players'],[expiredBB,'Expired']].map(([n,label])=>
    group('',el('small',label,'over'),el('b',bb(n))))));
  const claims=section('Treasury claims');
  claims.append(el('p','On a sale the treasury recovers the funded cost first. Your club keeps the excess. A genuine independent sale clears any shortfall without debt or a ban. For connected clubs, the unpaid claim follows the player. A sale never replenishes the grant.'));
  for(const {player,fundedBB} of m.receipt.claims){
    const p=m.club.squad.players.find(p=>p.id===player);
    if(p)claims.append(item(p.name,bb(fundedBB)+' · See resale examples',squadPath(m.club.id,p.id),'Finances'));
  }
  if(!m.receipt.claims.length)claims.append(el('p','All recruits were free. No treasury claims.'));
  claims.append(el('p','Test BB only. These players have no tradeable titles. Wages are separate from signing fees.'));
  return group('finance',summary,claims);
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
function render(){
  const page=location.hash==='#inbox'?'Inbox':location.hash==='#finances'&&m.ready?'Finances':'Manager’s desk';
  document.title=page+' · '+m.title+' · Ballerz';
  if(page!=='Manager’s desk'){
    desk.replaceChildren(top(page,link('Back to desk','/')),...briefingRows(false),page==='Inbox'?reports(true):finances());return;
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
