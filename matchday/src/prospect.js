import {createHash,randomBytes,randomInt} from 'node:crypto';
import {PublicKey} from '@solana/web3.js';
import {transferTerms} from './player-transfer.js';

export const rules='ballerz/prospect/1';
export const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function ensure(ok){
  if(!ok)throw Error('Invalid footballer evidence.');
}
const positions={
  GK:['Handling','Reflexes','Positioning'],DF:['Tackling','Heading','Positioning'],
  MF:['Passing','Technique','Vision'],FW:['Finishing','Pace','Movement']
};
const number=(n,min,max)=>Number.isSafeInteger(n) && n>=min && n<=max;
const band=(n,width)=>{
  const start=Math.min(1000-width,Math.floor(n/width)*width);
  return [start,start+width];
};
export function createProspect(input,mint,issuer,genesis,at,ceiling=randomInt(input.ability,1001)){
  const {name,position,age,ability,attributes,fee,wages,opens}=input;
  ensure(typeof name==='string' && /^[\p{L}][\p{L} '-]{1,48}\p{L}$/u.test(name) &&
    typeof position==='string' && Object.hasOwn(positions,position) &&
    number(age,15,40) && number(ability,0,1000) && number(ceiling,ability,1000));
  ensure(number(at,1,8640000000000000) && number(opens,at+1,8640000000000000));
  transferTerms({price:fee,wages});
  const skills=positions[position].map(skill=>{
    ensure(number(attributes[skill],1,20));return [skill,attributes[skill]];
  });
  const [id,authority,chain]=[mint,issuer,genesis].map(k=>String(new PublicKey(k)));
  const profile={rules,id,authority,chain,name,position,age,ability,skills,fee,wages,at,opens,range:band(ceiling,200)};
  const salt=randomBytes(32).toString('hex');
  return {profile,ceiling,salt,commitment:digest([rules,profile,ceiling,salt])};
}

export function estimate(ceiling){return band(ceiling,50);}

// No secret or private club identifiers enter the hash chain of public events.
export function replay(profile,commitment,events,reveal){
  let current=profile.ability,peak=current,hash=digest([rules,profile,commitment]),last=profile.at;
  const skills=new Map(profile.skills.map(([s,n])=>[s.toLowerCase(),1000*n]));
  const used=new Set();
  let retired=false;
  const hashes=[hash];
  for(const entry of events){
    const {version,type,source,at,before,after}=entry;
    ensure(!retired && version===rules && typeof source==='string' && source && !used.has(source) &&
      number(at,last,8640000000000000) && before===current && number(after,0,1000));
    used.add(source);
    if(type==='retirement'){ensure(before===after);retired=true;}
    else if(type==='training'){
      if(entry.skill){
        const {name,from,to}=entry.skill;
        ensure(typeof name==='string' && number(from,1000,20000) && number(to,1000,20000));
        const key=name.toLowerCase();
        ensure(!skills.has(key)||skills.get(key)===from);
        skills.set(key,to);
      }
    }else ensure(type==='reading');
    last=at;current=after;peak=Math.max(peak,current);
    hash=digest([hash,entry]);hashes.push(hash);
  }
  if(reveal){
    ensure(retired && number(reveal.ceiling,peak,1000) && /^[0-9a-f]{64}$/.test(reveal.salt) &&
      digest([rules,profile,reveal.ceiling,reveal.salt])===commitment &&
      digest(band(reveal.ceiling,200))===digest(profile.range));
  }
  return {peak,current,retired,hash,hashes};
}
