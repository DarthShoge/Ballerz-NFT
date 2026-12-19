export const skillLabel=k=>k==='firstTouch'?'First touch':k[0].toUpperCase()+k.slice(1);
const weight=p=>p.remaining>1?'100%':p.remaining===1?'50% if the earlier session completes':'no sessions left';
export function bookingPreview({team,primary,backup,skill,other,repeat}){
  const block=!team.available?'No club sessions left.':!primary.remaining?'This player has no sessions left.':
    primary.absence==='Transfer pending'?'Wait for the transfer decision.':'';
  const choice=(p,s)=>p.name+' · '+skillLabel(s)+' · '+weight(p);
  const preview=[choice(primary,skill)];
  preview.push(backup?'Backup · '+choice(backup,other):'No backup · Release the session if unavailable');
  preview.push(repeat?'Repeat each game week until stopped or control changes.':'This week only.');
  if(block)preview.push(block);
  else{
    preview.push('After booking · '+(team.available-1)+' of 6 club sessions and '+(primary.remaining-1)+' of 2 for '+primary.name+' left.');
    if(primary.absence)preview.push(backup?'If still unavailable, the backup must be eligible when training runs.':'Will skip if still unavailable.');
    if(primary.ability===null)preview.push('Workload only until a verified assessment arrives.');
  }
  return {block,preview};
}

export function progress(team,week){
  const count=state=>team.report.filter(r=>r.week===week && state.includes(r.status)).length;
  return [count(['completed'])+' completed',count(['reserved'])+' reserved',
    count(['skipped','cancelled','released'])+' unused',team.plans.filter(p=>p.repeat).length+' repeating'];
}

export function reportLine(r,delay,when){
  const focus=skillLabel(r.skill),primary=r.plannedName+' · '+skillLabel(r.plannedSkill);
  const status={reserved:'Reserved',completed:'Completed',skipped:'Skipped',released:'Released',cancelled:'Cancelled'}[r.status];
  const title=r.name+' · '+focus;
  const details=[];
  if(r.status==='reserved')details.push('Due from '+when(r.createdAt+delay));
  else if(r.status!=='completed')details.push(r.note);
  else{
    if(r.backupUsed)details.push('Covered for '+primary+' ('+r.note.split(' · ')[0]+')');
    details.push('Session weight '+r.weight+'%');
    if(r.gain===null)details.push('Workload recorded. Waiting for a verified ability reading.');
    else{
      const technical=r.drafted?(r.skillGain/200).toFixed(3)+' / 100':(r.skillGain/1000).toFixed(3)+' / 20';
      details.push(focus+' +'+technical+' · Ability +'+(r.gain/1000).toFixed(3)+' / 1,000');
    }
  }
  return {title,status,details};
}
