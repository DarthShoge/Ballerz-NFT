import {squadPath} from './squad-links.js';

const sides=['home','away'];
const changes=new Set(['substitution','tactics']);
const highlights=new Set([...changes,'red-card','penalty','injury','yellow-card','substitution-cancelled','abandoned']);
const label={tactics:'Tactical change',substitution:'Substitution',goal:'Goal',save:'Save',blocked:'Block',woodwork:'Woodwork',
  miss:'Miss','yellow-card':'Booking','red-card':'Sending off',penalty:'Penalty',injury:'Injury','substitution-cancelled':'Change cancelled',abandoned:'Abandoned'};
const valid=(event,limit)=>sides.includes(event?.side)&&Number.isFinite(event.second)&&event.second>=0&&event.second<=limit;
const order=(a,b)=>a.second-b.second || (a.sequence??0)-(b.sequence??0);
const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const button=text=>Object.assign(el('button',text),{type:'button',className:'secondary'});
const minute=e=>e.minute+(e.addedMinute?'+'+e.addedMinute:'')+'′';

// Same running time on both sides of the effective event. Same-second
// ordering is available on numbered reports. Don't guess on legacy saves.
export function windows(event,shots,duration){
  if(!valid(event,duration) || !changes.has(event.type))return null;
  const seconds=Math.floor(Math.min(600,event.second,duration-event.second));
  if(seconds<60)return null;
  const before=[0,0],after=[0,0];
  for(const shot of shots){
    if(!valid(shot,duration) || Math.abs(shot.second-event.second)>seconds)continue;
    if(shot.second===event.second && !(Number.isInteger(shot.sequence)&&Number.isInteger(event.sequence)))continue;
    const diff=order(shot,event);
    if(diff)(diff<0?before:after)[sides.indexOf(shot.side)]++;
  }
  return {seconds,before,after};
}

export function moments(model){
  const {result,side}=model;
  if(model.live || !Number.isFinite(result?.durationSeconds) || !Array.isArray(result.events) ||
    !Array.isArray(result.timeline))return [];
  const duration=result.durationSeconds;
  const notes=new Map((model.tacticalNotes??[]).map(n=>[n.index,n.text]));
  const released=result.timeline.map((e,i)=>e.type==='tactics'&&e.side===sides[side]&&notes.has(i)?{...e,text:notes.get(i)}:e);
  const events=[...result.events,...released.filter(e=>highlights.has(e.type))]
    .filter(e=>valid(e,duration)&&Number.isFinite(e.minute)).sort(order);
  const score=[0,0];
  const requests=new Map();
  for(const request of model.subRequests??[]){
    if(!Number.isInteger(request.after)||request.after<0||!Number.isFinite(request.second)||request.second<0)continue;
    const event=result.timeline.slice(request.after).find(e=>e.side===sides[side] &&
      (e.type==='substitution-cancelled'||(e.type==='substitution'&&request.incomingId===e.playerId&&request.outgoingId===e.outgoingId)));
    if(event && request.second<=event.second)requests.set(event,request);
  }
  return events.map(event=>{
    const index=sides.indexOf(event.side);
    if(event.type==='goal')score[index]++;
    return {event,index,score:[...score],request:requests.get(event),
      counts:windows(event,result.events,duration)};
  });
}

export function compactSummary(model){
  const {live,side}=model;
  const team=live.teams[side],last=live.shots?.at(-1);
  const notice=live.incidents[0];
  return [team.formation+' in possession · '+(team.defensiveFormation==='same'?team.formation:team.defensiveFormation)+' defending',
    last?'Last chance · '+minute(last)+' '+model.clubs[sides.indexOf(last.side)]?.shortName+' · '+last.text:'Neither side has taken a shot.',
    notice && notice!==last && notice.sequence!==last?.sequence?minute(notice)+' '+notice.text:null,
    team.pendingSubstitution?'Your change is waiting for the next stoppage.':null].filter(Boolean);
}

export function mountReplay(root,model){
  const rows=moments(model);
  if(!rows.length){root.hidden=true;return;}
  const tools=el('div',''),view=el('div','');
  view.className='moment-view';
  tools.className='moment-tools';
  const select=el('select',''),speed=el('select','');
  select.setAttribute('aria-label','Jump to match event');
  speed.setAttribute('aria-label','Replay speed');
  const names=model.clubs.map(c=>c.shortName);
  rows.forEach(({event,index},i)=>select.add(new Option(minute(event)+' '+names[index]+' · '+(label[event.type]??'Chance'),String(i))));
  for(const [text,ms] of [['1×',4200],['2×',2100],['4×',1050]])speed.add(new Option(text,String(ms)));
  const prev=button('Previous'),next=button('Next'),play=button('Play moments');
  const heading=el('h2','Key moments');
  const counter=el('span','');
  const top=el('div','');
  top.append(heading,counter);
  tools.append(select,prev,next,play,speed);
  root.append(top,view,tools);
  let timer;
  const pause=()=>{
    clearTimeout(timer);timer=null;
    play.textContent='Play moments';
  };
  function schedule(){
    clearTimeout(timer);
    if(next.disabled){pause();return;}
    play.textContent='Pause moments';
    timer=setTimeout(()=>{
      if(!root.isConnected || document.hidden){pause();return;}
      show(select.selectedIndex+1);
      schedule();
    },Number(speed.value));
  }
  function show(i){
    const {event,index,score,request,counts}=rows[i];
    prev.disabled=i===0;
    next.disabled=i===rows.length-1;
    select.selectedIndex=i;
    counter.textContent=(i+1)+' / '+rows.length;
    const line=el('strong',minute(event)+' · '+names[0]+' '+score.join('–')+' '+names[1]);
    const name=el('h3',model.clubs[index].name+' · '+(label[event.type]??'Chance'));
    view.replaceChildren(line,name,el('p',event.text));
    const shape=model.plans?.[index]?.formation;
    if(shape)view.append(el('p','Starting shape · '+shape));
    if(request || changes.has(event.type)){
      const status=event.type==='substitution-cancelled'?'Cancelled':event.type==='tactics'?'Applied immediately':'On the pitch';
      const when=event.type==='tactics'?event:request;
      view.append(el('p',(when?'Requested '+minute(when)+' · ':'')+status+' '+minute(event)));
    }
    if(counts){
      const {before,after,seconds}=counts;
      const span=Math.floor(seconds/60)+'m '+seconds%60+'s';
      view.append(el('p','Shots in '+span+' either side · '+names.join(' / ')+
        ' · Before '+before.join('–')+' · After '+after.join('–')+'. Other changes may have contributed.'));
    }
    const club=model.clubs[model.side];
    const player=index===model.side&&club.squad.find(p=>p.id===event.playerId);
    if(player && model.friendlySquad==='first team'){
      view.append(Object.assign(el('a','Review '+player.name),{href:squadPath(club.id,player.id)}));
    }
  }
  prev.onclick=()=>{pause();show(select.selectedIndex-1);};
  next.onclick=()=>{pause();show(select.selectedIndex+1);};
  select.onchange=()=>{pause();show(select.selectedIndex);};
  speed.onchange=()=>{if(timer)schedule();};
  play.onclick=()=>{
    if(timer)return pause();
    if(next.disabled)show(0);
    schedule();
  };
  view.setAttribute('aria-live','polite');
  view.setAttribute('aria-atomic','true');
  show(0);
  return pause;
}
