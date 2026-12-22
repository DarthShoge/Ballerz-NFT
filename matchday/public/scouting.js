import {withBar} from './rating-bar.js';
import {connectLoanWallet} from './loan-wallet.js';
import {clubMessage} from './club-message.js';

const byId=id=>document.getElementById(id);
const status=byId('status'),report=byId('report'),list=byId('shortlist');
const date=t=>new Date(t).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const bb=n=>n.toLocaleString('en-GB')+' BB';
function el(tag,...values){
  const node=document.createElement(tag);node.append(...values);return node;
}
const p=(...values)=>el('p',...values);
let state,selected,busy;
async function api(path,body){
  const response=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  if(response.status===401)location.reload();
  if(!response.ok)throw Error('Refresh and check the active wallet, club and assignment.');
  return response.json();
}
async function load(){
  state=await api('scouting');
  if(!selected)selected=state.clubs.find(c=>c.active)?.active??state.reports[0]?.profile.id;
  render();
}
async function run(fn){
  if(busy)return;
  busy=true;
  try{await fn();status.textContent='';}
  catch(error){status.textContent=error.message;}
  finally{busy=false;}
}
function assign(club,mint){
  run(async()=>{
    status.textContent='Approve the scouting assignment in Solflare. No tokens will move.';
    const {address,sign}=await connectLoanWallet();
    const nonce=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
    const order={origin:location.origin,wallet:address,epoch:state.epoch,action:'scout',id:club.id,rev:club.rev,
      params:{mint},nonce,expires:Date.now()+90000};
    const bytes=await sign(new TextEncoder().encode(clubMessage(order)));
    await api('office',{order,signature:btoa(String.fromCharCode(...bytes))});
    await load();
  });
}
function compare(range,value){
  return range.join('–')+(value==null?'':value>=range[0] && value<=range[1]?' · Within range':' · Outside range');
}
function assignment(c,r){
  const {profile:q,reveal}=r;
  const a=el('article',el('strong',c.name));
  const seen=c.progress.find(e=>e.mint===q.id);
  if(seen?.range){
    a.append(p('Updated estimate · '+date(seen.at)),withBar(el('strong',compare(seen.range,reveal?.ceiling)),seen.range,1000));
  }else if(!reveal){
    const active=c.active===q.id;
    a.append(p((seen?.appearances??0)+' of 3 appearances'+(active?' · Following':'')));
    if(c.frozen)a.append(p('Assignments paused during a club control change.'));
    else if(state.now<q.opens)a.append(p('Follow after recruitment closes on '+new Date(q.opens).toLocaleString('en-GB')));
    else if(c.active && !active)a.append(p('End your assignment for '+state.reports.find(x=>x.profile.id===c.active).profile.name+' to switch. Progress is saved.'));
    else{
      const action=el('button',active?'Stop following':'Follow player');
      action.onclick=()=>assign(c,active?'':q.id);a.append(action);
    }
  }
  return a;
}
function render(){
  list.replaceChildren();report.replaceChildren();
  const filter=byId('filter').value.trim().toLowerCase();
  for(const {profile:q,reveal} of state.reports){
    if(!(q.name+' '+q.position).toLowerCase().includes(filter))continue;
    const b=el('button',q.name,el('span',reveal?'Retired':q.position));
    b.setAttribute('aria-pressed',String(selected===q.id));
    b.onclick=()=>{selected=q.id;render();report.querySelector('h2').focus();};
    list.append(b);
  }
  if(!list.children.length)list.append(p(filter?'No matching players.':'No published prospects yet.'));
  const r=state.reports.find(x=>x.profile.id===selected);
  if(!r){
    report.append(el('h2','Opening reports'),p('Reports appear once the league publishes verified player titles.'));return;
  }
  const {profile:q,reveal}=r;
  const heading=el('h2',q.name);heading.tabIndex=-1;
  const current=state.now<q.opens?q.ability:r.current;
  const stats=el('div',el('div','Current ability',el('b',String(current))),
    el('div',reveal?'Revealed ceiling':'Estimated ceiling',withBar(el('b',reveal?String(reveal.ceiling):q.range.join('–')),reveal?null:q.range,1000)));
  stats.className='ratings';
  report.append(el('small',q.position+' · Age '+q.age+' at issue · '+date(q.at)),heading,stats,
    withBar(p(reveal?'Career peak '+r.peak+' of '+reveal.ceiling+' · Opening estimate '+compare(q.range,reveal.ceiling):
      'Potential is an estimate on a 1,000-point scale. A player may finish below the range.'),reveal?q.range:null,1000),
    el('h3','Opening report'),p('Ability '+q.ability+' · Fee '+bb(q.fee)+' · Wage reserve '+bb(q.wages)));
  for(const [skill,value] of q.skills){
    const bar=el('progress');bar.max=20;bar.value=value;bar.setAttribute('aria-label',skill);
    const row=el('div',skill,bar,el('b',value+' / 20'));row.className='scout-skill';report.append(row);
  }
  for(const c of state.clubs)report.append(assignment(c,r));
  if(!state.clubs.length)report.append(p('Club owners and managers can follow a player from this page.'));
  const evidence=el('details',el('summary','Player history and proof'),
    p('Permanent title ',el('code',q.id)),p('Commitment ',el('code',r.commitment)),p('Issue slot '+r.slot+' · '+q.rules),
    p((r.checkpoints.at(-1)?.events??0)+' of '+r.events.length+' career events anchored on Solana.'));
  if(reveal)evidence.append(p('Retirement salt ',el('code',reveal.salt)));
  const save=el('button','Export proof');
  save.onclick=()=>{
    const a=el('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}));
    a.download=q.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  evidence.append(save);report.append(evidence);
}
byId('filter').oninput=()=>{if(state)render();};
byId('refresh').onclick=()=>run(load);
run(load);
