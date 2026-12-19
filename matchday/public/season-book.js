import {squadPath} from './squad-links.js';
import {reportPath} from './club-form.js';
import {portrait} from './player-art.js';
import {el,group,link} from './club-shell.js';

const columns=[['apps','Apps','Appearances'],['starts','Starts','Starts'],['minutes','Min','Minutes'],
  ['goals','G','Goals'],['assists','A','Assists'],['saves','Saves','Saves'],['awards','POTM','Player of the Match'],
  ['rating','Avg','Mean appearance rating']];

export function seasonBook(m){
  const {record}=m.league;
  const header=el('h2',m.completed===18?'Your season in numbers':'Season so far');
  const stage=el('span',m.completed+' of 18 rounds · Coast League','over');
  const box=group('season-book',group('row',header,stage));
  if(!m.completed){
    box.append(el('p','Your first league result will open the season record. Friendlies sit in Reports.'),link('Opening fixture','/division.html'));
    return box;
  }
  if(!record || record.through!==m.completed){
    box.append(el('p','Your season record is still catching up. Check the individual reports.'),link('Reports',m.history));
    return box;
  }
  if(record.missing.length)box.append(el('p','Partial totals. Missing reports for rounds '+record.missing.join(', ')+'.','partial'));
  if(record.abandoned.length)box.append(el('p','Includes actual play before abandonment in rounds '+record.abandoned.join(', ')+'. Official standings use the rulings.'));
  const rows=m.club.squad.players.map(p=>({player:p,form:record.players.find(r=>r.id===p.id)}));
  const order=key=>(a,b)=>(b.form?.[key]??-1)-(a.form?.[key]??-1) ||
    (b.form?.minutes??0)-(a.form?.minutes??0) || a.player.name.localeCompare(b.player.name);
  function event(label,n){
    const game=m.calendar.find(g=>g.round===n);
    return link(label+' · R'+n+' vs '+game.opponent,reportPath(m.club.id,'division',game.fixture));
  }
  const leads=group('season-stars');
  const named=new Set();
  for(const [key,what] of [['goals','goals'],['assists','assists'],['saves','saves'],['awards','awards'],['minutes','minutes']]){
    const pick=rows.slice().sort(order(key)).find(r=>!named.has(r.player.id)&&r.form?.[key]);
    if(!pick)continue;
    const {player,form}=pick;
    named.add(player.id);
    const amount=form[key];
    leads.append(group('season-star',portrait(player.id),
      group('',el('span',amount+' '+(amount===1?what.slice(0,-1):what),'over'),
        link(player.name,squadPath(m.club.id,player.id)),
        key==='goals'?event('First goal',form.firstGoal):event('Best rating',form.bestRound))));
    if(named.size===3)break;
  }
  box.append(leads);
  const table=el('table'),thead=el('thead'),labels=el('tr'),tbody=el('tbody');
  table.setAttribute('aria-label','Coast League player totals');
  const th=el('th','Player');th.scope='col';labels.append(th);
  const region=group('season-table',table);
  region.tabIndex=0;
  region.setAttribute('role','region');region.setAttribute('aria-label','Season statistics by player');
  const keys=new Map();
  function draw(key){
    for(const [id,{heading,button,name}] of keys){
      if(id===key)heading.setAttribute('aria-sort','descending');
      else heading.removeAttribute('aria-sort');
      button.textContent=name+(id===key?' ↓':'');
    }
    tbody.replaceChildren();
    for(const {player,form} of rows.slice().sort(order(key))){
      const row=el('tr'),cell=el('th');cell.scope='row';
      cell.append(link(player.name,squadPath(m.club.id,player.id)),el('small',player.profile));
      row.append(cell);
      for(const [k] of columns)row.append(el('td',!form?'–':k==='rating'?form.rating.toFixed(2):form[k]));
      const details=el('td');
      if(form){
        const more=el('details');
        more.append(el('summary','Moments'),event('Debut',form.debut));
        if(form.firstGoal)more.append(event('First goal',form.firstGoal));
        more.append(event('Best rating '+form.best.toFixed(1),form.bestRound));
        details.append(more);
      }else details.textContent='No appearance recorded';
      row.append(details);
      tbody.append(row);
    }
  }
  for(const [key,name,description] of columns){
    const heading=el('th'),button=el('button',name);
    heading.scope='col';button.type='button';
    button.setAttribute('aria-label','Sort by '+description.toLowerCase());
    button.title=description;
    keys.set(key,{heading,button,name});
    button.onclick=()=>draw(key);
    heading.append(button);labels.append(heading);
  }
  labels.append(el('th','Match reports'));
  thead.append(labels);table.append(thead,tbody);draw('minutes');
  box.append(region,el('p','Choose a column to sort. Minutes include added time. A dash means no appearance on record. Only Coast League reports count here.'));
  return box;
}
