import { connectLoanWallet } from './loan-wallet.js';
import { trainingAccess,trainingOrder } from './training-message.js';
import { describeResult,skillName } from './training-result.js';
import {compareLoanMinutes,compareLoanTraining} from './loan-remedy.js';
import {roleTargets} from './role-capacity.js';
import {rolePromiseMessage} from './development-promise.js';
import {termsMessage} from './role-terms.js';
import {showContracts} from './role-report.js';
import {reviewOutlook} from './role-outlook.js';
import {payments} from './term-payment.js';

const el=id=>document.getElementById(id);
const club=id=>({northbank:'Northbank Athletic',eastport:'Eastport Rovers'})[id] ?? id;
const time=ms=>new Date(ms).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'})+' UTC';
let report,signer,unwatch,version=0,busy=false;
function clearRemedy() {
  el('signed-role').hidden=el('promise-editor').hidden=true;el('promise-editor').open=false;
  el('promise-role').value='development';
  el('signed-progress').textContent=el('promise-text').textContent='';el('promise-skill').replaceChildren();
  el('training-remedy').open=false;el('weeks-owed').value='';el('weeks-result').textContent='';
  el('qualifying-skills').replaceChildren();el('qualifying-weeks').replaceChildren();
  el('remedy').open=false;el('remedy-role').value='rotation';
  el('remedy-owed').value='';el('remedy-seconds').value='';el('remedy-cutoff').value='';el('remedy-result').textContent='';
}
function showRemedy() {
  const role=el('remedy-role').value,owed=el('remedy-owed'),cutoff=el('remedy-cutoff');
  owed.max=roleTargets[role];
  const work=report?.players.find(p=>p.mint===el('players').value)?.loan?.work;
  const status=el('remedy-result');
  if (!work || !owed.value || !cutoff.value) {status.textContent='';return;}
  try {
    const {remainingMs}=compareLoanMinutes(work.fixtures,role,owed.valueAsNumber,cutoff.valueAsNumber,el('remedy-seconds').value);
    if (!remainingMs) status.textContent='Recorded loan minutes cover the scenario target by this cutoff.';
    else if (remainingMs<60000) status.textContent='Less than 1 minute remains at this cutoff.';
    else if (remainingMs===60000) status.textContent='1 minute remains at this cutoff.';
    else status.textContent=Math.ceil(remainingMs/60000)+' minutes remaining at this cutoff (rounded up).';
  } catch(error) {status.textContent=error.message;}
}
el('remedy').oninput=showRemedy;
function option(group,value,label) {
  const wrap=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.value=value;wrap.append(input,' '+label);el(group).append(wrap);
}
function trainingOptions(player) {
  const work=player?.loan?.work;
  if (!work) return;
  for (const skill of player.skills) option('qualifying-skills',skill,skillName(skill));
  const weeks=new Map();
  for (const {week,skill,sessions} of work.training) {
    if (!weeks.has(week)) weeks.set(week,[]);
    weeks.get(week).push(skillName(skill)+' × '+sessions);
  }
  for (const [week,skills] of weeks) option('qualifying-weeks',week,'Week starting '+time(week)+' · '+skills.join(', '));
  if (!weeks.size) el('qualifying-weeks').textContent='No completed borrower sessions in this loan.';
}
el('training-remedy').oninput=()=>{
  const work=report?.players.find(p=>p.mint===el('players').value)?.loan?.work;
  const owed=el('weeks-owed'),status=el('weeks-result');
  if (!work || !owed.value) {status.textContent='';return;}
  const selected=id=>Array.from(el(id).querySelectorAll('input:checked'),i=>i.value);
  try {
    const {credited,remaining}=compareLoanTraining(work.training,owed.valueAsNumber,
      selected('qualifying-weeks').map(Number),selected('qualifying-skills'));
    status.textContent=credited+' qualifying '+(credited===1?'week':'weeks')+' recorded. '+
      (remaining===0?'The scenario target is covered.':remaining+' '+(remaining===1?'week remains.':'weeks remain.'));
  } catch(error) {status.textContent=error.message;}
};
function close() {
  el('contracts').replaceChildren();
  el('payments').replaceChildren();
  clearRemedy();
  version++; unwatch?.(); unwatch=undefined; signer=report=undefined; busy=false;
  el('report').hidden=el('close').hidden=true; el('open').disabled=false;
  el('players').replaceChildren();el('sessions').replaceChildren();el('notice').textContent='';
  el('skill').replaceChildren();
  for (const field of ['allowance','control','dates','workload','minutes','loan-play','loan-bench','loan-sessions']) el(field).textContent='';
  el('loan-work').hidden=true;
  el('roles').replaceChildren();el('experience').hidden=true;
}
async function post(suffix,data) {
  const response=await fetch('/api/loans/training'+suffix,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const body=await response.json();if (!response.ok) throw Error(body.error);return body;
}
async function sign(wallet,text) {
  const bytes=await wallet.sign(new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...bytes));
}
function render() {
  el('open').disabled=busy;
  el('promise-role').disabled=el('promise-skill').disabled=el('sign-promise').disabled=busy;
  if (!report) return;
  el('report').hidden=el('close').hidden=false;
  el('allowance').textContent=report.club?club(report.club)+' · '+report.available+' of 6 sessions available · Week starting '+time(report.week):
    'This wallet has no registered training club.';
  const player=report.players.find(p=>p.mint===el('players').value);
  const work=player?.loan?.work;
  el('loan-work').hidden=!work;
  el('loan-bench').textContent=work?'Unused substitute in '+work.unusedBench+' recorded league '+
    (work.unusedBench===1?'fixture.':'fixtures.')+' Older reports may lack bench evidence.':'';
  el('loan-play').textContent=work?(work.playedMs/60000).toLocaleString(undefined,{maximumFractionDigits:1})+
    ' league minutes across '+work.appearances+' '+(work.appearances===1?'appearance':'appearances')+'.':'';
  el('loan-sessions').textContent=work?work.sessions+' completed '+(work.sessions===1?'session':'sessions')+' across '+
    work.trainingWeeks+' training '+(work.trainingWeeks===1?'week':'weeks')+'.':'';
  el('details').hidden=!player;
  el('players').hidden=document.querySelector('label[for="players"]').hidden=!player;
  el('players').disabled=busy || !player;
  if (!player) return;
  el('control').textContent='Training controlled by '+club(player.controller)+'.';
  el('dates').textContent=player.loan?'Loan to '+club(player.loan.borrower)+' · '+time(player.loan.startAt)+' to '+time(player.loan.endAt):'';
  el('workload').textContent=player.available+' of 2 player sessions available.';
  el('experience').hidden=!player.experience;
  el('roles').replaceChildren();
  if (player.experience) {
    const minutes=ms=>(ms/60000).toLocaleString(undefined,{maximumFractionDigits:1});
    el('minutes').textContent=minutes(player.experience.creditedMs)+' of 90 league minutes credited this week.';
    for (const row of player.experience.roles) {
      const li=document.createElement('li');
      const label=row.role.replaceAll('-',' ');
      li.textContent=label+' · '+minutes(row.creditedMs)+' min · '+row.skills.map(s=>s==='offBall'?'Off the ball':skillName(s)).join(', ');
      el('roles').append(li);
    }
  }
  el('book').disabled=el('skill').disabled=busy || !player.canBook || !player.available || !report.available;
  el('sessions').replaceChildren();
  for (const session of player.sessions) {
    const item=document.createElement('li');
    item.textContent=skillName(session.skill)+' · '+club(session.club)+' · '+session.status+
      (session.weight===null?'':' · '+session.weight+'% weight');
    if (Object.hasOwn(session,'result')) {
      const detail=document.createElement('p');
      detail.textContent=describeResult(session);
      item.append(detail);
    }
    if (session.id && session.status==='reserved' && player.canBook && session.club===report.club) {
      const cancel=document.createElement('button');cancel.textContent='Cancel reservation';cancel.disabled=busy;
      cancel.onclick=()=>order('cancel',session.id,session.skill);item.append(' ',cancel);
    }
    el('sessions').append(item);
  }
  if (!player.sessions.length) {const item=document.createElement('li');item.textContent='No sessions to show.';el('sessions').append(item);}
}
function select() {
  clearRemedy();showRemedy();
  const player=report.players.find(p=>p.mint===el('players').value);
  trainingOptions(player);
  const signed=player?.developmentPromise,draft=player?.promiseOffer,play=player?.playingTimePromise;
  el('signed-role').hidden=!signed && !draft && !play;
  if (play) {
    const lines=[(play.role==='regular'?'Regular':'Rotation')+' · '+play.target+' minutes per six eligible fixtures. Signed '+time(play.acceptedAt)+'.'];
    for (const [i,w] of play.windows.entries())
      lines.push((w.remedy?'Remedy':'Review')+' '+(i+1)+' · '+duration(w.playedMs)+' · '+(w.met?'target met':'shortfall')+'.');
    lines.push((play.misses?'Remedy':'Review')+' in progress · '+play.fixtures+' of 6 fixtures · '+duration(play.playedMs)+
      ' played · '+duration(play.remainingMs)+' remaining. '+play.paused+' fixtures excluded so far.');
    if (play.pending) lines.push('Waiting for a result or availability evidence. Later fixtures will count in order.');
    showReview(play,lines);
  } else if (signed) {
    const c=signed.current;
    const lines=signed.windows.map((w,i)=>(w.remedy?'Remedy':'Review')+' '+(i+1)+' · '+w.creditedWeeks+' of 4 weeks · '+(w.met?'target met':'shortfall'));
    lines.push(skillName(signed.skill)+' · '+c.creditedWeeks+' qualifying weeks recorded towards 4. '+
      (signed.misses?'Remedy':'Review')+' from '+time(c.startWeek)+' to '+time(c.endWeek)+' (exclusive, subject to pauses).');
    showReview(signed,lines);
  } else if (draft) {
    el('promise-editor').hidden=false;
    el('promise-skill').replaceChildren(...player.skills.map(s=>new Option(skillName(s),s)));
    previewPromise();
  }
  el('skill').replaceChildren(...(player?.skills ?? []).map(s=>new Option(skillName(s),s)));
  render();
}
function showReview(progress,lines) {
  const node=el('signed-progress');
  node.replaceChildren();
  const concern=progress.misses>=2?'Repeated shortfall · renewal at risk':
    progress.misses?'Concern · target missed, six eligible periods to put it right':'No open concern';
  for (const text of [concern,...lines]) {
    const line=document.createElement('span');line.textContent=text;node.append(line);
  }
  node.append(reviewOutlook(progress));
  if (!progress.timeline.length) return;
  const details=document.createElement('details'),title=document.createElement('summary');
  title.textContent='Review evidence';details.append(title);
  for (const event of progress.timeline) {
    const line=document.createElement('span');
    line.textContent=time(event.at)+' · '+event.outcome+(event.ms===undefined?'':' · '+duration(event.ms));details.append(line);
  }
  node.append(details);
}
function duration(ms) {
  const seconds=String(Math.floor(ms/1000)%60).padStart(2,'0');
  return Math.floor(ms/60000)+'m '+seconds+(ms%1000?'.'+String(ms%1000).padStart(3,'0'):'')+'s';
}
function currentPromise() {
  const draft=report?.players.find(p=>p.mint===el('players').value)?.promiseOffer;
  if (!draft) return;
  const role=el('promise-role').value;
  if (role==='development') return {...draft,skill:el('promise-skill').value};
  const {startWeek,endWeek,...base}=draft;
  return {...base,role,validUntil:startWeek};
}
function previewPromise() {
  const promise=currentPromise();
  el('skill-choice').hidden=Boolean(promise?.role);
  el('sign-promise').textContent='Sign '+(promise?.role??'development')+' promise with Solflare';
  el('promise-text').textContent=promise?rolePromiseMessage(location.origin,promise):'';
}
el('promise-role').onchange=previewPromise;
el('promise-skill').onchange=previewPromise;
el('sign-promise').onclick=async()=>{
  const promise=currentPromise();if (busy || !promise) return;
  const attempt=version;busy=true;render();
  try {
    const text=rolePromiseMessage(location.origin,promise);
    if (text!==el('promise-text').textContent) throw Error('Review the updated role terms.');
    const signature=await sign(signer,text);if (attempt!==version) return;
    await post('/promise',{promise,signature});if (attempt!==version) return;
    close();el('notice').textContent=(promise.role?'Playing-time':'Development')+' promise recorded. Reopen the report to see the signed terms.';
  } catch(error) {if (attempt===version) {close();el('notice').textContent=error.message+' Reopen the report to verify the promise.';}}
  finally {if (attempt===version) {busy=false;render();}}
};
async function approveRole(offer,preview) {
  if (busy || !signer || offer.wallet!==signer.address) return;
  const attempt=version;busy=true;render();
  try {
    const text=termsMessage(location.origin,offer);
    if (text!==preview) throw Error('Refresh the role terms.');
    const signature=await sign(signer,text);if (attempt!==version) return;
    await post('/role',{offer,signature});if (attempt!==version) return;
    close();el('notice').textContent='Role approval recorded. Reopen the report to check the status.';
  } catch(error) {if (attempt===version) {close();el('notice').textContent=error.message;}}
  finally {if (attempt===version) {busy=false;render();}}
}
el('open').onclick=async()=>{
  close();const attempt=version;busy=true;render();
  try {
    const wallet=await connectLoanWallet();if (attempt!==version) return;
    signer=wallet;unwatch=wallet.watch(close);
    const ticket=await post('/challenge',{wallet:wallet.address});if (attempt!==version) return;
    const signature=await sign(wallet,trainingAccess(location.origin,wallet.address,ticket));if (attempt!==version) return;
    const next=await post('',{wallet:wallet.address,nonce:ticket.nonce,signature});if (attempt!==version) return;
    report=next;el('players').replaceChildren(...next.players.map(p=>new Option(p.name,p.mint)));select();
    showContracts(el('contracts'),next.contracts??[],approveRole);
    payments(el('payments'),next.payments??[],wallet,async data=>{
      if(attempt!==version)throw Error('Reopen your report.');
      await post('/payment',data);
      if(attempt===version){close();el('notice').textContent='Manager approval recorded. Awaiting league submission and Solana finality.';}
    });
    if (!next.players.length && !next.contracts?.length) el('notice').textContent='No registered players or confirmed loans for this manager.';
  } catch(error) {if (attempt===version) el('notice').textContent=error.message;}
  finally {if (attempt===version) {busy=false;render();}}
};
async function order(action,id,skill) {
  if (busy) return;
  const attempt=version,player=report.players.find(p=>p.mint===el('players').value);
  const request={action,id,skill,wallet:signer.address,club:report.club,genesis:report.genesis,sponsor:report.sponsor,
    week:report.week,mint:player.mint,player:player.player,authority:player.authority};
  busy=true;render();
  try {
    const signature=await sign(signer,trainingOrder(location.origin,request));if (attempt!==version) return;
    const result=await post('/order',{order:request,signature});if (attempt!==version) return;
    close();el('notice').textContent='Session '+result.status+'. Open the report to see the current allowance.';
  } catch(error) {
    if (attempt===version) {close();el('notice').textContent=error.message+' Open the report to check the reservation before retrying.';}
  }
  finally {if (attempt===version) {busy=false;render();}}
}
el('book').onclick=()=>order('book',crypto.randomUUID(),el('skill').value);
el('players').onchange=select;el('close').onclick=close;
window.addEventListener('pagehide',close);
// A fast click during module loading must not silently lose a wallet request.
el('open').disabled=false;
