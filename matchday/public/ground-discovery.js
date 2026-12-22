// Rotate the featured group and keep a separate slot for the least visited clubs.
// Exact handle and name searches always use the normal directory.
export function visitorBadge(stamps){
  return stamps>=7?'Home end regular':stamps>=3?'Returning supporter':stamps?'Groundhopper':'First visit';
}
export function features(clubs){
  const choices=clubs.filter(c=>c.community?.canVisit);
  if(!choices.length)return [];
  const week=choices[0].community.week;
  const order=[...choices].sort((a,b)=>b.community.prestige-a.community.prestige||a.id.localeCompare(b.id));
  const top=order.slice(0,Math.min(3,Math.ceil(order.length/3)));
  const featured=top[week%top.length];
  const rest=order.filter(c=>c!==featured);
  const low=Math.min(...rest.map(c=>c.community.visitors));
  const fresh=rest.filter(c=>c.community.visitors===low);
  return [featured,fresh[week%fresh.length]].filter(Boolean);
}
