import {reportPath} from './club-form.js';
import {localTime as date} from './club-time.js';
import {destination} from './manager-context.js';

export function resumeFriendly(matches=[]) {
  return matches.find(m=>!m.finished && (m.phase==='live' || m.phase==='half-time')) ??
    matches.find(m=>!m.finished && m.phase==='waiting') ?? matches.find(m=>!m.finished);
}

export const friendlyPath=m=>'/?fixture='+encodeURIComponent(m.id)+'&club=1';

export function friendlyStatus(m) {
  if(m.finished)return m.score?.join(' – ')??'Finished';
  if(m.phase==='selection')return 'Choose your XI';
  if(m.phase==='waiting')return 'Waiting for the other manager';
  if(m.phase==='half-time' || m.phase==='live'){
    const clock=m.phase==='half-time'?'Half-time':'Live · '+m.minute+'′';
    return clock+' · '+m.score.join(' – ');
  }
  return 'In progress';
}

function resultText(kind){
  if(kind==='double-forfeit')return 'Both teams forfeited';
  if(kind==='double-abandonment')return 'Both teams abandoned';
  return kind?kind.replaceAll('-',' ').replace(/^./,c=>c.toUpperCase()):'Full time';
}

export function scoreFor({result,side=0}){
  const score=result.score;
  return score?score[side]+' – '+score[1-side]:resultText(result.kind);
}

// Dates and results come from the office snapshot. Only the live sheet can accept a signature.
export function clubCalendar(data,club){
  if(!club?.squad || club.frozen || !['owner','manager'].includes(club.role))return null;
  const {sheet,history=[]}=club.squad;
  const names=new Map(data.clubs.map(c=>[c.id,c.name]));
  const scheduled=new Map();
  for(const game of [...(data.league?.qualifiers??[]),...(data.league?.games??[])]){
    const side=game.sides.indexOf(club.id);
    if(side<0)continue;
    scheduled.set(game.id,{fixture:game.id,side,neutral:game.neutral,
      opponent:names.get(game.sides[1-side])??'Opponent pending',deadline:game.deadline,
      kickoff:game.kickoff,result:game.final,rearranged:!!game.previous});
  }
  if(sheet){
    const existing=scheduled.get(sheet.fixture);
    scheduled.set(sheet.fixture,{...existing,fixture:sheet.fixture,side:existing?.side??sheet.side??0,
      opponent:sheet.opponent,kickoff:sheet.kickoff??sheet.deadline,deadline:sheet.deadline,
      neutral:sheet.neutral,computer:sheet.computer,result:sheet.result??existing?.result,receipt:sheet.receipt,live:true});
  }
  for(const entry of history){
    const published=scheduled.get(entry.fixture);
    scheduled.set(entry.fixture,{...published,...entry,
      neutral:entry.neutral??published?.neutral,computer:entry.computer??published?.computer});
  }
  const upcoming=[],results=[];
  for(const game of scheduled.values()){
    const {side,result,receipt}=game;
    const venue=game.neutral?'Neutral':side?'Away':'Home';
    const competition=game.neutral?'Qualifier':game.computer?'Opening cup':game.kickoff?'League':'Past fixture';
    const style=sheet?.styles?.find(s=>s.id===game.plan?.tactic)?.label;
    const row={...game,venue,competition,style};
    if(result){
      const score=result.score;
      if(score)row.score=scoreFor(game);
      results.push(row);
    }else{
      row.locked=data.now>=game.deadline;
      row.action=!game.live?null:row.locked?'View locked sheet':receipt?'Revise team sheet':'Choose starting XI';
      upcoming.push(row);
    }
  }
  return {upcoming:upcoming.sort((a,b)=>a.deadline-b.deadline),
    results:results.reverse().sort((a,b)=>(b.kickoff??0)-(a.kickoff??0)),friendlies:club.matches??[]};
}

const el=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
function link(text,href){return Object.assign(el('a',text),{href});}
function fixtureRow(g,club){
  const row=el('article');
  const when=el('div');
  when.append(el('strong',g.kickoff?date(g.kickoff):'Earlier fixture'),
    el('p',g.competition+' · '+g.venue+(g.rearranged?' · Rearranged':'')));
  const who=el('div');
  who.append(el('strong','vs '+(g.opponent??g.fixture)));
  const end=el('div');
  if(g.result){
    end.append(el('strong',g.score??resultText(g.result.kind)));
    if(g.score && g.result.kind && g.result.kind!=='completed')end.append(el('p',resultText(g.result.kind)));
    if(g.plan){
      const changed=g.receipt && g.plan.xi.filter((id,i)=>g.receipt.xi[i]!==id).length;
      who.append(el('p',g.plan.formation+' · '+(g.style??g.plan.tactic)+(changed?' · '+changed+' replaced at kickoff':'')));
    }else if(!g.receipt && g.result.kind==='forfeit')who.append(el('p','No team sheet received'));
    if(g.completion)who.append(el('p','Completion credited'));
    if(g.report)end.append(link('Match report',reportPath(club.id,g.report,g.fixture)));
  }else{
    who.append(el('p',g.locked?'Lineup locked':(g.receipt?'Submitted · Changes by ':'Lineup due ')+date(g.deadline)));
    end.append(g.action?link(g.action,destination(club,'squad')):el('span',g.locked?'Awaiting result':'Opens after earlier fixtures'));
  }
  row.append(when,who,end);
  return row;
}

export function renderCalendar(container,data,club){
  const model=clubCalendar(data,club);
  container.replaceChildren();
  container.hidden=!model;
  if(!model)return;
  const heading=el('h2','Club calendar');
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const controls=el('div'),rows=el('div');
  rows.setAttribute('aria-live','polite');
  controls.className='calendar-controls';
  rows.className='calendar-rows';
  rows.tabIndex=0;rows.setAttribute('role','region');rows.setAttribute('aria-label','Club fixtures');
  function show(key){
    for(const b of controls.children)b.setAttribute('aria-pressed',String(b.value===key));
    rows.replaceChildren();rows.scrollTop=0;
    if(key==='friendlies'){
      rows.append(el('p','No BB or progress. Each friendly keeps its original squad.'));
      model.friendlies.forEach((m,i)=>{
        const row=el('article');
        const actions=el('div');
        actions.append(link(m.finished?'View result':'Resume friendly',friendlyPath(m)));
        if(m.report)actions.append(el('br'),link('Player ratings',reportPath(club.id,'friendly',m.id)));
        row.append(el('strong',m.opponent?(m.visitor?'Away':'Home')+' · '+m.opponent:'Friendly '+(model.friendlies.length-i)),
          el('span',friendlyStatus(m)),actions);
        rows.append(row);
      });
    }else for(const g of model[key])rows.append(fixtureRow(g,club));
    if(!model[key].length)rows.append(el('p',{
      upcoming:'No fixtures scheduled. Check Club office for your next competition.',
      results:'No competitive results yet.',friendlies:'Start a friendly from your squad.'
    }[key]));
  }
  for(const [key,label] of [['upcoming','Upcoming'],['results','Results'],['friendlies','Friendlies']]){
    const button=el('button',label+' ('+model[key].length+')');
    button.type='button';button.value=key;button.onclick=()=>show(key);controls.append(button);
  }
  container.append(heading,el('p','Kickoff and submission times in '+zone+'. Your score appears first. Owners and managers can submit the current sheet.'),controls,rows);
  show(model.upcoming.length || !model.results.length?'upcoming':'results');
}
