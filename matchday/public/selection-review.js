import {withBar} from './rating-bar.js';
import {phaseSlot,phases} from './role-selection.js';
import {marketPath} from './squad-links.js';
import {friendlyPath} from './club-calendar.js';

const skills={
  GK:['handling','reflexes','oneOnOnes','passing','decisions'],
  DF:['tackling','positioning','aerial','pace','passing'],
  MF:['passing','vision','stamina','workRate','tackling'],
  FW:['finishing','offBall','pace','firstTouch','aerial']
};
const label=k=>k==='offBall'?'Off the ball':k==='oneOnOnes'?'One on ones':
  k[0].toUpperCase()+k.slice(1).replace(/[A-Z]/g,c=>' '+c.toLowerCase());

export function compareLines(players,form){
  const role=players[0].position;
  const lines=skills[role].map(k=>[label(k),...players.map(p=>
    p.assessment?.ranges?.[k]?.join('–')??(Number.isFinite(p.attributes?.[k])?Math.round(p.attributes[k]*5):'—'))]);
  const logs=players.map(p=>form.flatMap(g=>g.players.filter(q=>q.id===p.id)));
  lines.push(['Minutes',...logs.map(rows=>rows.length?rows.reduce((sum,r)=>sum+r.minutes,0):'—')],
    ['Avg. rating',...logs.map(rows=>rows.length?(rows.reduce((sum,r)=>sum+r.rating,0)/rows.length).toFixed(1):'—')]);
  return lines;
}
export function roleBrief(catalog,plan,id){
  return Object.entries(phases).map(([phase,label])=>{
    const slot=phaseSlot(catalog,plan.formation,plan.defensiveFormation,plan.xi.indexOf(id),phase);
    const choices=catalog.roleOptions[slot.formation][slot.index][phase];
    const role=choices.find(r=>r.id===plan.playerRoles?.[id]?.[phase])??choices[0];
    return {phase,label,position:catalog.formationSlots[slot.formation][slot.index],role,shape:slot.formation};
  });
}
export function carryDecision(plan,player,pair,available){
  if(!available.includes(player) || ![pair.chosen,pair.alternative].includes(player))return null;
  const out=player===pair.chosen?pair.alternative:pair.chosen;
  if(plan.xi.includes(player))return {player};
  return plan.xi.includes(out)?{out,player}:null;
}

// Only the XI, shapes and preset were saved with this fixture's comparison.
// Check the live note again before replacing a local draft on another device.
export function savedSelection(data,model,catalog){
  const club=model.clubs[model.side],plan=data.note?.plan;
  if(!plan || data.club!==club.id || data.fixture!==model.id || data.locked || data.finished ||
    model.teamSheetLocked || model.live || model.result || !Array.isArray(data.available) ||
    !Array.isArray(plan.xi)||plan.xi.length!==11||new Set(plan.xi).size!==11 ||
    !Object.hasOwn(catalog.formations,plan.formation)||!Object.hasOwn(model.tactics,plan.tactic) ||
    (plan.defensiveFormation!==null && plan.defensiveFormation!=='same' &&
      !Object.hasOwn(catalog.formations,plan.defensiveFormation)))return null;
  const players=plan.xi.map(id=>club.squad.find(p=>p.id===id));
  if(players.some(p=>!p||p.cover||p.unavailable||!data.available.includes(p.id))||
    !Object.entries(catalog.formations[plan.formation]).every(([pos,n])=>players.filter(p=>p.position===pos).length===n))return null;
  return {xi:[...plan.xi],formation:plan.formation,defensiveFormation:plan.defensiveFormation,tactic:plan.tactic};
}

const node=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
function group(cls,...children){
  const div=node('div','',cls);div.append(...children);return div;
}
function button(text,onclick,primary=false){
  return Object.assign(node('button',text,primary?'primary':'secondary'),{type:'button',onclick});
}
function link(text,href){return Object.assign(node('a',text,'secondary'),{href});}
function options(label,rows,selected,onchange){
  const field=node('label',label);
  const select=node('select');
  for(const p of rows)select.add(new Option(p.name,p.id,false,p.id===selected));
  select.onchange=()=>onchange(select.value);field.append(select);
  return field;
}
function evidence(line,p){
  if(!line)return node('p','Waiting for the official match report.');
  const r=line.appearance;
  const title=line.started?'Started':r?'Came on':'No appearance';
  return group('evidence',node('h3',p.name),node('b',title),
    ...line.substitutions.map(s=>node('p',(s.on?'On':'Off')+' at '+s.minute+(s.added?'+'+s.added:'')+'′')),
    node('p',r?r.minutes+' minutes · '+r.rating.toFixed(1)+' rating':'No performance recorded'),
    ...(r?[node('p',r.goals+' goals · '+r.assists+' assists · '+r.shots+' shots · '+r.saves+' saves')]:[]));
}

// A separate modal survives the normal one-second refresh of the match view.
// All writes recheck the current roster, manager appointment and sheet lock.
import {roleDraft} from './role-outlook.js';
export async function openSelection({model,plan,catalog,starter,alternative=null,pitch,apply,restore,valid,trigger}){
  const club=model.clubs[model.side],fixture=model.id;
  const url='/api/selection?'+new URLSearchParams({club:club.id,fixture});
  const find=id=>club.squad.find(p=>p.id===id);
  const modal=node('dialog','','comparison-room');
  modal.setAttribute('aria-labelledby','compare-title');
  const title=node('h2',model.result?'Selection review':'Compare starters');title.id='compare-title';
  const close=button('Close',()=>modal.close());
  const main=group('selection-body',node('p','Opening private notes…'));
  modal.append(group('selection-heading',title,close),main);
  document.body.append(modal);
  modal.onclose=()=>{
    modal.remove();
    // Native dialogs restore focus synchronously. Only repair lost focus
    // when a redraw removed the trigger. Respect any newer keyboard choice.
    if(document.activeElement!==document.body)return;
    (trigger.isConnected?trigger:document.querySelector('[data-action="comparison"]'))?.focus({preventScroll:true});
  };
  modal.showModal();
  async function request(body){
    const res=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    if(!res.ok)throw Error();
    const data=await res.json();
    if(data.club!==club.id || data.fixture!==fixture)throw Error();
    return data;
  }
  function retry(){
    main.replaceChildren(node('p','Reload to check your saved comparison, current squad and sheet lock before trying again.'),
      button('Reload match',()=>location.reload()));
  }
  let data;
  try{data=await request();}catch{retry();return;}
  if(!modal.open)return;
  const {note,previous,available}=data;
  if(data.locked || model.result){
    if(!note){main.replaceChildren(node('p','No comparison was saved before the team sheet locked.'));return;}
    main.replaceChildren(node('small','Your private decision'),node('h3',find(note.chosen).name+' over '+find(note.alternative).name),
      node('p',note.reason),node('p','Draft · '+note.plan.formation+' · '+note.plan.xi.map(id=>find(id).name).join(', ')),
      group('selection-evidence',...[note.chosen,note.alternative].map((id,i)=>evidence(data.evidence?.[i],find(id)))),
      node('p','The next open team sheet lets you keep or reverse the choice if both players are still available.'),
      link('Back to club','/'));
    return;
  }
  const active=plan.xi.map(find);
  const bench=p=>club.squad.filter(q=>!plan.xi.includes(q.id) && q.position===p.position && available.includes(q.id));
  const choices=active.filter(p=>p && available.includes(p.id) && bench(p).length);
  let first=choices.find(p=>p.id===starter)??choices[0];
  const thread=note??previous;
  const earlier=group('prior-note');
  if(thread){
    const left=find(thread.chosen),right=find(thread.alternative);
    earlier.append(node('b',note?'Your saved choice':'Previous decision'),node('p',thread.reason));
    if(previous&&!note)earlier.append(link('View evidence',friendlyPath({id:previous.fixture})+'#selection'));
    for(const [p,label] of [[left,'Keep'],[right,'Revert to']]){
      const move=p && carryDecision(plan,p.id,thread,available);
      if(move)earlier.append(button(label+' '+p.name,()=>{
        if(!valid())return retry();
        if(move.out)apply(move.out,move.player);
        modal.close();
      }));
      else earlier.append(node('span',(p?.name??'Former player')+' unavailable for this swap.'));
    }
    earlier.append(link('Seek cover',marketPath(club.id)));
    if(note){
      const saved=savedSelection(data,model,catalog);
      if(!saved)earlier.append(node('p','Check availability. This XI cannot be restored.'));
      else if(saved.xi.some((id,i)=>id!==plan.xi[i]) || saved.formation!==plan.formation ||
        (saved.defensiveFormation??'same')!==(plan.defensiveFormation??'same') || saved.tactic!==plan.tactic){
        const details=node('details','','recover-sheet');
        const defending=!saved.defensiveFormation||saved.defensiveFormation==='same'?saved.formation:saved.defensiveFormation;
        details.append(node('summary','Review saved XI · '+saved.formation),
          node('p',saved.xi.map(id=>find(id).name).join(', ')),
          node('p',defending+' defending · '+model.tactics[saved.tactic].label+
            '. Restoring resets custom instructions, roles and set pieces. You can undo before editing.'),
          button('Restore saved XI',async()=>{
            main.inert=true;
            try{
              const latest=await request();
              if(!modal.open)return;
              const fresh=savedSelection(latest,model,catalog);
              if(!valid()||!fresh||latest.revision!==data.revision||latest.version!==data.version||
                JSON.stringify(fresh)!==JSON.stringify(saved))return retry();
              modal.close();
              restore(fresh);
            }catch{if(modal.open)retry();}
            finally{main.inert=false;}
          }));
        earlier.append(details);
      }
    }
  }
  if(alternative!==null && (first?.id!==starter || !bench(first).some(p=>p.id===alternative))){
    main.replaceChildren(node('p','The suggested pair no longer matches this team sheet. Close and choose two available players.'));
    return;
  }
  if(!first){main.replaceChildren(earlier,node('p','No eligible bench alternative in the same position.'));return;}
  let other=bench(first).find(p=>p.id===(alternative??note?.alternative))??bench(first)[0];
  const pitchArea=group('phase-pitches'),role=group('phase-roles');
  const fields=group('selection-options'),numbers=group('comparison-stats');
  const reason=node('input');reason.maxLength=180;reason.placeholder='E.g. attack space behind the full-back';
  const field=node('label','Private reason');field.append(reason);
  let view=matchMedia('(max-width: 850px)').matches?'inPossession':'both';
  const controls=group('selection-options');
  const save=button('Save decision',async()=>{
    if(!reason.value.trim()){reason.focus();status.textContent='Add a reason before saving.';return;}
    if(!valid())return retry();
    main.inert=true;close.disabled=true;modal.oncancel=e=>e.preventDefault();
    const chosen=first.id,alternative=other.id;
    try{
      data=await request({version:data.version,revision:data.revision,chosen,alternative,reason:reason.value,
        plan:{formation:plan.formation,defensiveFormation:plan.defensiveFormation??null,tactic:plan.tactic,xi:plan.xi}});
      if(!valid())return retry();
      if(!draftXI.includes(chosen))apply(alternative,chosen);
      modal.close();
    }catch{retry();}
    finally{main.inert=false;close.disabled=false;modal.oncancel=null;}
  },true);
  const draftXI=[...plan.xi];
  const status=node('p','','hint');status.setAttribute('role','status');
  const swap=button('Try alternative',()=>{
    const outgoing=first.id;
    const incoming=other.id;
    plan.xi=plan.xi.map(id=>id===outgoing?incoming:id);
    if(plan.playerRoles?.[outgoing]){
      plan.playerRoles[incoming]=plan.playerRoles[outgoing];delete plan.playerRoles[outgoing];
    }
    [first,other]=[other,first];draw();
  });
  function resetPair(){
    plan.xi=[...draftXI];
    plan.playerRoles=structuredClone(originalRoles);
  }
  const originalRoles=structuredClone(plan.playerRoles);
  function draw(){
    const base=draftXI.includes(first.id)?first:other;
    fields.replaceChildren(options('Starting place',choices,base.id,id=>{
      resetPair();first=find(id);other=bench(first)[0];reason.value='';draw();fields.querySelector('select').focus();
    }),options('Bench alternative',club.squad.filter(p=>!draftXI.includes(p.id)&&p.position===base.position&&available.includes(p.id)),
      base===first?other.id:first.id,id=>{
        resetPair();first=base;other=find(id);reason.value='';draw();fields.querySelectorAll('select')[1].focus();
      }));
    const headings=[first,other];
    const table=node('table');
    const head=node('tr');head.append(node('th','Out of 100'),...headings.map(p=>node('th',p.name)));table.append(head);
    for(const [name,a,b] of compareLines(headings,data.form)){
      const row=node('tr');row.append(node('th',name),withBar(node('td',a),a),withBar(node('td',b),b));table.append(row);
    }
    numbers.replaceChildren(node('h3','Both available'),table,node('p','Minutes and ratings cover the last five club reports. A dash means no recorded evidence.','hint'));
    for(const p of headings){
      const note=roleDraft(data.roleDrafts?.find(r=>r.id===p.id));
      if(note)numbers.append(node('p',p.name+' · '+note));
    }
    pitchArea.replaceChildren();role.replaceChildren(node('h3',first.name+' · Starting'));
    for(const info of roleBrief(catalog,plan,first.id)){
      role.append(node('b',info.position+' · '+info.role.label),node('p',info.role.description));
      if(view!=='both' && info.phase!==view)continue;
      const tile=group('shape-sample',node('h3',info.label+' · '+info.shape));
      tile.append(pitch(plan,info.phase,first.id));pitchArea.append(tile);
    }
    pitchArea.classList.toggle('single',view!=='both');
    for(const control of controls.children)control.setAttribute('aria-pressed',String(view===control.value));
    swap.textContent='Try '+other.name;save.textContent='Save decision · '+first.name;
    status.textContent='Save your private note, XI, shapes and style preset. Custom instructions stay in this browser. Lock the sheet separately.';
  }
  for(const [value,label] of [['both','Both shapes'],...Object.entries(phases)]){
    const b=button(label,()=>{view=value;draw();});b.value=value;controls.append(b);
  }
  main.replaceChildren(earlier,fields,controls,group('phase-review',pitchArea,group('compare-side',role,numbers)),
    field,status,group('selection-options',swap,save));
  draw();
}
