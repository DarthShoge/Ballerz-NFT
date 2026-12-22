import {matchesPath,squadPath,plannerPath,marketPath} from './squad-links.js';
import {localTime} from './club-time.js';

const el=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const link=(text,href)=>Object.assign(el('a',text),{href});
const name={friendly:'Friendly',league:'League',cup:'Opening cup',division:'Coast League'};
const score=s=>s?s.join(' – '):'No official score';
export const reportPath=(club,kind,fixture)=>matchesPath(club)+'&'+new URLSearchParams({kind,fixture});

// Show the most recent appearances for this club only. A number of minutes
// here is never a contractual verdict or development award.
export function recentForm(club,player){
  return (club.form??[]).flatMap(game=>{
    const line=game.players.find(row=>row.id===player);
    return line?[{...line,kind:game.kind,at:game.at,fixture:game.fixture,score:game.score,opponent:game.opponent,
      ...(game.ruling && {ruling:game.ruling,playedScore:game.playedScore})}]:[];
  });
}

// Keep every current player in the table, including those with no games.
// One entry per actual appearance. Substitutes and starters count equally
// in the displayed mean. Never present missing ratings as zero.
export function formTable(club,kind){
  const matches=(club.form??[]).filter(r=>r.kind===kind).slice(0,5);
  return club.squad.players.map(player=>{
    const appearances=matches.flatMap(r=>r.players.filter(p=>p.id===player.id));
    const sum=k=>appearances.reduce((n,p)=>n+p[k],0);
    return {player,apps:appearances.length,minutes:sum('minutes'),
      rating:appearances.length?sum('rating')/appearances.length:null};
  }).sort((a,b)=>(b.rating??-1)-(a.rating??-1)||b.minutes-a.minutes);
}

export function formOptions(select,club){
  const previous=select.value;
  select.replaceChildren(new Option('Squad overview',''));
  for(const kind of ['division','league','cup','friendly']){
    const count=(club.form??[]).filter(game=>game.kind===kind).length;
    if(count)select.add(new Option(name[kind]+' · '+count+(count===1?' game':' games'),kind));
  }
  select.parentElement.hidden=select.options.length===1;
  if(Array.from(select.options).some(option=>option.value===previous))select.value=previous;
}

export function playerForm(club,player,label){
  const games=recentForm(club,player);
  const box=el('div','','player-form');
  if(!games.length){box.hidden=true;return box;}
  if(label)box.append(el('strong',label));
  for(const kind of ['division','league','cup','friendly']){
    const rows=games.filter(r=>r.kind===kind);
    if(!rows.length)continue;
    const part=el('details');
    const minutes=rows.reduce((sum,r)=>sum+r.minutes,0);
    part.append(el('summary',name[kind]+' · '+rows.length+(rows.length===1?' appearance':' appearances')+' · '+minutes+' min'));
    for(const r of rows){
      const row=el('div');
      row.append(link(score(r.score)+' vs '+r.opponent,reportPath(club.id,kind,r.fixture)),
        el('small',(r.started?'Start':'Sub')+' · '+r.minutes+' min · '+r.rating.toFixed(1)+' rating · '+
        r.goals+' G / '+r.assists+' A'));
      if(r.ruling)row.append(el('small','Abandoned · '+score(r.playedScore)+' at stoppage'));
      if(r.playerOfTheMatch)row.append(el('strong','Player of the Match','form-award'));
      part.append(row);
    }
    box.append(part);
  }
  box.append(el('small','Last five reports per competition. Includes added time. No promise credits are awarded here.'));
  return box;
}

export function recentResults(container,club){
  const latest=club.form?.slice(0,5)??[];
  if(!latest.length)return;
  const list=el('ul');
  for(const game of latest){
    const [ours,theirs]=game.score??[];
    const outcome=game.ruling?'Abandoned':ours===theirs?'Draw':ours>theirs?'Win':'Loss';
    const row=el('li'),card=link('',reportPath(club.id,game.kind,game.fixture));
    const label=el('small',name[game.kind]+' · '+(game.away?'Away':'Home'));
    card.dataset.outcome=outcome;
    card.append(label,el('strong',outcome+' · '+score(game.score)),el('span',game.opponent));
    card.title=localTime(game.at);
    row.append(card);
    list.append(row);
  }
  container.append(el('h2','Recent results'),list);
  container.hidden=false;
}

function comparison(r){
  const box=el('div','','result-comparison');
  for(const [key,title] of [['possession','Possession'],['shots','Shots'],['onTarget','On target'],
    ['xg','Expected goals'],['completedPasses','Passes completed'],['saves','Saves'],['corners','Corners'],['fouls','Fouls']]){
    const [left,right]=r.stats[key];
    const print=n=>key==='possession'?n+'%':key==='xg'?n.toFixed(2):String(n);
    const row=el('div');
    row.append(el('strong',print(left)),el('span',title),el('strong',print(right)));
    const bar=el('meter');
    bar.min=0;bar.max=left+right||1;bar.value=left;
    bar.setAttribute('aria-hidden','true');
    if(!left && !right)bar.className='empty';
    row.append(bar);box.append(row);
  }
  return box;
}
function individual(club,p){
  const box=el('details'),header=el('summary');
  const label=el('span',p.name);
  label.append(el('small',p.position+' · '+(p.started?'Started':'Substitute')+' · '+p.minutes+' min'));
  header.append(label,el('strong',p.rating.toFixed(1)));
  const facts=el('dl');
  for(const [key,value] of [['Goals',p.goals],['Assists',p.assists],['Saves',p.saves],['Shots',p.shots],
    ['Chances created',p.chancesCreated],['Passes completed',p.completedPasses+' / '+p.passes],['Regains',p.regains]])
    facts.append(el('dt',key),el('dd',value));
  box.append(header,facts);
  if(club.squad.players.some(q=>q.id===p.id)){
    const actions=el('div','','desk-actions');
    actions.append(link('View profile',squadPath(club.id,p.id)),link('Plan role',plannerPath(club.id,p.id)),
      link('Transfer status',marketPath(club.id,p.id)));
    box.append(actions);
  }
  return box;
}

export async function readReport(club,wallet,params){
  const kind=params.get('kind'),fixture=params.get('fixture');
  if(params.size!==3 || ['kind','fixture','club'].some(k=>params.getAll(k).length!==1) || params.get('club')!==club.id ||
     !Object.hasOwn(name,kind) || !/^[a-z0-9-]{1,60}$/.test(fixture))throw Error();
  const res=await fetch('/api/office/report?'+new URLSearchParams({club:club.id,kind,fixture}),{cache:'no-store'});
  if(res.status===401)location.reload();
  if(!res.ok)throw Error();
  const {report:r,wallet:authenticated}=await res.json();
  if(authenticated!==wallet || r.club!==club.id || r.kind!==kind || r.fixture!==fixture)throw Error();
  return r;
}

export async function renderReport(container,club,wallet,params){
  container.hidden=true;container.replaceChildren();
  if(!params.has('kind') && !params.has('fixture'))return;
  const kind=params.get('kind'),fixture=params.get('fixture');
  const close=link('All matches',matchesPath(club.id));
  container.hidden=false;
  container.append(el('p','Opening match report…'),close);
  try{
    const r=await readReport(club,wallet,params);
    const hero=el('div','','result-hero');
    const title=el('h2');
    title.append(el('span',r.name),el('strong',score(r.score)),el('span',r.opponent));
    const tactic=r.tactic[0].toUpperCase()+r.tactic.slice(1);
    hero.append(el('small',name[kind]+' · '+(r.away?'Away':'Home')+' · '+localTime(r.at)),
      title,el('p',r.formation+' · '+tactic));
    if(r.ruling)hero.append(el('p','Match abandoned · '+score(r.playedScore)+' at stoppage. '+
      (kind!=='league'?'No league points are at stake.':r.score?'The official result above determines points.':'Both teams record a loss.')+
      ' Player statistics reflect time played.'));
    const body=el('div','','result-body'),team=el('div','','result-players');
    team.append(el('h3','Player ratings'));
    for(const p of r.players)team.append(individual(club,p));
    const summary=el('div');
    const gate=club.matchday?.history?.find(item=>item.fixture===fixture);
    if(gate && !gate.locked && gate.played){
      summary.append(el('h3',gate.name),el('p',gate.attendance.toLocaleString('en-GB')+' supporters · '+
        gate.policy+' tickets · '+gate.paid.toLocaleString('en-GB')+' test BB for upkeep'),
        link('Review ticket policy','/stadium.html#'+club.id));
    }
    const winner=r.playerOfTheMatch;
    if(winner){
      const honour=el('section','','match-award');
      const detail=el('p',winner.ours?'':r.opponent+' player');
      if(winner.ours){
        const current=club.squad.players.some(p=>p.id===winner.id);
        detail.append(current?link(winner.name,squadPath(club.id,winner.id)):el('strong',winner.name),
          ' · '+winner.rating.toFixed(1)+' / 10 · '+winner.minutes+' min');
      }
      honour.append(el('h3','Player of the Match'),detail);
      summary.append(honour);
    }
    summary.append(el('h3','Team statistics'),comparison(r),el('p','Your team appears first. Minutes include added time.'));
    if(kind==='friendly')summary.append(el('p','Friendlies pay no BB and do not count towards role promises or player development.'));
    if(r.goals.length){
      summary.append(el('h3',r.ruling?'Goals before stoppage':'Goals'));
      const list=el('ol','','result-goals');
      const running=[0,0];
      for(const g of r.goals){
        running[g.ours?0:1]++;
        const goal=el('li');
        const label=el('span',g.ours?g.scorer:r.opponent);
        if(g.assist)label.append(el('small','Assist · '+g.assist));
        goal.append(el('strong',g.minute+(g.added?'+'+g.added:'')+'′'),label,el('strong',score(running)));
        list.append(goal);
      }
      summary.append(list);
    }
    if(r.changes?.length){
      summary.append(el('h3','Your match events'));
      const list=el('ol','','result-goals');
      const labels={'yellow-card':'Yellow card','red-card':'Sent off',injury:'Injured'};
      for(const change of r.changes){
        const event=el('li');
        const player=el('span',change.player);
        player.append(el('small',change.off?'Replaced '+change.off:labels[change.type]));
        event.append(el('strong',change.minute+(change.added?'+'+change.added:'')+'′'),player);
        list.append(event);
      }
      summary.append(list);
    }
    summary.append(el('small','Match engine v'+r.engine+(r.eventVersion?' · Events v'+r.eventVersion:'')+
      (winner?' · Award v'+winner.version:'')));
    body.append(summary,team);
    const tools=el('div','','report-actions');
    tools.append(close,link('Review XI in role planner',plannerPath(club.id)+'&'+new URLSearchParams({kind,fixture})));
    if(['friendly','division'].includes(kind))tools.append(link('Selection review','/?fixture='+encodeURIComponent(fixture)+'&club=1#selection'));
    container.replaceChildren(tools,hero,body);
  }catch{
    container.replaceChildren(el('p','This report is unavailable for your current club. Check the fixture in your calendar.'),close);
  }
  container.tabIndex=-1;
  container.focus({preventScroll:true});
  container.scrollIntoView({block:'start'});
}
