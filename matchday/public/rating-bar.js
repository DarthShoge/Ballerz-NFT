// The graphic is decorative. Keep the visible numeric interval as the
// accessible value and use only the two endpoints delivered to the client.
export function ratingBar(range,max=100){
  if(typeof range==='string' && /^\d+–\d+$/.test(range))range=range.split('–').map(Number);
  if(!Array.isArray(range) || range.length!==2)return '';
  const [lo,hi]=range;
  if(![lo,hi,max].every(Number.isFinite) || lo<0 || lo>=hi || hi>max)return '';
  return '<i class="rating-band" aria-hidden="true" style="--lower:'+100*lo/max+'%;--upper:'+100*hi/max+'%"></i>';
}

export function withBar(element,range,max){
  const bar=ratingBar(range,max);
  if(bar)element.insertAdjacentHTML('beforeend',bar);
  return element;
}

export function skillLine(name,score){
  const line=document.createElement('span');
  line.className='skill-line';
  line.textContent=name+' ';
  const value=document.createElement('b');
  value.textContent=score;
  line.append(value);
  return withBar(line,score);
}
