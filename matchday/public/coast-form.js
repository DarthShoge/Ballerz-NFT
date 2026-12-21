import {attributeName} from './recruit-profiles.js';

// Public team tendencies for the nine generated opponents. No AI team
// sheets, future simulations, private potential or hidden instructions.
const approaches={
  press:['High press','They close down loose touches and backward passes.','Who can turn away from pressure?','MF','firstTouch','passing'],
  balanced:['Balanced','They combine mixed passing with a mid-block.','Who can find a pass through midfield?','MF','vision','passing'],
  counter:['Counterattack','They sit deep and leave a break on up front.','Who can cover a break?','DF','pace','positioning'],
  possession:['Keep possession','They build patiently with close support.','Who can win it back in midfield?','MF','tackling','positioning'],
  gegenpress:['Gegenpress','They press on losing the ball and hold a high line.','Who could run in behind?','FW','pace','offBall'],
  tiki:['Tiki-taka','They combine through the middle and press after a loss.','Who can close the central passing lanes?','MF','positioning','stamina'],
  vertical:['Vertical possession','They play out short before speeding up through the middle.','Who can disrupt the first pass?','FW','workRate','pace'],
  wing:['Wing play','They look for width and floated crosses.','Who can defend the cross?','DF','aerial','positioning'],
  direct:['Direct outlet','They play long and look for the second ball.','Who can win the first duel?','DF','aerial','tackling']
};
export function clubForm(world,id){
  const team=world.teams.find(t=>t.id===id);
  const row=world.table.find(t=>t.club===id);
  if(!world.recruitment || !row || (!team && id!=='manager'))return null;
  const games=world.games.filter(g=>g.sides.includes(id)).sort((a,b)=>a.round-b.round).map(g=>{
    const home=g.sides[0]===id,other=g.sides[Number(home)];
    const opponent=other==='manager'?world.club?.name??'Your club':world.teams.find(t=>t.id===other)?.name;
    const final=g.round<=world.completed?g.final:null;
    const score=final?.score;
    const ours=score && score[Number(!home)],theirs=score && score[Number(home)];
    const result=!final?null:!score?'–':ours===theirs?'D':ours>theirs?'W':'L';
    return {round:g.round,opponent,home,result,opponentId:other,
      line:opponent+(home?' (H)':' (A)')+(final?(score?' · '+ours+'–'+theirs:' · Abandoned'):'')};
  });
  const completed=games.filter(g=>g.result);
  const data={name:team?.name??world.club?.name??'Your club',position:world.table.indexOf(row)+1,
    played:row.played,points:row.points,for:row.gf,against:row.gf-row.gd,games,
    form:completed.slice(-5),lastMeeting:completed.findLast(g=>g.opponentId==='manager')};
  if(team && Object.hasOwn(approaches,team.style)){
    const [style,tendency,question,position,...keys]=approaches[team.style];
    data.scouting={style,tendency,question,position,keys};
  }
  return data;
}
export function optionsFor(club,scouting){
  if(!scouting || !club?.squad?.recruitment?.season || club.frozen || !['owner','manager'].includes(club.role))return [];
  const {players,rolePlan}=club.squad;
  const {keys,position}=scouting;
  const ranked=players.filter(p=>p.position===position&&!p.unavailable&&!p.cover&&p.draftAttributes &&
    keys.every(k=>Number.isFinite(p.attributes?.[k]))).map(p=>{
      const readings=keys.map(k=>({name:attributeName(k),value:Math.round(p.attributes[k]*5),
        ...(p.assessment?.ranges?.[k] && {range:p.assessment.ranges[k].join('–')})}));
      return {id:p.id,name:p.name,profile:p.profile,starter:rolePlan?rolePlan.xi.includes(p.id):null,
        readings,total:readings[0].value+readings[1].value};
    }).sort((a,b)=>b.total-a.total);
  // A relevant starter and a bench challenger, even when the two highest
  // readings are both in the XI. Only these two can be tried as a swap.
  const starter=ranked.find(p=>p.starter),bench=ranked.find(p=>p.starter===false);
  return starter&&bench?[starter,bench]:ranked.slice(0,2);
}
