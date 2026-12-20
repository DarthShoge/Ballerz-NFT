import {signClubAction} from './club-workspace.js';

export function staffPanel(data,club){
  const panel=document.createElement('details');
  panel.className='staff';
  const {assistant:mode,recruitment}=club.squad;
  const title=document.createElement('summary');
  const choices={off:'No assistant',scout:'Scouting only',selection:'Scouting and XI',training:'Scouting and training',both:'Scouting, XI and training'};
  title.textContent='Assistant manager · '+choices[mode];
  const help=document.createElement('p');
  help.textContent='Free this season. Get potential estimates for your recruits. You can also delegate team selection and focused training.';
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
  const button=document.createElement('button');
  button.type='button';button.className='solid';
  select.onchange=()=>{
    button.disabled=select.value===mode;
    button.textContent=select.value==='off'?'Dismiss assistant':mode==='off'?'Hire assistant':'Update duties';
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
    }
  };
  panel.append(title,help,duties,label,button,status);
  return panel;
}
