import {randomBytes} from 'node:crypto';

// Reserved handles and contextual terms are pilot moderation data, not legal findings.
export const protectedNames=[
  ['Ballerz','ballerz','ballerzofficial','ballerzsupport'],
  ['Arsenal FC','arsenal','arsenalfc','arsenalfootballclub','thegunners'],
  ['Manchester United','manchesterunited','manutd','manchesterunitedfc'],
  ['UEFA Champions League','uefa','uefachampionsleague','championsleague'],
  ['FIFA','fifa','fifaofficial'],
  ['Northbank Athletic','northbank','northbankathletic'],
  ['Eastport Rovers','eastport','eastportrovers']
].map(([canonical,...aliases])=>({canonical,aliases,scope:'club',context:'worldwide playtest',
  evidence:'Naming registry v0.1 and Matchday roster',reason:'Impersonation risk',reviewer:'league',status:'protected'}));

export function requireClub(ok,message='This wallet cannot perform that club action.'){
  if(!ok)throw new ClubError(message);
}
export class ClubError extends Error{}
export function cleanName(value){
  requireClub(typeof value==='string' && value.length<=100 && !/[\p{C}\p{Default_Ignorable_Code_Point}]/u.test(value),'Use visible text.');
  const name=value.normalize('NFKC').trim().replace(/ +/g,' ');
  requireClub([...name].length>=3 && [...name].length<=42 && /^[\p{L}\p{M}\p{N} .’'&-]+$/u.test(name)
    && /\p{L}/u.test(name),'Use 3–42 characters with at least one letter.');
  return name;
}
const ascii=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
 .replaceAll('ß','ss').replaceAll('ø','o').replaceAll('ł','l').replaceAll('æ','ae').replaceAll('œ','oe');
export function handleFor(value){
  const h=ascii(cleanName(value)).replace(/[’']/g,'').replace(/[ .&-]+/g,'-').replace(/^-|-$/g,'');
  requireClub(/^[a-z0-9-]{3,32}$/.test(h) && /[a-z]/.test(h),'Choose a 3–32 character Latin handle.');
  return h;
}
function near(a,b){
  if(b.length<6 || Math.abs(a.length-b.length)>1)return false;
  if(a.length<b.length)return near(b,a);
  for(let i=0;i<a.length;i++){
    if(a[i]===b[i])continue;
    return a.slice(i+1)===b.slice(i+(a.length===b.length?1:0)) ||
      (a[i]===b[i+1] && a[i+1]===b[i] && a.slice(i+2)===b.slice(i+2));
  }
  return true;
}
function skeleton(s){
  return ascii(s).replace(/[^a-z0-9]/g,'').replaceAll('0','o').replaceAll('1','l').replaceAll('5','s').replaceAll('3','e').replaceAll('4','a');
}
export function screening(name,handle,rules=protectedNames){
  const scripts=[/\p{Script=Latin}/u,/\p{Script=Cyrillic}/u,/\p{Script=Greek}/u];
  if(scripts.filter(r=>r.test(name)).length>1)return 'Mixed scripts';
  if(/[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(name))return 'Confusable script review';
  for(const value of [name,handle]){
    const test=skeleton(value);
    if(/^(admin|moderator|support|treasury|system|solflare|official)$/.test(test))return 'Reserved service';
    for(const {canonical,aliases} of rules){
      for(const alias of aliases){
        if(test===alias || test.includes(alias) || near(test,alias))return canonical;
      }
    }
  }
  return null;
}
export function suggestion(){
  // Use fresh bytes for this cosmetic choice. Node's cached randomInt buffer
  // can be detached after native validator setup in the same process.
  // Each accepted byte names exactly one entry with equal probability.
  const choose=xs=>{
    for(;;){
      for(const index of randomBytes(64))if(index<xs.length)return xs[index];
    }
  };
  const place=[choose(['Ash','River','Bracken','Silver','Willow','West','Red','East','Green','Fair','Holly','Stone']),
    choose(['brook','field','wick','ford','bridge','ton','mere','hill','haven','dale','mouth','chester'])].join('');
  return [place,choose(['Rovers','City','Athletic','United','Wanderers','Town','Vale','Albion'])].join(' ');
}
