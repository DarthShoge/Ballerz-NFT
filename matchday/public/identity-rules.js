export const shapes=['Shield','Round','Diamond','Hexagon'];
export const patterns=['Solid','Stripes','Hoops','Sash','Halves','Chevron'];
export const cultures=['Community club','Academy focused','Attacking football','Defensive discipline','Possession football','Global ambition'];
export const kits=['Home','Away','Third','Keeper'];
export const countries=('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split(' ');
const regions=new Intl.DisplayNames('en',{type:'region'});
const nations={ENG:'England',SCO:'Scotland',WAL:'Wales',NIR:'Northern Ireland'};
export const countryNames=Object.freeze({...Object.fromEntries(countries.map(c=>[c,regions.of(c)])),...nations});
export const limits={shortName:20,initials:4,nickname:30,city:40,motto:72};
export function defaults(handle){
  const primary='#104c41',secondary='#f4c766',accent='#fff7df';
  const kit=(pattern,shirt,trim,shorts,socks)=>({pattern,shirt,trim,shorts,socks,collar:'V-neck'});
  return {shortName:'',initials:handle.replace(/[^a-z0-9]/gi,'').slice(0,3).toUpperCase()||'FC',
    nickname:'',city:'',country:'',motto:'',culture:cultures[0],shape:shapes[0],emblem:0,
    primary,secondary,accent,
    Home:kit('Stripes',primary,secondary,primary,secondary),
    Away:kit('Sash',accent,primary,accent,primary),
    Third:kit('Halves','#292449','#9580ec','#292449','#9580ec'),
    Keeper:kit('Chevron','#ef6837','#261c29','#261c29','#ef6837')};
}
const exact=(o,sample)=>o && Object.getPrototypeOf(o)===Object.prototype &&
  Object.keys(o).length===Object.keys(sample).length && Object.keys(sample).every(k=>Object.hasOwn(o,k));
const colour=s=>typeof s==='string' && /^#[0-9a-f]{6}$/i.test(s);
export function validIdentity(x){
  const base=defaults('');
  return Boolean(exact(x,base) && Object.entries(limits).every(([k,len])=>{
    const v=x[k];
    return typeof v==='string' && v.length<=len && v.trim()===v &&
      (!v || /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .&’'!-]*$/u.test(v));
  }) && /^[A-Z0-9]{1,4}$/.test(x.initials) && typeof x.country==='string' &&
    (!x.country || Object.hasOwn(countryNames,x.country)) &&
    shapes.includes(x.shape) && cultures.includes(x.culture) && Number.isInteger(x.emblem) && x.emblem>=0 && x.emblem<6 &&
    [x.primary,x.secondary,x.accent].every(colour) && x.primary.toLowerCase()!==x.secondary.toLowerCase() &&
    kits.every(k=>{
      const v=x[k];
      return exact(v,base.Home) && patterns.includes(v.pattern) && ['V-neck','Round'].includes(v.collar) &&
        [v.shirt,v.trim,v.shorts,v.socks].every(colour);
    }));
}
