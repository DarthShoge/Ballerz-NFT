import {skillLine} from './rating-bar.js';
import {capacityPlan,roleOptions,roleTargets,windowText} from './role-capacity.js';
import {workspace,signClubAction,Unconfirmed} from './club-workspace.js';
import {formationPlayers,validPlan} from './club-plan.js';
import {playerForm,readReport} from './club-form.js';
import {clubNavigation} from './club-navigation.js';
import {squadPath,plannerPath,marketPath} from './squad-links.js';
import {destination} from './manager-context.js';
import {localTime} from './club-time.js';
import {reviewPromise} from './promise-review.js';

const el=id=>document.getElementById(id);
const labels={regular:'Regular',rotation:'Rotation',development:'Development'};
const positionNames={GK:'Goalkeeper',DF:'Defender',MF:'Midfielder',FW:'Forward'};
const cost=role=>role==='development'?'4 training weeks':roleTargets[role]+' minutes';
const fits=result=>[result.minutes,result.training].every(r=>r.assigned===r.required);
function fill(select,entries) {
  select.replaceChildren(...entries.map(([id,name])=>new Option(name,id)));
}
function totals(result) {
  return [[result.minutes,'league minutes'],[result.training,'sessions in distinct training weeks']]
    .filter(([r])=>r.required).map(([r,unit])=>r.assigned<r.required?
      r.assigned+' of '+r.required+' '+unit+' fit.':r.required+' '+unit+' planned.').join(' ');
}
try {
  const practice=new URLSearchParams(location.search).get('practice')==='1' && ['', '#draft'].includes(location.hash);
  const response=await fetch(practice?'/api/clubs':'/api/formations',{cache:'no-store'});
  if(!response.ok)throw Error('Could not load formations. Please refresh.');
  const catalog=await response.json();
  const {defaults,formationCoordinates,formationSlots,tactics}=catalog;
  const context=practice?null:await workspace();
  const club=context?.club,team=club?.squad,saved=team?.rolePlan;
  const clubs=practice?catalog.clubs:[{id:club.id,name:club.name,squad:team.players}];
  const formations=practice?catalog.formations:Object.fromEntries(Object.entries(catalog.formations)
    .filter(([,shape])=>formationPlayers(team.players,shape).length===11));
  if(!Object.keys(formations).length)throw Error('Too few available players for a full XI. Check cover in Club office.');
  const drafts=new Map(clubs.map(c=>[c.id,{shape:saved?.formation??(formations['4-4-2']?'4-4-2':Object.keys(formations)[0]),
    xi:saved?.xi,rows:(saved?.promises??[]).map(row=>({...row,positions:[c.squad.find(p=>p.id===row.id).position],events:[]}))}]));
  if(club){
    clubNavigation(el('team-nav'),club,plannerPath);
    el('intro').textContent=club.name+' · '+club.role+' · '+team.players.length+' registered players';
    el('role-heading').textContent='Player role · Draft';
    el('pitch').setAttribute('aria-label','Club starting eleven');
    el('club').disabled=true;
    el('tactic-field').hidden=false;
    fill(el('tactic'),Object.entries(tactics).map(([id,t])=>[id,t.label]));
    el('tactic').value=saved?.tactic??'balanced';
    el('age').disabled=true;
    el('age').previousElementSibling.textContent='Registered age';
    el('save-bar').hidden=false;
    el('draft-note').textContent='Save the club plan to share the XI and draft roles with your manager. Reviews below are practice only.';
    el('saved').textContent=team.planStale?'Availability changed. Rebuild your plan.':saved?
      'Saved '+localTime(saved.savedAt):'New friendlies and unsigned team sheets start with your saved XI. No contracts change.';
    el('view-draft').onclick=e=>{e.preventDefault();el('draft').scrollIntoView();};
    el('reload').onclick=()=>location.reload();
  }else el('intro').textContent='Practice · Demo squads. Drafts stay in this tab.';
  let reviewing=null;
  const fixtureOutcomes={played:'League fixture played','own-forfeit':'Own avoidable forfeit (fit player)',
    injury:'Verified injury absence',opponent:'Fixture lost to opponent',service:'Fixture lost to service outage'};
  const trainingOutcomes={trained:'Completed relevant focused training',untrained:'No relevant session completed',
    injury:'Verified injury prevented all training'};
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
    const eleven=formationPlayers(players,formations[shape],draft().xi??(practice?defaults[clubIndex].xi:[]));
    draft().xi=eleven.map(p=>p.id);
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
        button.textContent=p.name+' · '+p.position+(p.unavailable?' · '+p.unavailable:'');
        el('reserves').append(button);
      } else {
        const {x,y}=coordinates[index],slot=formationSlots[shape][index];
        button.className='footballer editable';
        button.classList.toggle('keeper',p.position==='GK');
        button.style.left=(7+y/68*86)+'%';
        button.style.bottom=(9+(x-back)/(front-back)*82)+'%';
        const shirt=document.createElement('span'),caption=document.createElement('span');
        shirt.className='shirt';shirt.textContent=p.number;
        caption.className='surname';
        if(club){
          const position=document.createElement('span');
          position.className='pitch-slot';position.textContent=slot;
          caption.append(position,p.name.split(' ').at(-1));
        }else caption.textContent=slot+' · '+p.name.split(' ').at(-1);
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
  function selectedPlace(){
    const p=player(),{xi,shape}=draft(),index=xi.indexOf(p.id);
    const choices=xi.map((id,i)=>[squad().find(x=>x.id===id),i]).filter(([x])=>x.position===p.position);
    fill(el('swap'),[...(index<0?[['','Reserve']]:[]),...choices.map(([x,i])=>[String(i),formationSlots[shape][i]+' · '+x.name])]);
    el('swap').value=index<0?'':String(index);
    el('swap-field').hidden=!!p.unavailable;
    el('swap').onchange=()=>{
      if(el('swap').value==='')return;
      const next=Number(el('swap').value);
      if(index>=0)xi[index]=xi[next];
      xi[next]=p.id;
      renderPitch();selectedPlace();changed();
    };
    el('player-form').replaceChildren(playerForm(club,p.id));
    const links=el('plan-links');
    links.hidden=false;
    links.replaceChildren(...[['Player profile',squadPath(club.id,p.id)],['Transfer status',marketPath(club.id,p.id)],
      ['Team sheet',destination(club,'squad')]].map(([textContent,href])=>Object.assign(document.createElement('a'),{href,textContent})));
    history.replaceState(null,'',plannerPath(club.id,p.id));
  }
  function changed(){
    if(!club)return;
    el('saved').textContent=['selection','both'].includes(team.assistant)?
      'Unsaved changes · The assistant will pick the XI in your saved shape. Turn off XI selection in the Staff Room to start with your own picks.':
      'Unsaved changes · Save to use this plan in your next match.';
    el('save').disabled=!fits(plan(draft().rows));
    if(el('save').disabled)el('saved').textContent='Change formation or remove a promise to fit available minutes and training.';
  }
  async function save(){
    const {shape:formation,xi,rows}=draft();
    const promises=rows.map(({id,role,start})=>({id,role,start}));
    const tactic=el('tactic').value;
    if(!validPlan(squad(),{formation,xi,promises,tactic},formations,tactics)){
      el('saved').textContent='Review your XI and draft roles before saving.';
      return;
    }
    el('planner').inert=true;
    el('saved').textContent='Check the XI and roles in Solflare. This saves a plan only.';
    try{
      await signClubAction(context.data,club,'squadPlan',{version:team.version,formation,tactic,xi:xi.join(','),promises});
      location.reload();
    }catch(e){
      el('planner').inert=false;
      el('saved').textContent=e.message;
      el('saved').scrollIntoView({block:'nearest'});
      el('reload').hidden=false;
      if(e instanceof Unconfirmed){
        el('save').hidden=true;
        el('back-save').hidden=true;
        document.querySelector('.planner-grid').inert=true;
        document.querySelector('.team-bar').inert=true;
        el('from-report').inert=true;
      }
    }
  }
  function evidence(selectExisting=false) {
    if(club){el('age').value=player().age;selectedPlace();}
    const {score,median,skills,roles}=roleOptions(player(),squad(),el('age').valueAsNumber);
    const existing=club && selectExisting && draft().rows.find(row=>row.id===player().id);
    if(existing)el('start').value=existing.start;
    else if(club && selectExisting)el('start').value='1';
    const previous=existing?.role??el('roles').querySelector(':checked')?.value;
    const selected=roles.includes(previous)?previous:roles[0];
    el('roles').replaceChildren();
    for (const value of roles) {
      const label=document.createElement('label'),input=document.createElement('input'),small=document.createElement('small');
      input.type='radio';input.name='role';input.value=value;input.checked=value===selected;
      small.textContent=cost(value);label.append(input,labels[value],small);el('roles').append(label);
    }
    const drafted=!!player().draftAttributes;
    if(player().assessment?.ranges){
      el('basis').replaceChildren(player().name,...skills.map(k=>skillLine(k,player().assessment.ranges[k].join('–'))),
        'Available roles are checked against the full squad.');
      return;
    }
    const scale=n=>(n*5).toFixed(1)+'/100';
    el('basis').textContent=player().name+(drafted?' ('+player().profile+')':'')+' averages '+scale(score)+' across '+
      skills.map(s=>s.replace(/([A-Z])/g,' $1').toLowerCase()).join(', ')+'. '+
      (median===null?'There are no same-position teammates to compare.':'The same-position teammate median is '+scale(median)+'.')+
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
    if(player().unavailable){feedback('blocked','Unavailable',player().unavailable);return;}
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
      remove.onclick=()=>{rows.splice(index,1);renderDraft();preview();changed();el('player').focus();};
      const actions=document.createElement('div'),review=document.createElement('button');
      actions.className='promise-actions';
      review.type='button';review.className='plain';review.textContent='Review';
      review.setAttribute('aria-label','Review '+p.name+' · '+windowText(row));
      review.onclick=()=>{
        reviewing=row;
        fill(el('review-outcome'),Object.entries(row.role==='development'?trainingOutcomes:fixtureOutcomes));
        el('review-minutes').value='';
        renderReview();el('review-heading').focus();
      };
      actions.append(review,remove);li.append(info,actions);el('promises').append(li);
    }
    if (!rows.includes(reviewing)) reviewing=null;
    renderReview();
  }
  function renderReview() {
    el('promise-review').hidden=!reviewing;
    if (!reviewing) {
      for (const id of ['review-heading','review-period','review-progress','review-history','review-evidence','review-outcome']) {
        el(id).replaceChildren();
      }
      el('review-minutes').value='';
      return;
    }
    const {role,events,start,id}=reviewing,training=role==='development';
    const report=reviewPromise(role,events),unit=training?'training weeks':'minutes',period=training?'Week':'Fixture';
    const outcomes=training?trainingOutcomes:fixtureOutcomes;
    el('review-heading').textContent=squad().find(p=>p.id===id).name+' · '+labels[role]+' review';
    el('review-period').textContent=period+' '+(start+events.length)+' outcome';
    const played=el('review-outcome').value==='played';
    el('minutes-field').hidden=!played;el('review-minutes').disabled=!played;
    el('record-period').textContent=training?'Record week':'Record fixture';
    el('undo-period').disabled=events.length===0;
    let concern='';
    if (report.misses>=2) concern='Remedy missed. Concern remains open. ';
    else if (report.misses===1) concern='Concern open. Remedy in progress. ';
    else if (report.windows.at(-2)?.met===false) concern='Concern cleared. ';
    el('review-progress').textContent=concern+report.credit+' of '+report.target+' '+unit+
      ' credited. Next review after '+(6-report.eligible)+' more eligible '+(training?'week':'fixture')+(report.eligible===5?'':'s')+'.';
    el('review-history').replaceChildren(...report.windows.map(({met,credit})=>{
      const item=document.createElement('li');
      item.textContent=(met?'Target met':'Target missed')+' · '+credit+' of '+report.target+' '+unit+'.';
      return item;
    }));
    el('review-evidence').replaceChildren(...events.map(({kind,minutes},index)=>{
      const item=document.createElement('li');
      item.textContent=period+' '+(start+index)+' · '+outcomes[kind]+(kind==='played'?' · '+minutes+' minutes':'');
      return item;
    }));
  }
  el('review-outcome').onchange=renderReview;
  el('review-form').onsubmit=event=>{
    event.preventDefault();
    if (!reviewing) return;
    const kind=el('review-outcome').value;
    reviewing.events.push(kind==='played'?{kind,minutes:el('review-minutes').valueAsNumber}:{kind});
    el('review-minutes').value='';renderReview();
  };
  el('undo-period').onclick=()=>{if (reviewing) {reviewing.events.pop();renderReview();}};
  function changeClub() {
    fill(el('player'),squad().map(p=>[p.id,p.name+' · '+positionNames[p.position]]));
    el('formation').value=draft().shape;el('age').value='';
    if(context?.player)el('player').value=context.player.id;
    renderPitch();evidence(true);renderDraft();preview();
  }
  function changePlayer() {
    el('age').value='';highlightPlayer();evidence(true);preview();
  }
  function changeFormation() {
    draft().shape=el('formation').value;renderPitch();renderDraft();preview();
    if(club){selectedPlace();changed();}
  }
  el('club').onchange=changeClub;
  el('player').onchange=changePlayer;
  el('age').oninput=()=>{evidence();preview();};
  el('roles').onchange=preview;el('start').oninput=preview;
  el('formation').onchange=changeFormation;
  el('proposal').onsubmit=event=>{
    event.preventDefault();preview();
    if (el('add').disabled) return;
    draft().rows.push({...proposal(),events:[]});renderDraft();preview();changed();
  };
  if(club){
    const suggestion=team.suggestedXI;
    if(suggestion && validPlan(team.players,suggestion,formations,tactics)){
      const apply=document.createElement('button');
      apply.type='button';
      apply.textContent='Try assistant XI · '+suggestion.formation+' · '+tactics[suggestion.tactic].label;
      apply.onclick=()=>{
        draft().xi=[...suggestion.xi];
        el('formation').value=suggestion.formation;
        el('tactic').value=suggestion.tactic;
        changeFormation();
      };
      el('draft-note').after(apply);
    }
    el('save').onclick=save;
    el('back-save').hidden=false;
    el('back-save').onclick=()=>{el('save').scrollIntoView({block:'center'});el('save').focus();};
    el('tactic').onchange=changed;
    addEventListener('hashchange',()=>location.reload());
  }
  // Fetch only our own saved lineup. No names, selections, ratings or
  // commands come from the link. Show the current plan until the user acts.
  const source=new URLSearchParams(location.hash.slice(1));
  if(club && (source.has('kind') || source.has('fixture'))){
    const note=el('report-note'),reuse=el('reuse');
    el('from-report').hidden=false;
    try{
      const record=await readReport(club,context.data.wallet,source);
      const {formation,tactic,xi}=record;
      const fitsNow=()=>validPlan(squad(),{formation,tactic,xi,
        promises:draft().rows.map(({id,role,start})=>({id,role,start}))},formations,tactics);
      const unavailable='This XI no longer fits your available players or draft roles. Your plan is unchanged.';
      if(!fitsNow())note.textContent=unavailable;
      else{
        note.textContent='vs '+record.opponent+' · '+localTime(record.at)+' · '+formation+' · '+tactics[tactic].label+
          '. Replace the draft lineup and style only. Your role promises stay in place.';
        reuse.hidden=false;
        reuse.onclick=()=>{
          if(!fitsNow()){note.textContent=unavailable;return;}
          draft().xi=[...xi];
          el('formation').value=formation;
          el('tactic').value=tactic;
          changeFormation();
          note.textContent='Starting XI loaded from the match against '+record.opponent+'. Review before saving.';
          reuse.hidden=true;
          el('formation').focus();
        };
      }
    }catch{
      note.textContent='This match report is unavailable. Your plan is unchanged.';
    }
  }
  changeClub();el('load').hidden=true;el('planner').hidden=false;
} catch(e) {
  el('planner').hidden=true;
  el('load').textContent=e.message||'The role planner could not load the squads. Refresh to try again.';
}
addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
