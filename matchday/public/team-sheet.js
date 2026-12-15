import {squadPath} from './squad-links.js';

// Preserve the manager's picks first. A late absence must not displace a fit starter.
export function selectXI(sheet,shape,previous=[]){
  const pool=[...sheet.fit].sort((a,b)=>b.ability-a.ability);
  if(shape.id==='4-4-2')pool.push(...sheet.xi.filter(p=>p.kind==='stand-in'));
  const chosen=shape.positions.map((position,i)=>pool.find(p=>p.id===previous[i] && p.position===position));
  const used=new Set(chosen.filter(Boolean));
  return chosen.map((player,i)=>{
    if(player)return player;
    const fits=p=>p.position===shape.positions[i] && !used.has(p);
    const next=pool.find(p=>fits(p) && previous.includes(p.id))??pool.find(fits);
    used.add(next);
    return next;
  });
}

export function shapeLines(id){
  if(id==='4-4-2 diamond')return [1,4,1,2,1,2];
  if(id==='4-3-3 DM')return [1,4,1,2,3];
  return [1,...id.split('-').map(Number)];
}

export function teamSheet(club,g,{el,p,button,details,send},rolePlan){
  const option=(value,label)=>{
    const node=el('option',label);node.value=value;return node;
  };
  const shape=el('select',...g.formations.map(f=>option(f.id,f.id)));
  const style=el('select',...g.styles.map(s=>option(s.id,s.label)));
  // A submitted sheet always wins. Neutral qualifiers use temporary players.
  const source=g.receipt??(!g.neutral && rolePlan);
  const saved=source?.formation??'4-4-2';
  let layout=g.formations.find(f=>f.id===saved)??g.formations[0];
  shape.value=layout.id;
  style.value=source?.tactic??'balanced';
  let players=selectXI(g,layout,source?.xi),selected=10;
  const preview=details('Check the eleven players before signing');
  const note=p(''),pitch=el('div'),bench=el('div'),warning=p('');
  const review=details('Review starting XI');
  review.open=!g.receipt;
  pitch.className='team-pitch';bench.className='team-bench';
  const message=()=>note.textContent=g.styles.find(s=>s.id===style.value).description;
  const hint=()=>warning.textContent=layout.id==='4-4-2' && g.cover.need?
    g.cover.need+' fixture-only AI stand-ins. '+(g.computer?'No cup rewards.':
      g.cover.eligible?'Within the reward allowance.':'Points only. No BB or completion credit.'):
    g.neutral?'Temporary squads use 4-4-2.':'Other formations require eleven available players in the right positions.';
  function render(){
    pitch.replaceChildren();
    const list=el('ol');
    players.forEach((player,i)=>list.append(el('li',layout.slots[i]+' · '+player.name)));
    preview.querySelector('ol')?.remove();
    preview.append(list);
    let i=0;
    for(const n of shapeLines(layout.id)){
      const line=el('div');
      for(let j=0;j<n;j++,i++){
        const index=i,player=players[i],slot=layout.slots[i];
        const shirt=button('',()=>{
          selected=index;render();pitch.querySelector('[aria-pressed=true]').focus({preventScroll:true});
        });
        shirt.append(el('b',slot),el('span',player.kind==='stand-in'?'AI':player.name.split(' ').at(-1)));
        shirt.setAttribute('aria-label',slot+' · '+player.name);
        shirt.setAttribute('aria-pressed',String(selected===i));
        line.append(shirt);
      }
      pitch.prepend(line);
    }
    const player=players[selected],slot=layout.slots[selected];
    bench.replaceChildren(el('strong',slot+' · '+player.name));
    if(player.kind==='stand-in'){
      bench.append(p('Automatic cover for this position. Select another shirt to edit your team.'));
      return;
    }
    const choices=g.fit.filter(x=>x.position===player.position);
    const change=el('select',...choices.map(x=>{
      const index=players.indexOf(x);
      return option(x.id,x.name+' · '+x.ability+(index<0?' · Reserve':index===selected?'':' · Swap with '+layout.slots[index]));
    }));
    change.value=player.id;
    change.onchange=()=>{
      const next=choices.find(x=>x.id===change.value);
      const swap=players.indexOf(next);
      if(swap>=0)players[swap]=player;
      players[selected]=next;
      render();bench.querySelector('select').focus({preventScroll:true});
    };
    bench.append(el('label','Player at '+slot,change));
    if(!g.neutral){
      const link=el('a','View player profile');link.href=squadPath(club,player.id);
      link.target='_blank';link.rel='noopener';bench.append(link);
    }
  }
  shape.onchange=()=>{
    layout=g.formations.find(f=>f.id===shape.value);
    players=selectXI(g,layout,players.map(p=>p.id));
    hint();render();
  };
  style.onchange=message;
  const controls=el('div');
  controls.className='team-controls';
  if(!g.neutral)controls.append(el('label','Formation',shape));
  controls.append(el('label',g.neutral?'Qualifier tactics':'Playing style',style));
  if(source && !g.receipt)review.append(p('From your saved role plan. Review and sign this fixture separately.'));
  review.append(controls,note,warning);
  if(g.receipt && (saved!==layout.id || players.some((p,i)=>g.receipt.xi[i]!==p.id))){
    review.append(el('strong','Availability has changed. This is a suggested revision. Your signed sheet stays on file until you sign again.'));
  }
  review.append(p('Select a shirt to change the player or swap positions.'),pitch,bench,preview,
    button(g.receipt?'Revise competitive sheet':'Submit competitive sheet',()=>{
      const xi=players.map(x=>x.id).join(',');
      send(g.neutral?'qualifierSheet':'squadTactics',{fixture:g.fixture,xi,
        ...(!g.neutral && {formation:layout.id}),tactic:style.value});
    }));
  hint();message();render();
  return review;
}
