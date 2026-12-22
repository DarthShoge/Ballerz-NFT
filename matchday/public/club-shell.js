import {crest,clubBadge} from './coast-badge.js';
export {crest};
import {deskModel} from './desk-model.js';
import {squadPath,plannerPath,marketPath} from './squad-links.js';
import {preference} from './manager-context.js';
import {visitScope} from './manager-brief.js';

export const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
export const link=(text,href,cls='')=>Object.assign(el('a',text,cls),{href});
export const group=(cls,...children)=>{
  const container=el('div','',cls);container.append(...children);return container;
};
const icons={Desk:'M3 4h7v7H3zM14 4h7v4h-7zM3 15h7v5H3zM14 12h7v8h-7z',Inbox:'M3 5h18v14H3zM4 6l8 7 8-7',Fixtures:'M3 6h18v15H3zM7 3v6m10-6v6M3 11h18',Squad:'M9 4a3 3 0 1 0 .01 0M3 20v-2q0-5 6-5t6 5v2M16 5q5 2 0 6m1 3q4 0 4 6',Tactics:'M4 3h16v18H4zM4 12h16m-11 0a3 3 0 1 1 6 0a3 3 0 1 1-6 0M9 3v3h6V3M9 21v-3h6v3',Training:'M3 17l6-7 4 4 8-9m-6 0h6v6',Recruitment:'M10 3a7 7 0 1 0 .1 0M15 15l6 6',Finances:'M3 6h18v14H3zM3 6l15-3v3m3 5h-7v5h7',Press:'M3 5h15v14H3zM7 9h7m-7 3h7m-7 3h4m7 4h3V9',Result:'M7 4h10v5q0 6-5 6t-5-6zM7 6H3q0 6 5 6m9-6h4q0 6-5 6m-4 3v5m-4 0h8',next:'M4 12h16m-6-6 6 6-6 6',right:'M9 6l6 6-6 6',time:'M12 3a9 9 0 1 0 .1 0M12 7v5l3 2'};
function svgBox(box,cls){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('aria-hidden','true');svg.setAttribute('class',cls);
  svg.setAttribute('viewBox',box);
  return svg;
}
function path(svg,d,fill){
  const child=document.createElementNS(svg.namespaceURI,'path');
  child.setAttribute('d',d);child.setAttribute('fill',fill);svg.append(child);
}
export function icon(key){
  const svg=svgBox('0 0 24 24','coast-icon');
  path(svg,icons[key],'none');return svg;
}
async function get(url){
  const r=await fetch(url);
  if(r.status===401)location.reload();
  if(!r.ok)throw Error('Refresh your club.');
  return r.json();
}
const session=document.getElementById('wallet-session');
const wallet=document.body.dataset.wallet;
const side=el('div'),nav=el('nav');
const logo=link('Ballerz','/','coast-logo');
logo.prepend(el('i'));logo.append(el('span','.'));
const menu=el('button','Menu','coast-menu');
side.id='coast-side';nav.id='coast-nav';nav.setAttribute('aria-label','Club departments');
menu.setAttribute('aria-controls',nav.id);
function open(show){
  menu.setAttribute('aria-expanded',String(show));side.classList.toggle('coast-open',show);
}
menu.onclick=()=>open(!side.classList.contains('coast-open'));
nav.addEventListener('click',()=>open(false));
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && side.classList.contains('coast-open')){open(false);menu.focus();}
});
open(false);
const identity=link('','/club.html','coast-identity');
const title=el('b','Coast League');
identity.append(crest(),group('',title,el('span','Manager')));
side.append(group('coast-brand',logo,menu),identity,nav,session);
const bar=group('coast-bar');
const fallback=link('Back to desk','/');
bar.append(fallback);
document.body.classList.add('coast');
document.body.prepend(side,bar);
const badge=el('span','','coast-count');
let key,seen=new Set();
export function markSeen(ids){
  ids.forEach(id=>seen.add(id));
  try{if(key)localStorage.setItem(key,JSON.stringify([...seen].slice(-200)));}catch{/* This visit only. */}
  updateCount();
}
export const isRead=id=>seen.has(id);
let entries=[];
function updateCount(){
  const count=entries.filter(n=>!isRead(n.id)).length;
  badge.textContent=count||'';badge.hidden=!count;
}
function drawNav(m){
  const current=location.pathname;
  const onDesk=['/','/index.html','/desk.html'].includes(current)&&!location.search;
  nav.replaceChildren();
  function row(label,url,symbol=label,active=current===url.split('#')[0]){
    const a=link(label,url);a.prepend(icon(symbol));
    if(active)a.setAttribute('aria-current','page');
    if(label==='Inbox')a.append(badge);
    nav.append(a);
  }
  nav.append(el('small','Club'));
  row('Desk','/','Desk',onDesk&&!location.hash);
  row('Inbox','/#inbox','Inbox',onDesk&&location.hash==='#inbox');
  row('Fixtures','/division.html','Fixtures',current==='/division.html'||new URLSearchParams(location.search).has('fixture'));
  if(m.ready){
    row('Week plan','/#week','time',onDesk&&location.hash==='#week');
    const id=m.club.id;
    nav.append(el('small','Football'));
    row('Squad',squadPath(id));
    row('Tactics',plannerPath(id));
    row('Training','/weekly.html');
    row('Recruitment',marketPath(id));
    row('Finances','/#finances','Finances',onDesk&&location.hash==='#finances');
    row('Reports',m.history,'Result');
    row('Season record','/#season','Press',onDesk&&location.hash==='#season');
  }else if(m.club&&!m.club.frozen)row('Recruitment','/recruit.html');
  if(m.club)row('Facilities','/facilities.html#'+m.club.id,'Training',current==='/facilities.html');
  if(m.club)row('Stadium','/stadium.html#'+m.club.id,'Fixtures',current==='/stadium.html');
  row('Club office','/club.html','Press');
}
import {readOffice} from './player-ratings.js';
export async function loadDesk(){
  const [league,office]=await Promise.all([get('/api/division'),get('/api/office')]);
  readOffice(office);
  if(office.wallet!==wallet)throw Error('Sign in again.');
  const training=league.club?.active?await get('/api/training').catch(()=>null):null;
  if(training && (training.wallet!==wallet || training.epoch!==office.epoch))throw Error('Sign in again.');
  const model=deskModel(league,office,training);
  if(!model.club?.squad?.recruitment?.pending || location.pathname!=='/recruit.html')
    clubBadge(model.club?.squad?.recruitment?.badge,model.club?.identity);
  if(model.club)preference(wallet).set(model.club.id);
  const scope=await visitScope(office,model.club,league.season);
  key=scope?'ballerz.read.'+scope:null;
  // Only event identifiers. No club, player, wallet or report text in storage.
  try{
    const ids=key?JSON.parse(localStorage.getItem(key)??'[]'):[];
    seen=new Set(Array.isArray(ids)?ids.filter(id=>typeof id==='string' && id.length<64):[]);
  }catch{seen=new Set();}
  entries=model.news;
  title.textContent=model.title;
  drawNav(model);updateCount();
  const clock=new Date(office.now);
  const date=clock.toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
  const stage=model.pace?'Day '+model.pace.today+' · '+league.completed+' of 18 played':'Coast League · Season 1';
  const matchPage=document.getElementById('fixture-reconnect');
  const action=matchPage?link('Back to desk','/','coast-next'):link('Next decision',model.href,'coast-next');
  action.append(icon('next'));
  bar.replaceChildren(el('b',date),icon('time'),el('span',stage),action);
  return {...model,clock,league,training,office,scope};
}
export const initial=loadDesk();
initial.then(m=>{
  addEventListener('hashchange',()=>drawNav(m));
},()=>{
  bar.replaceChildren(link('Manager’s desk','/'),link('League','/division.html'),link('Club office','/club.html'));
});
