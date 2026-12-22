import {withBar} from './rating-bar.js';
import {groups,skillText,scoutSummaryNode} from './player-ratings.js';
import {budget,choose,money,spent,squad} from './recruitment-rules.js';
import {attributeName} from './recruit-profiles.js';
import {portrait} from './player-art.js';

const jobs=[['','All positions'],['GK','Goalkeepers'],['DF','Defenders'],['MF','Midfielders'],['FW','Forwards']];
const pageSize=8;
const label=key=>({offBall:'Off the ball',aerial:'Aerial ability'}[key]??attributeName(key));
const node=(tag,text='',className='')=>Object.assign(document.createElement(tag),{textContent:text,className});
const button=(name,onclick)=>Object.assign(node('button',name),{type:'button',onclick});
const action=(text,input)=>{const l=node('label',text);l.append(input);return l;};
const field=choices=>{
  const select=node('select');
  for(const [value,name] of choices)select.add(new Option(name,value));
  return select;
};
const check=name=>{
  const input=Object.assign(node('input'),{type:'checkbox'});
  const tag=node('label','','toggle');tag.append(input,name);return {input,tag};
};

export function poolRows({pool,picks,pins,layout},{query='',position='',sort='profile',fits=false,pinned=false,fee=''}={}){
  const team=squad(pool,picks),text=query.trim().toLowerCase();
  return pool.flatMap((tiers,i)=>tiers.flat().flatMap((p,n)=>{
    const key=9*i+n,selected=picks[i]===n;
    const canPick=!!choose(picks,i,n),watch=pins.includes(key);
    const shirt=layout.slots[i],starter=layout.xi.includes(i);
    if((position&&position!==p.position)||(fits&&!canPick)||(pinned&&!watch)||
      (fee!==''&&String(p.cost)!==fee)||!(p.name+' '+p.role+' '+shirt).toLowerCase().includes(text))return [];
    const skills=p.keys.slice(0,2);
    const expanded=Object.hasOwn(p.profileRatings??{},sort) && Number.isFinite(p.profileRatings[sort]);
    const rank=sort==='young'?-p.age:sort==='potential'?p.assessment?.forecastRange?.[1]??p.range?.[1]??null:
      sort==='profile'?skills.reduce((sum,k)=>sum+Math.round(p.attributes[k]*5),0):
      expanded?Math.round(p.profileRatings[sort]):skills.includes(sort)?Math.round(p.attributes[sort]*5):null;
    if(rank===null)return [];
    const ordered=skills[1]===sort?skills.reverse():skills;
    const trade=ordered.map(k=>({skill:label(k),score:skillText(p,k,Math.round(p.attributes[k]*5)),
      difference:Math.round(p.attributes[k]*5)-Math.round(team[i].attributes[k]*5)}));
    if(expanded&&!skills.includes(sort))trade.unshift({skill:label(sort),score:skillText(p,sort,rank),
      difference:rank-Math.round(team[i].profileRatings?.[sort]??p.profileRatings[sort])});
    return [{key,i,n,selected,watch,canPick,shirt,starter,rank,trade,assessment:p.assessment,
      approximate:!!(p.assessment?.ranges||team[i].assessment?.ranges),
      name:p.name,id:p.id,role:p.role,age:p.age,range:p.range,cost:p.cost,
      replaces:team[i].name,left:budget-spent(picks)-p.cost+team[i].cost}];
  })).sort((a,b)=>b.rank-a.rank||a.cost-b.cost||a.key-b.key);
}

export function explorePool(box,{read,save,inspect}){
  const h=node('h2','Recruitment pool');h.id='pool-title';
  const head=node('div','','row');
  head.append(h,button('Close pool',()=>box.close()));
  const search=Object.assign(node('input'),{type:'search',placeholder:'Name, role or shirt',autocomplete:'off',maxLength:50});
  const position=field(jobs),fee=field([['','All fees'],['0','Free'],['100000','100,000 BB'],['300000','300,000 BB']]);
  const skills='finishing pace passing tackling aerial crossing vision positioning offBall handling reflexes oneOnOnes workRate dribbling stamina decisions'.split(' ');
  const sort=field([['profile','Speciality skills'],['young','Youngest'],
    ...skills.map(k=>[k,label(k)])]);
  const fits=check('Fits my budget'),pinned=check('Shortlisted only');
  const controls=node('div','','pool-controls'),count=node('p'),cards=node('div','','pool-rows');
  const bar=node('div','','pool-bar'),page=node('span');
  let index=0,saving=false;
  const move=step=>{index+=step;draw();count.focus();};
  count.tabIndex=-1;
  const back=button('Previous',()=>move(-1));
  const next=button('Next',()=>move(1));
  const clear=button('Clear filters',()=>{
    search.value=position.value=fee.value='';sort.value='profile';
    fits.input.checked=pinned.input.checked=false;reset();search.focus();
  });
  const change=async row=>{
    if(saving)return;
    const {pins}=read();
    const list=row.watch?pins.filter(k=>k!==row.key):[...pins,row.key];
    saving=true;box.inert=true;
    try{
      if(await save(list)){
        box.inert=false;draw();(cards.querySelector('[data-pin="'+row.key+'"]')??search).focus();
      }
    }finally{saving=false;box.inert=false;}
  };
  controls.append(action('Search pool',search),action('Position group',position),action('Signing fee',fee),action('Rank by',sort));
  const filters=node('div','','pool-switches');
  filters.append(fits.tag,pinned.tag,clear);
  bar.append(back,page,next);
  box.oncancel=event=>{if(saving)event.preventDefault();};
  count.setAttribute('role','status');
  box.append(node('small','Coast League   /   Scouting'),head,controls,filters,count,cards,bar,
    node('p','Rank by a visible skill or compare each player’s two specialities. Differences compare the current pick in each place. A shortlist saves up to 18 names until you sign. Comparing changes no picks.'));
  function reset(){index=0;draw();}
  // A search change also fires at blur. Rebuilding there would remove the
  // focused result between pointerdown and click.
  position.onchange=fee.onchange=sort.onchange=filters.onchange=search.oninput=reset;
  function draw(){
    const data=read();
    if(data.pool[0][0][0].range && !sort.querySelector('option[value=potential]'))sort.add(new Option('Forecast high','potential'));
    for(const key of Object.values(groups).flat()){
      if(data.pool[0][0][0].profileRatings?.[key]!==undefined && !sort.querySelector('option[value="'+key+'"]'))
        sort.add(new Option(label(key),key));
    }
    const rows=poolRows(data,{query:search.value,position:position.value,fee:fee.value,sort:sort.value,
      fits:fits.input.checked,pinned:pinned.input.checked});
    const pages=Math.max(1,Math.ceil(rows.length/pageSize));
    index=Math.max(0,Math.min(index,pages-1));
    const from=index*pageSize;
    count.textContent=rows.length+' of 162 players · '+data.pins.length+' shortlisted · '+money(budget-spent(data.picks))+' left';
    back.disabled=index===0;next.disabled=index===pages-1;
    page.textContent=(index+1)+' / '+pages;
    bar.hidden=pages===1;
    cards.replaceChildren();
    if(!rows.length)cards.append(node('p','No matches. Try another speciality or clear the filters.'));
    for(const row of rows.slice(from,from+pageSize)){
      const tile=node('article'),heading=node('div','','candidate-name'),id=node('div');
      id.append(node('b',row.name),node('span',row.role+' · '+row.age+' yrs'),
        node('span',(row.starter?'XI':'Bench')+' · '+row.shirt+' · '+(row.selected?'Current pick':'For '+row.replaces)));
      heading.append(portrait(row.id),id);
      const skill=node('div','','candidate-readings');
      for(const s of row.trade){
        const line=node('span',s.skill+' ');
        line.append(withBar(node('b',s.score),s.score));
        if(!row.approximate)line.append(node('em',s.difference?(s.difference>0?' +':' ')+s.difference:' =',s.difference<0?'down':'up'));
        skill.append(line);
      }
      skill.append(row.assessment?scoutSummaryNode(row):
        withBar(node('span',row.range?'Estimate '+row.range.join('–'):'Unscouted'),row.range,1000));
      const fee=node('div','','candidate-cost');
      fee.append(node('b',row.cost?money(row.cost):'Free'),node('span',row.canPick?money(row.left)+' left':
        row.left<0?money(-row.left)+' short':'Cornerstone limit'));
      const tools=node('div','','candidate-buttons');
      const pin=button(row.watch?'Remove':'Shortlist',()=>change(row));
      pin.dataset.pin=row.key;
      pin.setAttribute('aria-label',pin.textContent+' '+row.name);
      pin.disabled=!row.watch&&data.pins.length>=18;
      const compare=button('Compare',()=>{if(!saving){box.close();inspect(row.i,row.n);}});
      compare.setAttribute('aria-label','Compare '+row.name);
      tools.append(pin,compare);
      tile.append(heading,skill,fee,tools);cards.append(tile);
    }
  }
  return ()=>{draw();box.showModal();box.scrollTop=0;search.focus();};
}
