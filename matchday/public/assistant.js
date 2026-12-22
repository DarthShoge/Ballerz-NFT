import {signClubAction} from './club-workspace.js';
import {specialistPanel} from './specialists.js';
import {label as skillName} from './player-ratings.js';
import {plannerPath,trainingPath} from './squad-links.js';

export function scoutBrief(options,keys){
  if(!options.length || !options.every(p=>p.range))return '';
  const score=p=>keys.reduce((sum,k)=>sum+Math.round(p.attributes[k]*5),0);
  const best=Math.max(...options.map(score));
  const leaders=options.filter(p=>score(p)===best);
  return 'Scout · '+leaders.map(p=>p.name).join(' and ')+(leaders.length===1?' leads':' tie')+
    ' on combined '+keys.map(k=>skillName(k).toLowerCase()).join(' and ')+
    ' in this tier. Potential ranges are estimates.';
}

export function focusReason(focus){
  if(!focus)return 'Assistant manager';
  return (focus.development?'Development priority. ':'')+
    (focus.equal?'Level with ':'Lower than ')+skillName(focus.other).toLowerCase()+' at selection.';
}

export function staffPanel(data,club,work,week){
  const panel=document.createElement('details');
  panel.className='staff';
  const {assistant:mode,recruitment}=club.squad;
  const title=document.createElement('summary');
  const choices={off:'No assistant',scout:'Scouting only',selection:'Scouting and XI',training:'Scouting and training',both:'Scouting, XI and training'};
  title.textContent='Staff Room · '+choices[mode];
  const help=document.createElement('p');
  help.textContent='Assistant manager · 0 BB this season. Compare draft recruits and estimate potential. The assistant cannot spend funds or kick off.';
  const duties=document.createElement('p');
  duties.textContent='Selection sets the starting XI for new fixtures in your saved shape. You can edit it before kickoff. Training fills spare sessions each game week with up to six different players. Existing plans take priority.';
  const label=document.createElement('label');
  label.textContent='Duties ';
  const select=document.createElement('select');
  for(const [value,text] of Object.entries(choices))select.add(new Option(text,value));
  select.value=mode==='off'?'scout':mode;
  label.append(select);
  const status=document.createElement('p');
  status.setAttribute('role','status');
  const change=document.createElement('p');
  change.setAttribute('role','status');
  const training=choice=>['training','both'].includes(choice);
  const button=document.createElement('button');
  button.type='button';button.className='solid';
  select.onchange=()=>{
    button.disabled=select.value===mode;
    button.textContent=select.value==='off'?'Dismiss assistant':mode==='off'?'Hire assistant':'Update duties';
    change.textContent=button.disabled?'':select.value==='off'?
      'Dismissal stops future assistant work. Your saved XI and manual training plans stay in place.'+
        (training(mode)?' Pending assistant slots can take up to 30 seconds to clear in Training.':''):
      training(select.value)?'Training checks for spare slots every 15 seconds. Review pending sessions in Training.':'';
  };
  select.onchange();
  button.onclick=async()=>{
    select.disabled=button.disabled=true;status.textContent='Review duties in your club wallet.';
    try{
      await signClubAction(data,club,'squadAssistant',{version:club.squad.version,season:recruitment.season,mode:select.value});
      location.reload();
    }catch(e){
      const link=document.createElement('a');
      link.href=location.href;link.textContent='Reload club';
      link.onclick=e=>{e.preventDefault();location.reload();};
      status.replaceChildren(e.message+' ',link);
      link.focus();
    }
  };
  panel.append(title,help,duties);
  if(club.facilities?.staff)panel.append(Object.assign(document.createElement('a'),{
    href:'/facilities.html?staff#'+club.id,textContent:'Recruit coaches and scouts'}));
  const contract=club.squad.scoutContract;
  if((mode!=='off'||contract) && club.squad.scoutGrade){
    const grade=document.createElement('p');
    grade.textContent='Scouting grade · '+skillName(club.squad.scoutGrade)+
      (contract?' · Amadou Diallo · '+contract.qualification+' until '+new Date(contract.end).toLocaleString():' · Assistant');
    panel.append(grade);
  }
  if(club.role==='owner')panel.append(label,change,button,status);
  else panel.append('The owner manages appointments.');
  if(club.role==='owner' && club.specialists){
    panel.append(specialistPanel(data,club,work));
    if(club.specialists.spent)panel.open=true;
  }
  const add=(tag,text,href)=>{
    const element=document.createElement(tag);
    element.textContent=text;
    if(href)element.href=href;
    panel.append(element);
  };
  if(club.role==='owner' && club.coachMarket)add('a','Retired coaches and rentals','/club.html#coaches-'+club.id);
  if(club.squad.active && ['selection','both'].includes(mode)){
    const plan=club.squad.suggestedXI;
    if(plan){
      add('h3','Suggested XI · '+plan.formation+' · '+plan.tactic);
      add('p','I weighed role skills, match sharpness and fatigue. Two strengths for each pick are shown below.');
      plan.xi.forEach((id,i)=>{
        const {slot,strengths}=plan.reasons[i];
        add('p',slot+' · '+club.squad.players.find(p=>p.id===id).name+' — '+strengths.map(skillName).join(', '));
      });
    }else add('p','Too few eligible players for this shape. Review cover or change formation.');
    add('p','To change a pick, try the assistant XI in the role planner, select a reserve and choose a starting place. Turn off XI selection to use your saved team for new fixtures.');
    add('a','Review in role planner',plannerPath(club.id));
  }
  if(club.squad.active && ['training','both'].includes(mode)){
    add('h3','Focused training');
    add('p','Development roles come first. Cancel a pending session in Training to use the slot yourself.');
    const sessions=work?.report.filter(r=>r.assistant && !r.specialist && r.week===week)??[];
    for(const r of sessions)add('p',r.name+' · '+skillName(r.skill)+' · '+r.status+'. '+
      focusReason(r.focus));
    if(!sessions.length)add('p',work?'No assistant sessions recorded yet this week. Training checks for spare slots every 15 seconds.':'Training report unavailable.');
    add('a','Manage training',work?.players.length?trainingPath(club.id,work.players[0].mint):'/weekly.html');
  }
  return panel;
}
