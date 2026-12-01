import {capacityPlan,roleOptions} from './role-capacity.js';

const el=id=>document.getElementById(id);
const descriptions={regular:'360 eligible league minutes over six fixtures.',rotation:'180 eligible league minutes over six fixtures.',
  development:'One relevant focused session in four distinct weeks of a six-week review.'};
const labels={regular:'Regular',rotation:'Rotation',development:'Development'};
function fill(select,entries) {
  select.replaceChildren(...entries.map(([id,name])=>new Option(name,id)));
}
try {
  const response=await fetch('/api/clubs');
  if (!response.ok) throw Error();
  const {clubs,formations}=await response.json();
  const drafts=new Map(clubs.map(club=>[club.id,[]]));
  const shapes=new Map(clubs.map(club=>[club.id,'4-4-2']));
  fill(el('club'),clubs.map(c=>[c.id,c.name]));
  fill(el('formation'),Object.keys(formations).map(name=>[name,name]));
  const squad=()=>clubs.find(c=>c.id===el('club').value).squad;
  const player=()=>squad().find(p=>p.id===el('player').value);
  const draft=()=>drafts.get(el('club').value);
  const plan=rows=>capacityPlan(rows,formations[el('formation').value]);
  function term() {
    const role=el('role').value;
    el('terms').textContent=descriptions[role];
    el('period').textContent=role==='development'?'First training week':'First eligible fixture';
  }
  function evidence() {
    const p=player(),{score,median,skills,roles}=roleOptions(p,squad(),el('age').valueAsNumber);
    const previous=el('role').value;
    fill(el('role'),roles.map(r=>[r,labels[r]]));
    if (roles.includes(previous)) el('role').value=previous;
    el('basis').textContent=p.name+' averages '+score.toFixed(1)+'/20 for '+skills.map(s=>s.replace(/([A-Z])/g,' $1').toLowerCase()).join(', ')+'. '+
      (median===null?'There is no same-position teammate for comparison.':'Same-position teammate median: '+median.toFixed(1)+'/20.')+
      ' The development option opens below the peer median, or at age 21 or younger below the leading peer.';
    term();
  }
  function describe(result) {
    const parts=[];
    for (const [key,unit] of [['minutes','league minutes'],['training','focused sessions in distinct player-weeks']]) {
      const {required,assigned,tight}=result[key];
      if (required) {
        parts.push(assigned+' of '+required+' '+unit+' fit.');
        if (tight) parts.push(key==='training'?'There is too little room for every player to train in one additional week.':
          'There is too little room for every player to receive one additional minute.');
      }
    }
    return parts.join(' ');
  }
  function render() {
    const rows=draft();
    el('summary').textContent=rows.length?describe(plan(rows)):'No promises in this draft.';
    el('promises').replaceChildren();
    for (const [index,row] of rows.entries()) {
      const li=document.createElement('li'),p=squad().find(p=>p.id===row.id),button=document.createElement('button');
      li.append(p.name+' · '+labels[row.role]+' · '+(row.role==='development'?'weeks ':'fixtures ')+row.start+'–'+(row.start+5)+' ');
      button.type='button';button.textContent='Remove';button.setAttribute('aria-label','Remove '+p.name);
      button.onclick=()=>{rows.splice(index,1);el('feedback').textContent='';render();};
      li.append(button);el('promises').append(li);
    }
  }
  function changeClub() {
    fill(el('player'),squad().map(p=>[p.id,p.name+' · '+p.position]));
    el('formation').value=shapes.get(el('club').value);
    el('age').value='';el('feedback').textContent='';evidence();render();
  }
  el('club').onchange=changeClub;
  el('player').onchange=()=>{el('age').value='';evidence();};
  el('age').oninput=evidence;el('role').onchange=term;
  el('formation').onchange=()=>{
    shapes.set(el('club').value,el('formation').value);
    el('feedback').textContent='';render();
  };
  el('proposal').onsubmit=event=>{
    event.preventDefault();
    try {
      const p=player(),proposal={id:p.id,positions:[p.position],role:el('role').value,start:el('start').valueAsNumber};
      const result=plan([...draft(),proposal]);
      if ([result.minutes,result.training].some(r=>r.assigned<r.required)) {
        const alternative=Object.entries(formations).find(([,shape])=>{
          const {minutes,training}=capacityPlan([...draft(),proposal],shape);
          return minutes.assigned===minutes.required && training.assigned===training.required;
        });
        el('feedback').textContent='This proposal does not fit the selected plan. '+describe(result)+
          (alternative?' Try '+alternative[0]+', which has room for these promises.':'');
        return;
      }
      draft().push(proposal);render();el('feedback').textContent='Added '+p.name+' to the draft.';
    } catch(error) {el('feedback').textContent=error.message;}
  };
  changeClub();el('load').hidden=true;el('planner').hidden=false;
} catch {el('load').textContent='The role planner could not load the squads. Refresh to try again.';}
