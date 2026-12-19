import {roleTargets,windowText} from './role-capacity.js';

const minute=60000;
const roles={regular:'Regular',rotation:'Rotation',development:'Development'};
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
const natural=n=>Number.isSafeInteger(n)&&n>=0;

export function roleDraft(row){
  if(!row||!Object.hasOwn(roles,row.role)||!natural(row.start)||row.start<1||!natural(row.start+5))return null;
  const target=row.role==='development'?'4 training weeks':roleTargets[row.role]+' minutes';
  return 'Planning only · '+roles[row.role]+' · '+target+' · '+windowText(row)+'. No signed progress.';
}

// Recalculate from one already-authorized report. Neither a projection nor a
// friendly creates an eligibility ruling or a ledger entry.
export function outlook(p,planned){
  if(!p||!Array.isArray(p.windows)||!natural(p.misses))return null;
  const start=1+6*p.windows.length;
  if(p.role){
    if(!['regular','rotation'].includes(p.role)||p.target!==roleTargets[p.role]||!natural(p.fixtures)||
      p.fixtures>=6||!natural(p.playedMs)||p.playedMs>90*minute*p.fixtures||
      p.remainingMs!==Math.max(0,p.target*minute-p.playedMs)||typeof p.pending!=='boolean'||
      !natural(planned)||planned>90)return null;
    const left=6-p.fixtures;
    const due=Math.max(0,p.remainingMs-planned*minute);
    return {start,end:start+5,left,misses:p.misses,verified:p.playedMs,remaining:p.remainingMs,
      after:p.pending?null:due,possible:p.pending?null:due<=(left-1)*90*minute};
  }
  const c=p.current;
  if(!c||!p.skill||typeof planned!=='boolean'||!natural(c.elapsed)||c.elapsed>=6||!natural(c.creditedWeeks)||
    c.creditedWeeks>c.elapsed+1||c.remainingWeeks!==Math.max(0,4-c.creditedWeeks)||!Array.isArray(p.timeline))return null;
  const event=p.timeline.at(-1);
  if(event&&!['Week open','Completed','Excused absence'].includes(event.outcome))return null;
  const open=!event||event.outcome==='Week open';
  const due=Math.max(0,c.remainingWeeks-Number(planned&&open));
  const used=c.elapsed+Number(open||event?.outcome==='Completed');
  return {start,end:start+5,left:6-c.elapsed,verified:c.creditedWeeks,remaining:c.remainingWeeks,
    misses:p.misses,open,after:due,possible:due<=6-used};
}

const duration=ms=>ms%minute===0?(ms/minute)+' min':Math.floor(ms/minute)+' min '+(ms%minute)/1000+' s';
export function reviewOutlook(p){
  const box=node('details'),field=node('input'),output=node('p');
  box.className='promise-plan';
  const play=!!p.role;
  const label=node('label',play?'Minutes planned in the next eligible fixture':'Complete the agreed skill in this review week');
  field.type=play?'number':'checkbox';
  if(play)Object.assign(field,{min:'0',max:'90',step:'1',value:'60'});
  const basic=outlook(p,play?0:false);
  box.append(node('summary','Plan the next review'));
  if(!basic){box.append(node('p','Refresh the report to check the evidence.'));return box;}
  const period=play?'fixtures':'weeks';
  box.append(node('p','Eligible '+period+' '+basic.start+'–'+basic.end+' of this promise · Signed '+(play?'playing time':'development')+' record.'),
    node('p',play?'The estimate assumes the next fixture counts. Friendlies and verified absences do not count.':
      'A qualifying week counts once, even if the player completes two sessions.'));
  if(!play&&!basic.open)field.disabled=true;
  if(!play&&!p.timeline.length)box.append(node('p','This is a preview for the first eligible week. The promise has not started yet.'));
  if(play&&p.pending)field.disabled=true;
  label.append(' ',field);
  output.setAttribute('role','status');
  const update=()=>{
    const r=outlook(p,play?field.valueAsNumber:field.checked);
    if(!r){output.textContent='Enter a whole number from 0 to 90.';return;}
    if(r.after===null){output.textContent='Evidence pending. No projection until this review can be verified.';return;}
    const format=n=>play?duration(n):n+(n===1?' week':' weeks');
    output.textContent='Still due · '+format(r.remaining)+'. Projected shortfall · '+format(r.after)+'. '+
      (!r.possible?'Even the remaining opportunities would fall short. Review the next remedy.':
       r.after===0?'The plan covers this window if the evidence is confirmed.':'Check the remaining '+period+' before you commit.');
  };
  field.oninput=update;
  box.append(label,output);
  const talk=node('details');
  talk.append(node('summary','Prepare a private conversation'),node('p',basic.misses>1?
    'Repeated shortfall. Explain the renewal risk and check the recorded decision.':
    basic.misses?'The last review fell short. Discuss the remedy before the next deadline.':
    'Review the agreed role and what remains in this window.'),
    node('p',play?'Choose between a place in the XI, minutes from the bench or a suitable loan. Only recorded eligible minutes count.':
      'Plan the agreed skill or check a loan with verified qualifying training. An unused reservation earns no credit.'));
  const note=node('textarea');note.maxLength=240;note.autocomplete='off';
  note.setAttribute('aria-label','Private preparation notes');
  talk.append(note,node('small','Only visible in this open report. Nothing is sent or saved.'));
  talk.ontoggle=()=>{if(!talk.open)note.value='';};
  box.ontoggle=()=>{if(!box.open){note.value='';talk.open=false;}};
  box.append(talk);
  update();
  return box;
}
