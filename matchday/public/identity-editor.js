import {customCrest} from './coast-badge.js';
import {uniform} from './club-kit.js';
import {countryNames,shapes,patterns,cultures,kits,limits,defaults,validIdentity} from './identity-rules.js';
import {badges} from './recruitment-rules.js';

function node(tag,cls,...children){
  const el=document.createElement(tag);
  el.className=cls;
  el.append(...children);
  return el;
}
const place=x=>[x.city,countryNames[x.country]].filter(Boolean).join(', ');
export function matchesClub(c,q){
  const x=c.identity;
  return [c.name,'@'+c.handle,...c.aliases.flatMap(a=>[a.name,'@'+a.handle]),
    ...(x?[place(x),x.nickname,x.initials,x.shortName]:[])].join(' ').toLowerCase().includes(q);
}
export function profile(c,x=c.identity){
  const card=node('div','club-card');
  const title=node('div','club-title',node('b','',c.name),node('span','','@'+c.handle));
  if(c.foundedAt)title.append(node('span','','Est. '+new Date(c.foundedAt).getUTCFullYear()));
  if(!x){card.append(title);return card;}
  card.style.borderTopColor=x.secondary;
  title.append(node('div','',[x.shortName,x.nickname,place(x)].filter(Boolean).join(' · ')),
    node('div','',x.culture));
  card.append(node('div','club-heading',customCrest(x),title));
  if(x.motto)card.append(node('em','',x.motto));
  const strip=node('div','club-strip');
  for(const key of kits)strip.append(node('div','',uniform(x,key),key));
  card.append(strip);
  return card;
}
export function editor(c,publish){
  const x=structuredClone(c.identity??defaults(c.handle));
  if(!c.identity && c.squad?.recruitment?.badge)x.emblem=Math.max(0,badges.indexOf(c.squad.recruitment.badge));
  const root=node('div','club-studio'),preview=node('div',''),controls=node('div','studio-fields'),
    nav=node('div','studio-nav'),error=node('div','studio-error'),actions=node('div','studio-actions');
  error.setAttribute('role','alert');
  let tab=0,kit='Home';
  function update(){
    preview.replaceChildren(profile(c,x));
    error.textContent='';
  }
  function button(label,handler,active){
    const b=node('button','secondary',label);
    b.type='button';b.onclick=handler;
    if(active!==undefined)b.setAttribute('aria-pressed',String(active));
    return b;
  }
  function field(label,key,options,target=x){
    const input=node(options?'select':'input','');
    if(options){
      for(const item of options){
        const [value,text]=Array.isArray(item)?item:[item,item];
        input.add(new Option(text,value));
      }
    }else if(Object.hasOwn(limits,key))input.maxLength=limits[key];
    else input.type='color';
    input.setAttribute('aria-label',label);
    input.value=target[key];
    input.oninput=()=>{
      if(key==='initials')input.value=input.value.toUpperCase();
      const old=target[key];
      target[key]=key==='emblem'?Number(input.value):input.value;
      if(['primary','secondary','accent'].includes(key)){
        for(const k of kits)for(const part of ['shirt','trim','shorts','socks']){
          if(x[k][part]===old)x[k][part]=input.value;
        }
      }
      update();
    };
    controls.append(node('label','',label,input));
  }
  function show(index){
    tab=index;
    nav.replaceChildren(...['Club','Crest','Kits','Review'].map((name,i)=>button(name,()=>show(i),tab===i)));
    controls.replaceChildren();
    if(tab===0){
      field('Short name','shortName');field('Initials','initials');
      field('Nickname','nickname');field('City','city');
      field('Country','country',[['','Choose later'],...Object.entries(countryNames).sort((a,b)=>a[1].localeCompare(b[1]))]);
      field('Football culture','culture',cultures);field('Motto','motto');
    }else if(tab===1){
      field('Shape','shape',shapes);
      field('Emblem','emblem',['Chevrons','Sails','Moon','Crown','Lightning','Oak'].map((name,i)=>[i,name]));
      field('Primary','primary');field('Secondary','secondary');field('Accent','accent');
      controls.append(node('p','wide','Changing a colour updates matching kit panels. Fine-tune them under Kits.'));
    }else if(tab===2){
      controls.append(node('div','wide studio-nav',...kits.map(k=>button(k,()=>{kit=k;show(2);},k===kit))));
      field('Pattern','pattern',patterns,x[kit]);field('Collar','collar',['V-neck','Round'],x[kit]);
      for(const part of ['Shirt','Trim','Shorts','Socks'])field(part,part.toLowerCase(),null,x[kit]);
    }else controls.append(node('p','wide','Your crest and kits will appear on your profile and in new matches. Your choices have no effect on team strength.'));
    actions.replaceChildren();
    if(tab)actions.append(button('Back',()=>show(tab-1)));
    if(tab<3)actions.append(button('Next',()=>show(tab+1)));
    const save=button(c.id?'Save club identity':'Register club',()=>{
      for(const k in limits)x[k]=x[k].trim();
      update();
      if(!validIdentity(x)){
        error.textContent='Use 1–4 letters A–Z or digits for initials, different primary and secondary colours, and start each text field with a letter or number. Avoid unusual punctuation.';
        return;
      }
      publish(structuredClone(x));
    });
    save.className='';
    actions.append(save);
  }
  root.append(preview,nav,controls,error,actions,node('p','studio-note','Visible to other signed-in managers. Use club details only. You can edit these later for free.'));
  show(0);update();
  return root;
}
