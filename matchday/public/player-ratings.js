import {withBar,skillLine,ratingBar} from './rating-bar.js';
// Aerial remains available to old match records. New profiles split winning
// the jump from directing the header.
export const groups = {
  technical:['passing','firstTouch','dribbling','finishing','tackling','crossing','technique','longShots','heading','marking','longPassing','weakFoot','setPieceDelivery'],
  mental:['vision','decisions','composure','offBall','positioning','workRate','determination','tenacity','concentration','anticipation','bravery','teamwork','leadership','flair','aggression','resilience'],
  physical:['pace','stamina','acceleration','strength','agility','balance','jumpingReach','naturalFitness'],
  goalkeeper:['handling','reflexes','oneOnOnes','kicking','commandOfArea','aerialReach','rushingOut'],
  personality:['ambition','professionalism','adaptability','temperament','consistency','bigMatchMentality','loyalty','coachability','pressureHandling']
};
export const states=['confidence','morale','fatigue','sharpness','familiarity','trust','chemistry','frustration'];
export const label = key=>({offBall:'Off the ball',oneOnOnes:'One-on-ones',setPieceDelivery:'Set-piece delivery',
  bigMatchMentality:'Big-match mentality',sharpness:'Match sharpness',familiarity:'Tactical familiarity',
  trust:'Manager trust',chemistry:'Teammate chemistry',goalkeeper:'Goalkeeping'}[key] ??
  key.replace(/[A-Z]/g,c=>' '+c.toLowerCase()).replace(/^./,c=>c.toUpperCase()));

// Keep the storage order stable. Only the display order depends on position.
const distribution=['passing','firstTouch','longPassing','weakFoot','technique','vision','composure','decisions'];
export function profileGroupsFor(player) {
  const ratings=player.profileRatings??{};
  const keeper=player.position==='GK';
  const layout=keeper?{goalkeeper:groups.goalkeeper,distribution,mental:groups.mental,
    physical:groups.physical,personality:groups.personality,otherTechnical:groups.technical}:groups;
  const used=new Set();
  const sections={};
  for(const [name,keys] of Object.entries(layout)){
    if(name==='goalkeeper'&&!keeper)continue;
    const rows=keys.filter(k=>Number.isFinite(ratings[k])&&!used.has(k));
    if(rows.length)sections[name]=rows;
    for(const key of rows)used.add(key);
  }
  return sections;
}

// Show the underlying skills, without implying a second match modifier.
export const displayRating=value=>Math.round(value*5);
export const displayGain=milli=>(milli/200).toFixed(3)+' / 100';

// Sorting and tactical hints may use bucket centres. Never use these
// approximations to decide training, eligibility, or a match outcome.
export function readScout(player){
  if(player.abilityRange)player.ability=(player.abilityRange[0]+player.abilityRange[1])/2;
  const ranges=player.assessment?.ranges;
  if(!ranges)return player;
  const entries=Object.entries(ranges).map(([k,[lo,hi=lo]])=>[k,(lo+hi)/2]);
  player.profileRatings=Object.fromEntries(entries);
  player.attributes=Object.fromEntries(entries.map(([k,v])=>[k,v/5]));
  if(player.drafted)player.draftAttributes=true;
  return player;
}
export function readOffice(data){
  for(const club of data.clubs??[]){
    club.squad?.players?.forEach(readScout);
    club.squad?.sheet?.fit.forEach(readScout);
    club.squad?.sheet?.xi.forEach(readScout);
  }
  return data;
}
export const skillText=(p,k,fallback)=>p.assessment?.ranges?.[k]?.map(n=>Number(n.toFixed(3))).join('–')??fallback;
export const starsText=n=>n?'★'.repeat(n)+'☆'.repeat(5-n):'Unknown';
export function potentialText(a){
  const [lo,hi]=a.potentialStars??[];
  return starsText(a.potential)+(lo<hi?' ('+lo+'–'+hi+'/5)':'');
}
export function scoutSummaryNode(p){
  const a=p.assessment;
  const row=document.createElement('span');
  const potential=document.createElement('em');
  potential.className='potential-reading';
  potential.textContent='Potential '+potentialText(a);
  row.append('Technical '+starsText(a.technical)+' · ',withBar(potential,a.potentialStars,5));
  return row;
}

export function tacticalReadings(player) {
  const a=player.profileRatings??{};
  const lines=player.position==='GK'?[
    ['Shot stopping','reflexes','handling','oneOnOnes'],
    ['Defending the box','commandOfArea','aerialReach','positioning'],
    ['Sweeping','rushingOut','anticipation','acceleration'],
    ['Short distribution','passing','firstTouch','composure'],
    ['Long distribution','kicking','longPassing','decisions']
  ]:[
    player.position==='FW'?['Attacking crosses','heading','jumpingReach','offBall']:
      player.position==='DF'?['Defending crosses','marking','jumpingReach','strength']:
      ['Wing play','crossing','dribbling','acceleration'],
    ['Vertical possession','firstTouch','passing','decisions']
  ];
  return lines.filter(([, ...keys])=>keys.every(k=>Number.isFinite(a[k])))
    .map(([title,...keys])=>[title,keys.map(k=>[label(k),skillText(player,k,Math.round(a[k]))])]);
}

export function addReadings(parent,skills){
  if(skills.some(([,score])=>ratingBar(score))){
    parent.append(...skills.map(([name,score])=>skillLine(name,score)));
  }else{
    const p=document.createElement('p');
    p.textContent=skills.map(([name,score])=>name+' '+score).join(' · ');
    parent.append(p);
  }
}

export function profileDetails(player, {expanded=false}={}) {
  const panel=document.createElement('details');
  panel.className='rating-profile';
  panel.open=expanded;
  const add=(tag,text,parent=panel)=>{
    const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;
  };
  const keeper=player.position==='GK';
  add('summary',(keeper?'Goalkeeper profile':'Full player profile')+ ' · Out of 100');
  if(player.assessment){
    const a=player.assessment;
    for(const [name,value] of [['Technical',a.technical],['Potential',a.potential]]){
      if(!value)continue;
      const row=add('p',name+' '+(name==='Potential'?potentialText(a):starsText(value)));
      const [lo,hi]=a.potentialStars??[];
      if(name==='Potential')withBar(row,a.potentialStars,5);
      row.setAttribute('aria-label',name+' estimate '+(name==='Potential'&&lo<hi?lo+' to '+hi:value)+' out of 5');
    }
    add('p',a.scouted?'Scouting grade · '+label(a.grade):'Initial assessment');
    if(a.developing && a.potentialStars[0]<a.potentialStars[1])
      add('p','This player is early in development. Their potential is harder to judge.');
    if(a.grade==='generational')add('p','Exact skill ratings. Potential remains an estimate.');
    else if(a.ranges)add('p',a.minutes+' match minutes · '+a.sessions+
      ' individual sessions. Playing time and completed sessions narrow the skill ranges.');
  }
  if(player.assessment?.ranges && player.assessment.grade!=='generational'){
    const key=add('p','Solid to the low estimate, striped to the high estimate.');
    key.className='rating-key';
    key.insertAdjacentHTML('afterbegin',ratingBar([40,70]));
  }
  const overview=add('div','');
  overview.className='rating-overview';
  for(const [title,line] of tacticalReadings(player)){
    add('strong',title,overview);
    addReadings(overview,line);
  }
  if(player.readiness || player.trainingAdvice){
    const card=add('section','');
    card.className='form-readiness';
    if(player.readiness){
      const title=add('h4','Recent form and readiness',card);
      add('small','Out of 100',title);
      const grid=add('ul','',card);
      // Keep the two lower-is-better measures together, in their original units.
      const measures=['confidence','morale','sharpness','familiarity','trust','chemistry','fatigue','frustration'];
      for(const key of measures){
        const value=player.readiness[key];
        if(!Number.isFinite(value))continue;
        const row=add('li','',grid);
        if(key==='fatigue'||key==='frustration')row.className='lower-better';
        const score=Math.round(value);
        add('span',key==='chemistry'?'Team chemistry':label(key),row);
        add('strong',String(score),row);
        const track=add('div','',row);
        track.setAttribute('aria-hidden','true');
        add('i','',track).style.width=score+'%';
      }
      add('p','Lower fatigue and frustration are better. Scores reflect recent minutes, results and teammates.',card);
    }
    if(player.trainingAdvice){
      const tip=add('aside','',card);
      add('strong','Training suggestion',tip);
      add('p',player.trainingAdvice.replace(/^Training suggestion · /,''),tip);
    }
  }
  const sections=Object.entries(profileGroupsFor(player));
  for(const [group,keys] of sections){
    const block=add('details','');
    block.open=expanded&&group==='goalkeeper';
    add('summary',label(group)+' · '+keys.length,block);
    const list=add('dl','',block);
    for(const key of keys){
      add('dt',label(key),list);
      const cell=add('dd','',list);
      const value=expanded?Number(player.profileRatings[key].toFixed(3)):Math.round(player.profileRatings[key]);
      if(expanded&&!player.assessment?.ranges){
        const meter=add('meter','',cell);
        meter.min=0;meter.max=100;meter.value=value;meter.setAttribute('aria-hidden','true');
      }
      add('span',skillText(player,key,String(value)),cell);
      withBar(cell,player.assessment?.ranges?.[key]);
    }
  }
  return panel;
}

export const practiceLinks={passing:['longPassing','setPieceDelivery'],crossing:['setPieceDelivery'],
  firstTouch:['technique','weakFoot'],dribbling:['agility','balance'],finishing:['longShots','heading'],
  tackling:['marking','tenacity'],handling:['commandOfArea','aerialReach'],reflexes:['rushingOut','anticipation']};
