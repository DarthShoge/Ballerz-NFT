import {capacityPlan,roleOptions,roleTargets} from './role-capacity.js';

const el=id=>document.getElementById(id);
const labels={regular:'Regular',rotation:'Rotation',development:'Development'};
const positionNames={GK:'Goalkeeper',DF:'Defender',MF:'Midfielder',FW:'Forward'};
const cost=role=>role==='development'?'4 training weeks':roleTargets[role]+' minutes';
const fits=result=>[result.minutes,result.training].every(r=>r.assigned===r.required);
function fill(select,entries) {
  select.replaceChildren(...entries.map(([id,name])=>new Option(name,id)));
}
function windowText(row) {
  return (row.role==='development'?'Weeks ':'Fixtures ')+row.start+'–'+(row.start+5);
}
function totals(result) {
  return [[result.minutes,'league minutes'],[result.training,'sessions in distinct training weeks']]
    .filter(([r])=>r.required).map(([r,unit])=>r.assigned<r.required?
      r.assigned+' of '+r.required+' '+unit+' fit.':r.required+' '+unit+' planned.').join(' ');
}
try {
  const response=await fetch('/api/clubs');
  if (!response.ok) throw Error();
  const {clubs,defaults,formations,formationCoordinates,formationSlots}=await response.json();
  const drafts=new Map(clubs.map(c=>[c.id,{shape:'4-4-2',rows:[]}]));
  fill(el('club'),clubs.map(c=>[c.id,c.name]));
  fill(el('formation'),Object.keys(formations).map(name=>[name,name]));
  const squad=()=>clubs.find(c=>c.id===el('club').value).squad;
  const player=()=>squad().find(p=>p.id===el('player').value);
  const draft=()=>drafts.get(el('club').value);
  const plan=(rows,shape=draft().shape)=>capacityPlan(rows,formations[shape]);
  const role=()=>el('proposal').elements.role.value;
  const proposal=()=>({id:player().id,positions:[player().position],role:role(),start:el('start').valueAsNumber});

  function renderPitch() {
    const clubIndex=clubs.findIndex(club=>club.id===el('club').value);
    const shape=draft().shape,players=squad();
    const starters=defaults[clubIndex].xi.map(id=>players.find(p=>p.id===id));
    const ordered=[...starters,...players.filter(p=>!starters.includes(p))];
    const eleven=Object.keys(positionNames).flatMap(position=>
      ordered.filter(p=>p.position===position).slice(0,formations[shape][position]));
    const coordinates=formationCoordinates[shape],depths=coordinates.map(point=>point.x);
    const back=Math.min(...depths),front=Math.max(...depths);
    el('pitch-shape').textContent=shape;
    el('pitch').classList.toggle('side-1',clubIndex===1);
    el('shirts').replaceChildren();el('reserves').replaceChildren();
    for (const p of players) {
      const button=document.createElement('button');
      button.type='button';button.dataset.player=p.id;
      button.setAttribute('aria-controls','proposal');
      const index=eleven.indexOf(p);
      if (index===-1) {
        button.textContent=p.name+' · '+p.position;
        el('reserves').append(button);
      } else {
        const {x,y}=coordinates[index],slot=formationSlots[shape][index];
        button.className='footballer editable';
        button.classList.toggle('keeper',p.position==='GK');
        button.style.left=(7+y/68*86)+'%';
        button.style.bottom=(9+(x-back)/(front-back)*82)+'%';
        const shirt=document.createElement('span'),caption=document.createElement('span');
        shirt.className='shirt';shirt.textContent=p.number;
        caption.className='surname';caption.textContent=slot+' · '+p.name.split(' ').at(-1);
        button.append(shirt,caption);
        el('shirts').append(button);
      }
      button.setAttribute('aria-label',p.name+', '+(index===-1?p.position:formationSlots[shape][index]));
      button.onclick=()=>{
        if (el('player').value!==p.id) {
          el('player').value=p.id;
          changePlayer();
        }
        el('role-heading').focus();
      };
    }
    highlightPlayer();
  }
  function highlightPlayer() {
    for (const button of document.querySelectorAll('.formation-sheet [data-player]')) {
      const selected=button.dataset.player===el('player').value;
      button.classList.toggle('selected-player',selected);
      button.setAttribute('aria-pressed',String(selected));
    }
  }
  function evidence() {
    const {score,median,skills,roles}=roleOptions(player(),squad(),el('age').valueAsNumber);
    const previous=el('roles').querySelector(':checked')?.value;
    const selected=roles.includes(previous)?previous:roles[0];
    el('roles').replaceChildren();
    for (const value of roles) {
      const label=document.createElement('label'),input=document.createElement('input'),small=document.createElement('small');
      input.type='radio';input.name='role';input.value=value;input.checked=value===selected;
      small.textContent=cost(value);label.append(input,labels[value],small);el('roles').append(label);
    }
    el('basis').textContent=player().name+' averages '+score.toFixed(1)+'/20 across '+
      skills.map(s=>s.replace(/([A-Z])/g,' $1').toLowerCase()).join(', ')+'. '+
      (median===null?'There are no same-position teammates to compare.':'The same-position teammate median is '+median.toFixed(1)+'/20.')+
      ' A development role is available below the peer median, or at age 21 or younger below the leading peer.';
  }
  function feedback(state,title,detail) {
    el('capacity').dataset.state=state;el('fit').textContent=title;el('explanation').textContent=detail;
    el('add').disabled=state==='blocked' || state==='added';
  }
  function suggest(text,action) {
    const button=el('suggestion');
    button.hidden=false;button.textContent=text;button.onclick=()=>{action();preview();};
  }
  function preview() {
    const row=proposal(),rows=draft().rows,training=row.role==='development';
    el('suggestion').hidden=true;el('suggestion').onclick=null;
    el('period').textContent=training?'First training week':'Promise starts at fixture';
    el('window-range').textContent=el('start').validity.valid?'Review window: '+windowText(row).toLowerCase():'';
    if (!el('start').validity.valid || !el('age').validity.valid) {
      feedback('blocked','Check the scenario','Enter a starting period from 1 to 52 and a valid age if supplied.');
      return;
    }
    if (rows.some(p=>p.id===row.id && p.role===row.role && p.start===row.start)) {
      const existing=plan(rows);
      if (!fits(existing)) {
        feedback('blocked','Draft exceeds capacity',totals(existing)+' Change formation or remove a promise.');
        return;
      }
      feedback('added',player().name+' is in your draft','Choose another player to plan the next promise.');
      return;
    }
    try {
      const proposed=[...rows,row],result=plan(proposed);
      if (!fits(result)) {
        const gap=result.minutes.assigned<result.minutes.required?result.minutes:result.training;
        const unit=gap===result.minutes?'minutes':'training sessions';
        feedback('blocked',(gap.required-gap.assigned)+' '+unit+' short',gap.assigned+' of '+gap.required+' requested '+unit+' fit across the draft.');
        const alternative=Object.keys(formations).find(shape=>shape!==draft().shape && fits(plan(proposed,shape)));
        if (alternative) {
          suggest('Try '+alternative,()=>{
            el('formation').value=alternative;changeFormation();el('formation').focus();
          });
          return;
        }
        for (const option of el('roles').querySelectorAll('input')) {
          if (option.checked) continue;
          // A prior promise in another window can rule out switching between training and minutes.
          let candidate;
          try {candidate=plan([...rows,{...row,role:option.value}]);} catch {continue;}
          if (fits(candidate)) {
            suggest('Try '+labels[option.value]+' · '+cost(option.value),()=>{
              option.checked=true;option.focus();
            });
            break;
          }
        }
        return;
      }
      const tight=result.minutes.tight || result.training.tight;
      const detail=training?'One focused session in four distinct weeks.':
        roleTargets[row.role]+' league minutes over six eligible fixtures.';
      const keeperMinutes=proposed.filter(p=>p.positions.includes('GK') && p.start===row.start && p.role!=='development')
        .reduce((sum,p)=>sum+roleTargets[p.role],0);
      const fullKeeperWindow=!training && player().position==='GK' && keeperMinutes===540;
      feedback(tight?'tight':'fits',fullKeeperWindow?'Fits exactly':tight?'Fits with limited room':'Fits your plan',
        fullKeeperWindow?'Your goalkeepers use all 540 minutes in fixtures '+row.start+'–'+(row.start+5)+'.':detail);
    } catch(error) {feedback('blocked','Check the review window',error.message);}
  }
  function renderDraft() {
    const {rows}=draft();
    el('count').textContent=String(rows.length);el('empty').hidden=rows.length>0;
    el('summary').textContent=rows.length?totals(plan(rows)):'';
    el('promises').replaceChildren();
    for (const [index,row] of rows.entries()) {
      const p=squad().find(p=>p.id===row.id),li=document.createElement('li'),info=document.createElement('div');
      const name=document.createElement('strong'),meta=document.createElement('small'),remove=document.createElement('button');
      name.textContent=p.name;meta.textContent=labels[row.role]+' · '+cost(row.role)+' · '+windowText(row);
      info.append(name,meta);
      remove.type='button';remove.className='remove';remove.textContent='Remove';remove.setAttribute('aria-label','Remove '+p.name);
      remove.onclick=()=>{rows.splice(index,1);renderDraft();preview();el('player').focus();};
      li.append(info,remove);el('promises').append(li);
    }
  }
  function changeClub() {
    fill(el('player'),squad().map(p=>[p.id,p.name+' · '+positionNames[p.position]]));
    el('formation').value=draft().shape;el('age').value='';
    renderPitch();evidence();renderDraft();preview();
  }
  function changePlayer() {
    el('age').value='';highlightPlayer();evidence();preview();
  }
  function changeFormation() {
    draft().shape=el('formation').value;renderPitch();renderDraft();preview();
  }
  el('club').onchange=changeClub;
  el('player').onchange=changePlayer;
  el('age').oninput=()=>{evidence();preview();};
  el('roles').onchange=preview;el('start').oninput=preview;
  el('formation').onchange=changeFormation;
  el('proposal').onsubmit=event=>{
    event.preventDefault();preview();
    if (el('add').disabled) return;
    draft().rows.push(proposal());renderDraft();preview();
  };
  changeClub();el('load').hidden=true;el('planner').hidden=false;
} catch {el('load').textContent='The role planner could not load the squads. Refresh to try again.';}
