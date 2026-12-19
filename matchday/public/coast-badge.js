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
export function crest(rival){
  const svg=svgBox('0 0 60 68','coast-badge');
  const [trim,field,design]=clubs.get(rival)??['#facb64','#164336',null];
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
