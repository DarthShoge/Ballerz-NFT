import {badges} from './recruitment-rules.js';
function svgBox(box,cls){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('aria-hidden','true');svg.setAttribute('class',cls);
  svg.setAttribute('viewBox',box);
  return svg;
}
function path(svg,d,fill){
  const child=document.createElementNS(svg.namespaceURI,'path');
  child.setAttribute('d',d);child.setAttribute('fill',fill);svg.append(child);
}

// Only generated league opponents use these colours. A human club keeps
// its own shield even if its name resembles one of the synthetic teams.
const clubs=new Map([
  ['Alder Town',['#ffac91','#762c2b','M16 43 29 12l15 31H34v9h-8v-9zm9-14h10l-5-10z']],
  ['Beacon Vale',['#ffe59b','#254e56','M26 20h8l6 29H20zm-3-2 7-6 7 6zm-10 0h8v5l-8 3zm34 0h-8v5l8 3z']],
  ['Carrick City',['#a8cafa','#253964','M12 33 21 15l7 14 8-16 12 20zm0 4h36l-3 5H15zm6 9h24L30 55z']],
  ['Dale Wanderers',['#ffe7b9','#80364c','M12 22l18 17 18-17v10L30 50 12 32zm0-10 18 15 18-15v7L30 34 12 19z']],
  ['Elmbridge',['#93e0c6','#144a42','M13 29q17-17 34 0v10h-5v-6q-12-12-24 0v6h-5zm4 13h26l-3 5H20zM27 12h6v7h-6z']],
  ['Fenwick Albion',['#ded3fe','#443064','M15 14h30v7H15zm0 12h30v8H15zm1 13h28l-5 7H21zm9 12h10l-5 4z']],
  ['Grove Athletic',['#ffca67','#233b5d','M15 14h7v31l-7-7zm12-3h6v44l-6-5zm11 3h7v24l-7 7z']],
  ['Harbour Vale',['#a5daf0','#144363','M27 14h6v12h12v6H33v12l9-7 4 4-16 12-16-12 4-4 9 7V32H15v-6h12z']],
  ['Ivybridge United',['#efe2ae','#406336','M30 12l16 19-16 22-16-22zm0 10-8 9 8 12 8-12z']]
]);
const designs=[
  ['#facb64','#164336',null],
  ['#fff2d5','#ad3828','M29 12v26H15zm4 6v20h13zM12 41h36l-8 7H20zm9 10h18l-9 6z'],
  ['#c8eaff','#193b68','M37 15a18 18 0 1 0 9 27A18 18 0 0 1 37 15zm2 5 2 5 5 2-5 2-2 5-2-5-5-2 5-2z'],
  ['#fbc94f','#221e26','M12 22l10 7 8-13 8 13 10-7-4 17H16zm4 21h28l-4 5H20zM25 51h10l-5 5z'],
  ['#ffe7b2','#51356f','M31 13h13L32 30h12L21 55l6-20H16z'],
  ['#e1faa6','#1c5239','M26 52V40Q9 43 16 30Q12 22 23 21Q30 5 37 21Q48 22 44 30Q51 43 34 40V52Z']
];
const outlines={
  Shield:'M30 2 57 9v28Q54 55 30 66 6 55 3 37V9Z',
  Round:'M30 6a28 28 0 1 1 0 56 28 28 0 1 1 0-56',
  Diamond:'M30 1 59 34 30 67 1 34Z',
  Hexagon:'M30 2 57 18V50L30 66 3 50V18Z'
};
export function customCrest(x){
  const svg=svgBox('0 0 60 68','coast-badge');
  for(const [scale,colour] of [[1,x.secondary],[.91,x.accent],[.86,x.primary]]){
    path(svg,outlines[x.shape],colour);
    svg.lastChild.setAttribute('transform','translate(30 34) scale('+scale+') translate(-30 -34)');
  }
  path(svg,designs[x.emblem][2]??'M10 13 30 28 50 13v10L30 39 10 23zm0 18 20 15 20-15v10L30 56 10 41Z',x.secondary);
  svg.lastChild.setAttribute('fill-rule','evenodd');
  svg.lastChild.setAttribute('transform','translate(30 29) scale(.58) translate(-30 -34)');
  const label=document.createElementNS(svg.namespaceURI,'text');
  label.textContent=x.initials;
  for(const [k,v] of Object.entries({x:30,y:47,'text-anchor':'middle',fill:x.accent,'font-size':7,'font-weight':900,'font-family':'sans-serif'}))label.setAttribute(k,v);
  svg.append(label);
  return svg;
}
let current=badges[0],identity;
export function clubBadge(name,style){
  identity=style;
  current=badges.includes(name)?name:badges[0];
  for(const node of document.querySelectorAll('.coast-badge[data-club-badge]')){
    if(identity || node.dataset.clubBadge!==current)node.replaceWith(crest());
  }
}
export function crest(rival,badge=current){
  if(!rival && arguments.length<2 && identity){
    const svg=customCrest(identity);
    svg.dataset.clubBadge='custom';
    return svg;
  }
  const svg=svgBox('0 0 60 68','coast-badge');
  const choice=badges.includes(badge)?badge:badges[0];
  if(!rival)svg.dataset.clubBadge=choice;
  const [trim,field,design]=rival?(clubs.get(rival)??designs[0]):designs[badges.indexOf(choice)];
  path(svg,'M30 2 57 9v28Q54 55 30 66 6 55 3 37V9Z',trim);
  path(svg,'M30 7 52 13v23Q50 51 30 60 10 51 8 36V13Z',field);
  if(design){
    path(svg,design,trim);
    svg.lastChild.setAttribute('fill-rule','evenodd');
  }else{
    path(svg,'M12 21l18 15 18-15v9L30 46 12 30zm2 14 16 14 16-14q-2 11-16 19-14-8-16-19','#facb64');
    path(svg,'M30 10l2 5 6 .3-5 4 2 6-5-4-5 4 2-6-5-4 6-.3z','#fff1c4');
  }
  return svg;
}
