import {customCrest} from './coast-badge.js';
const marks={
  Solid:'',Stripes:'M31 10h7v54h-7zm15 0h7v54h-7zm15 0h7v54h-7Z',
  Hoops:'M26 18h48v6H26zm0 14h48v6H26zm0 14h48v6H26Z',
  Sash:'M28 10h13l31 43v10H61L28 18Z',
  Halves:'M50 10h22v53H50Z',Chevron:'M28 17l22 14 22-14v9L50 40 28 26Z'
};
export function uniform(x,key,number){
  const v=x[key],svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 100 128');
  svg.setAttribute('aria-label',key+' kit');
  svg.setAttribute('role','img');
  function draw(d,fill){
    if(!d)return;
    const p=document.createElementNS(svg.namespaceURI,'path');
    p.setAttribute('d',d);p.setAttribute('fill',fill);svg.append(p);
  }
  draw('M30 66h40l5 27-21 2-4-15-4 15-21-2Z',v.shorts);
  draw('M31 67h3l-4 26h-3zm35 0h3l4 26h-3Z',v.trim);
  draw('M30 99h13v24H30zm27 0h13v24H57Z',v.socks);
  draw('M30 101h13v3H30zm27 0h13v3H57Z',v.trim);
  draw('M39 5h22l16 6 16 20-15 9-6-9v32H28V31l-6 9-15-9 16-20Z',v.shirt);
  draw(marks[v.pattern],v.trim);
  draw('M7 31l15 9 2-3-15-9zm86 0-15 9-2-3 15-9Z',v.trim);
  draw('M23 11l5 20v32h9L32 25zm54 0-5 20v32h-9l5-38zM30 66h40v5H30Z','#0002');
  draw(v.collar==='V-neck'?'M38 5h24L50 20Z':'M38 5h24Q50 29 38 5Z',v.trim);
  draw(v.collar==='V-neck'?'M42 5h16l-8 10Z':'M42 5h16Q50 21 42 5Z','#172428');
  if(number!=null){
    svg.setAttribute('viewBox','0 0 100 65');
    const label=document.createElementNS(svg.namespaceURI,'text');
    label.textContent=number;
    for(const [k,v] of Object.entries({x:50,y:49,'text-anchor':'middle',fill:'white',stroke:'#102e27',
      'stroke-width':5,'paint-order':'stroke','font-size':29,'font-weight':900}))label.setAttribute(k,v);
    svg.append(label);
    return svg;
  }
  const badge=customCrest(x);
  badge.removeAttribute('class');
  for(const [k,n] of Object.entries({x:55,y:17,width:10,height:12}))badge.setAttribute(k,n);
  svg.append(badge);
  return svg;
}
