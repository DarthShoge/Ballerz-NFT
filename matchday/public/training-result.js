export const skillName=value=>value==='firstTouch'?'First touch':value[0].toUpperCase()+value.slice(1);

export function describeResult({skill,result}) {
  if (!result) return 'Completed workload recorded. No development result recorded.';
  const ability='Overall ability '+result.beforeAbility+' → '+result.ability+'.';
  if (!result.skillChange) return ability+' No individual skill reading recorded.';
  const {beforeMilli,afterMilli}=result.skillChange;
  const before=Math.round(beforeMilli/1000),after=Math.round(afterMilli/1000);
  const delta=(afterMilli-beforeMilli)/1000;
  const label=skillName(skill);
  if (!delta) return ability+' '+label+' stayed at '+afterMilli/1000+'.';
  const change=label+' '+(delta>0?'+':'')+delta+' points ('+beforeMilli/1000+' → '+afterMilli/1000+').';
  const rating=before===after?'Displayed rating stays at '+after+'. Fraction carried forward.':
    'Displayed rating '+before+' → '+after+'.';
  return ability+' '+change+' '+rating;
}
