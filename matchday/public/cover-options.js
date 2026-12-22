import {withBar} from './rating-bar.js';
import {types,attributeName} from './recruit-profiles.js';
import {squadPath,plannerPath,trainingPath} from './squad-links.js';
import {portrait} from './player-art.js';

const jobs={FW:types.FW,GK:types.GK,MF:[...types.MF,...types.WM],DF:[...types.DF,...types.FB]};
const labels={FW:'Striker',MF:'Midfielder',DF:'Defender',GK:'Goalkeeper'};
const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const link=(name,href)=>Object.assign(el('a',name),{href});
const bb=amount=>amount.toLocaleString('en-GB')+' test BB';

export function forJob(club,position,job){
  if(!club?.squad?.active || !club.squad.recruitment?.season || club.frozen ||
    !['owner','manager'].includes(club.role) || !Object.hasOwn(jobs,position))return [];
  const spec=jobs[position].find(([name])=>name===job);
  if(!spec)return [];
  const keys=spec[1].split(' ').slice(0,2);
  return club.squad.players.filter(p=>p.position===position && p.draftAttributes).map(p=>{
    const skills=keys.map(k=>({name:attributeName(k),...(p.assessment?.ranges?.[k]&&{range:p.assessment.ranges[k].join('–')}),score:Number.isFinite(p.attributes?.[k])?
      Math.round(p.attributes[k]*5):null}));
    const both=skills.every(s=>s.score!==null);
    const readings=(club.form??[]).filter(r=>r.kind==='division').slice(0,5)
      .flatMap(r=>r.players.filter(line=>line.id===p.id));
    return {id:p.id,name:p.name,speciality:p.profile,training:p.trainingId,skills,
      sum:both?skills[0].score+skills[1].score:null,
      cost:p.recruitmentBB,wage:p.wage,range:p.range,claim:p.grantClaimBB,
      status:p.unavailable,starter:club.squad.rolePlan?.xi.includes(p.id),
      minutes:readings.length?readings.reduce((n,x)=>n+x.minutes,0):null};
  }).sort((a,b)=>Number(!!a.status)-Number(!!b.status)||(b.sum??-1)-(a.sum??-1)||a.name.localeCompare(b.name));
}

export function coverDesk(box,club,selected){
  const position=el('select'),job=el('select');
  const title=el('h2','Who can cover the position?');
  const filters=el('div','','cover-filters');
  const wrap=(name,field)=>{
    const label=el('label',name);label.append(field);return label;
  };
  for(const [key,name] of Object.entries(labels))position.add(new Option(name,key));
  if(selected)position.value=selected.position;
  filters.append(wrap('Position',position),wrap('Speciality',job));
  const list=el('div','','cover-list');
  function render(){
    const candidates=forJob(club,position.value,job.value);
    list.replaceChildren();
    for(const p of candidates){
      const article=el('article'),heading=el('div','','cover-player');
      const name=el('div');
      name.append(link(p.name,squadPath(club.id,p.id)),el('span',p.speciality));
      heading.append(portrait(p.id),name);
      const role=p.status??(p.starter===undefined?'No saved XI':p.starter?'Saved XI':'Reserve');
      article.append(heading,el('strong',role),el('p',p.minutes===null?'No recent appearance recorded':p.minutes+' recent league minutes'));
      const stats=el('dl');
      const stat=(key,value,max)=>stats.append(el('dt',key),withBar(el('dd',value),value,max));
      for(const s of p.skills)stat(s.name,s.range??s.score??'Unknown');
      stat('Scouted potential',p.range?.join('–')??'Unknown',1000);
      stat('Original cost',bb(p.cost));
      stat('Annual wage',p.wage===0?'Waived for trial':Number.isSafeInteger(p.wage)?bb(p.wage):'Unknown');
      article.append(stats,el('p',p.claim?'Treasury claim · '+bb(p.claim):'Club-bound'));
      if(!p.status){
        const actions=el('div','','cover-actions');
        actions.append(link('Review role',plannerPath(club.id,p.id)));
        if(p.training)actions.append(link('Train',trainingPath(club.id,p.training)));
        article.append(actions);
      }
      list.append(article);
    }
    if(!candidates.length)list.append(el('p','No one in the current squad matches this position.'));
  }
  function roles(){
    job.replaceChildren();
    for(const [name] of jobs[position.value])job.add(new Option(name,name));
    if(selected?.position===position.value && jobs[position.value].some(([name])=>name===selected.profile))
      job.value=selected.profile;
    render();
  }
  position.onchange=roles;job.onchange=render;
  roles();
  const notes=el('details');
  notes.append(el('summary','Can I sign a replacement?'),
    el('p','Coast League has no outside loan or purchase window. Your draft allowance expired when you signed. Training and role reviews use the existing squad.'),
    el('p','The treasury has first claim on a funded player up to their original cost. See the player profile for independent and connected sale examples. Your club cannot sell these demo players.'));
  box.replaceChildren(title,filters,el('p','Available players come first, ranked by the two shown skills out of 100. Minutes cover the last five league reports. Check performance in the role before changing your XI.'),list,notes);
  box.hidden=false;
}
