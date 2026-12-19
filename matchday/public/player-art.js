// Printed squad portraits. Use the stable public player ID alone, never the
// private forecast, ability, wage, age, name or signing tier.
const skins=[['#edbb87','#bd755a'],['#a9633b','#753e2c'],['#874e34','#592f25'],
  ['#674032','#452620'],['#ffd2a7','#d78e6f'],['#c7875a','#99553c']];
const hair=['#241d22','#49261e','#684132','#362223','#241d22','#8e5032','#cca164','#101c1d'];
const cuts=[
 'M29 37L28 21Q31 10 48 12T72 15L71 36L66 28L66 22L34 24L33 32Z',
 'M29 33Q19 29 23 21Q17 16 27 11Q28 5 37 7Q41 0 47 5Q52 0 59 6Q69 2 71 11Q80 10 76 20Q83 26 71 34L65 22Q57 27 53 21Q46 28 39 22L33 26L32 35Z',
 'M29 35C26 23 27 11 40 12C48 5 64 11 67 3C82 22 64 24 55 24L36 22L32 34Z',
 'M29 39L29 20Q29 12 47 12Q70 10 71 22V37H68L65 24L52 20L34 23L32 38Z',
 'M27 36Q24 18 28 13L35 19L32 9L43 13L46 4L51 9L62 4L60 11L72 10L68 16L77 15L72 33L65 25L49 19L36 26L31 38Z',
 'M30 35L29 17L46 12L49 6L54 8L63 6L66 16L71 22L69 38L65 27L55 23L39 22L33 28Z',
 'M29 40Q25 15 39 13L57 10L72 18L70 36L64 23Q44 29 32 25L32 36Z',
 'M29 30Q28 3 56 9Q73 9 71 30L68 23Q60 22 55 17L33 21L32 31Z'
];
const backgrounds=['#cbdcbc','#f8d889','#add5dc','#f0b593','#d4d5e5','#d6e48f'];
export function likeness(id){
  let seed=2166136261;
  for(const c of id)seed=Math.imul(seed^c.charCodeAt(0),16777619);
  const pick=values=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return values[Math.floor(seed/4294967296*values.length)];
  };
  return {skin:pick(skins),hair:pick(hair),cut:pick(cuts),background:pick(backgrounds),
    jaw:pick([35,38,40]),eyes:pick([35,36,37]),brow:pick([28,29,30,31]),beard:pick([0,0,0,1,2]),
    smile:pick([50,52,54,55]),turn:pick([-1,1])};
}
export function portrait(id){
  const {skin:[base,shade],hair,cut,background,jaw,eyes,brow,beard,smile,turn}=likeness(id);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 100 86');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('class','player-art');
  const path=(d,fill,stroke,width=1)=>{
    const p=document.createElementNS(svg.namespaceURI,'path');
    p.setAttribute('d',d);
    p.setAttribute('fill',fill);
    if(stroke){
      p.setAttribute('stroke',stroke);
      p.setAttribute('stroke-width',width);
      p.setAttribute('stroke-linecap','round');
    }
    svg.append(p);
  };
  path('M0 0H100V86H0Z',background);
  path('M0 59L69 0H77L0 67ZM0 72L85 0H89L0 76Z','#fff8');
  path('M0 86L6 73L36 62H64L94 73L100 86Z','#123b31');
  path('M10 71L32 63L34 66L11 74ZM90 71L68 63L66 66L89 74Z','#def677');
  path('M32 64L38 61H62L68 64L50 80Z','#fff6cf');
  path('M38 46H62V64L50 74L38 64Z',shade);
  path('M38 55L57 63L48 72L38 64Z',base);
  path('M32 33Q21 26 28 42L33 44M68 33Q79 26 72 42L67 44',shade);
  path(`M30 24Q31 11 50 11Q69 11 70 25L67 46L${100-jaw} 55L55 61H45L${jaw} 55L33 46Z`,base);
  path(`M55 16L69 21L67 46L${100-jaw} 55L55 61H45L57 54L62 43L60 32Z`,shade);
  path(cut,hair);
  for(const dir of [-1,1]){
    const x=50+dir*9;
    path(`M${x-dir*5} 31L${x+dir*4} ${brow}`,'none',hair,2.6);
    path(`M${x-5} ${eyes}Q${x} ${eyes-3} ${x+5} ${eyes}Q${x} ${eyes+3} ${x-5} ${eyes}`,'#fff4d3');
    path(`M${x+turn} ${eyes-1}v1.8`,'none','#251d1d',3);
  }
  path('M49 35L47 44L53 45L51 43Z',shade);
  if(beard===1)path('M32 37L39 48L46 53H54L62 47L68 37L65 51L55 61H45L35 51Z',hair);
  if(beard===2)path('M40 51L46 46H54L60 51L52 49H48Z',hair);
  path(`M44 50Q50 ${smile} 56 50`,'none','#422520',1.6);
  return svg;
}
