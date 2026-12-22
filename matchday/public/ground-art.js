// Orthographic projection. Rows rise away from the pitch, with the near sides painted last.
import {stands} from './ground-rules.js';
export function groundArt(ground,turn=0,selected=-1,choose=null){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  function add(tag,attrs){
    const el=document.createElementNS(svg.namespaceURI,tag);
    for(const [key,v] of Object.entries(attrs))el.setAttribute(key,v);
    svg.append(el);return el;
  }
  svg.setAttribute('viewBox','0 0 760 445');
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label',ground.name+' · '+ground.capacity.toLocaleString('en-GB')+' seats');
  const project=([x,y,z=0])=>{
    for(let k=0;k<turn;k++)[x,y]=[-y,x];
    return [380+1.38*x-1.04*y,227+.59*x+.78*y-1.65*z].map(n=>n.toFixed(1)).join(',');
  };
  const poly=(pts,fill,opacity=1)=>add('polygon',{points:pts.map(project).join(' '),fill,opacity});
  const line=(pts,stroke='#fafbe9',width=1.25)=>add('polyline',{points:pts.map(project).join(' '),fill:'none',stroke,'stroke-width':width});
  const rect=(x,y,w,h,z=0)=>[[x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z]];
  const plot=rect(-158,-120,316,240);
  poly(plot.map(([x,y])=>[x,y,-5]),'#102e2a');
  poly(plot,'#729184');
  poly(rect(-150,-112,300,224),'#bcc9be');
  poly(rect(-139,-102,278,204),'#91a49e');
  for(let i=-135;i<=135;i+=18){
    for(const y of [-115,115]){
      const [cx,cy]=project([i,y]).split(',');
      add('ellipse',{cx,cy,rx:8,ry:4,fill:'#123c32',opacity:.45});
      add('circle',{cx,cy:cy-5,r:6,fill:'#215d4a'});
      add('circle',{cx:cx-1,cy:cy-7,r:4,fill:'#478d60'});
    }
  }
  const levels=ground.municipal?[1,0,1,0]:ground.levels;
  const targets=[];
  function stand(side){
    const i=(side+4-turn)%4;
    const level=levels[i],end=i%2,half=end?66:102,sign=i===0||i===3?-1:1;
    const style=ground.sections?.[i]??ground;
    const {colour='#497266',roof='Open',decks=1}=style;
    const d=ground.municipal?9:12+level*3,h=ground.municipal?4:6+level*3+6*(decks-1);
    const at=(x,y,z)=>end?[sign*(106+y),x,z]:[x,sign*(71+y),z];
    const quad=(a,b,c,e,za,zb)=>[at(a,c,za),at(b,c,za),at(b,e,zb),at(a,e,zb)];
    if(choose){
      const near=level && (side===1||side===2);
      const outline=near?quad(-half,half,0,d+2,h+7,0):quad(-half,half,0,d+3,0,level?h+5:0);
      targets.push({i,outline,point:at(0,d+3,level?h+12:6)});
      if(!level){
        poly(outline,i===selected?'#e1fb89':'#f8fff6',.5);
        line([...outline,outline[0]],'#fff',2).setAttribute('stroke-dasharray','6 5');
      }
    }
    if(ground.works?.works[i]){
      const depth=12+ground.works.levels[i]*3,height=depth*.8;
      const steel='#425356',gold='#ffbb34';
      poly(quad(-half,half,0,depth,0,0),'#b49570');
      for(let x=-half;x<half;x+=12){
        const next=Math.min(half,x+12);
        line([at(x,0,1),at(x,depth,height),at(x,depth,0),at(next,depth,height)],steel,2);
        poly(quad(x,next,0,0,0,4),x%24===0?'#fff1cb':'#dc6d25');
      }
      for(let r=1;r<=4;r++){
        line([at(-half,depth,r*height/4),at(half,depth,r*height/4)],steel,1.6);
        line([at(-half,depth*r/4,height*r/4),at(half,depth*r/4,height*r/4)],'#ced1c6',1.7);
      }
      // Portable crane and suspended cable mark the part of the ground that is closed.
      const crane=(x,z)=>at(x,depth+4,z);
      line([crane(-13,0),crane(-13,43),crane(-9,43),crane(-9,0)],gold,2.7);
      for(let z=0;z<40;z+=5)line([crane(-13,z),crane(-9,z+5)],gold,1.4);
      line([crane(-29,39),crane(35,39)],gold,4);
      line([crane(-29,40),crane(-11,49),crane(35,40)],gold,1.5);
      line([crane(24,39),crane(24,24),crane(26,25)],steel,1.6);
      return;
    }
    if(!level)return;
    poly(quad(-half,half,0,d,0,0),'#334642');
    for(const x of [-half,half])poly([at(x,0,0),at(x,d,0),at(x,d,h),at(x,0,2)],'#526662');
    for(let j=0;j<decks;j++){
      const start=d*j/decks,finish=d*(j+1)/decks;
      const low=2+j*(h-2)/decks,high=2+(j+1)*(h-2)/decks-(j<decks-1?3:0);
      if(j){
        poly(quad(-half,half,start,start,low-3,low),'#1c3035');
        line([at(-half,start,low),at(half,start,low)],'#fff',1.7);
      }
      poly(quad(-half,half,start,finish,low,high),colour);
      for(let r=1;r<=level+3;r++){
        const t=r/(level+4),y=start+(finish-start)*t,z=low+(high-low)*t;
        line([at(-half,y,z),at(half,y,z)],'#ffffff50',.8);
      }
      for(let x=-half+12;x<half;x+=22)poly(quad(x,x+2,start,finish,low,high),'#e6e5da');
    }
    if(side===1||side===2){
      poly(quad(-half,half,d,d,0,h),side===2?'#485954':'#71807c');
      for(let x=-half+2;x<half;x+=9){
        line([at(x,d,0),at(x,d,h)],'#263e3d',1.5);
        poly(quad(x+1,x+6,d,d,2,h-4),'#223940');
      }
      poly(quad(-half,half,d,d,h-3,h),colour);
    }
    if(roof!=='Open'){
      const depth=roof==='Ring'?-.24*d:d*.45;
      for(let x=-half;x<=half;x+=half/2)line([at(x,d,h),at(x,d,h+5)],'#364b47',2);
      poly(quad(-half,half,depth,d+2,h+7,h+5),'#eef1e9');
      for(let x=-half+3;x<half;x+=6)line([at(x,depth,h+7),at(x,d+2,h+5)],'#a9bcb8',.9);
      poly(quad(-half,half,depth,depth,h+5,h+7),'#ced9d2');
      if(roof==='Ring')for(let x=-half+4;x<half;x+=22)
        line([at(x,depth,h+7),at(x,d/2,h+11),at(x,d,h+5)],'#4b6873',1.6);
    }
  }
  stand(0);stand(3);
  poly(rect(-105,-70,210,140),'#278751');
  for(let x=-96;x<96;x+=32)poly(rect(x,-62,16,124),'#429f59');
  const box=(x,y,w,h)=>{const p=rect(x,y,w,h);line([...p,p[0]]);};
  box(-96,-62,192,124);line([[0,-62],[0,62]]);
  line(Array.from({length:49},(_,i)=>[16*Math.cos(i*Math.PI/24),16*Math.sin(i*Math.PI/24)]));
  for(const s of [-1,1]){
    box(96*s,-36,-30*s,72);box(96*s,-16,-10*s,32);
    line([[96*s,-7],[96*s,-7,5],[96*s,7,5],[96*s,7]],'#fff',2);
    poly([[96*s,-7,5],[102*s,-7,3],[102*s,7,3],[96*s,7,5]],'#fff',.55);
  }
  stand(1);stand(2);
  for(const x of [-112,112])for(const y of [-78,78]){
    line([[x,y],[x,y,39]],'#39494b',2.4);
    const [cx,cy]=project([x,y,39]).split(',');
    add('rect',{x:cx-10,y:cy-5,width:20,height:10,rx:1,fill:'#fffbdc',stroke:'#506264','stroke-width':2});
  }
  if(choose){
    svg.setAttribute('role','group');
    for(const {i,outline,point} of targets){
      const zone=poly(outline,'transparent');
      zone.dataset.side=i;
      zone.onclick=()=>choose(i);
      if(selected===i)line([...outline,outline[0]],'#e7ff7c',3).setAttribute('pointer-events','none');
      const [x,y]=project(point).split(',').map(Number);
      const pin=add('g',{transform:'translate('+x+' '+Math.max(22,y)+')',tabindex:0,role:'button',
        'aria-label':'Edit '+stands[i]+' stand','aria-pressed':String(i===selected)});
      pin.append(add('rect',{x:-42,y:-18,width:84,height:36,rx:12,fill:i===selected?'#dffa86':'#153b32',stroke:'#fff'}));
      const text=add('text',{y:6,'text-anchor':'middle',fill:i===selected?'#143126':'white','font-size':18,'font-weight':700});
      text.textContent=(levels[i]?'':'+ ')+stands[i];pin.append(text);
      pin.onclick=()=>choose(i);
      pin.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();choose(i);}};
    }
  }
  return svg;
}
