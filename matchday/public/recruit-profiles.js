// The same visible trade-offs drive the shortlist, the squad and the training room.
// A specialist's two preferred attributes need not be their two highest readings.
export const types={
  GK:[['Shot stopper','reflexes handling passing pace'],['Sweeper keeper','oneOnOnes pace handling aerial'],['Distributor','passing decisions oneOnOnes reflexes']],
  DF:[['Stopper','tackling positioning passing dribbling'],['Cover defender','pace positioning aerial tackling'],['Ball player','passing vision tackling aerial']],
  FB:[['Overlapper','pace crossing tackling aerial'],['Defensive full-back','tackling positioning crossing dribbling'],['Inverted full-back','passing vision crossing aerial']],
  MF:[['Playmaker','vision passing tackling positioning'],['Ball winner','tackling positioning vision dribbling'],['Runner','stamina offBall aerial passing']],
  WM:[['Winger','crossing pace positioning tackling'],['Inside forward','finishing dribbling crossing tackling'],['Wide creator','passing vision pace finishing']],
  FW:[['Poacher','finishing offBall passing aerial'],['Target forward','aerial passing pace dribbling'],['Pressing forward','workRate pace finishing firstTouch']]
};

const focus=new Map(Object.values(types).flat().map(([role,skills])=>[role,skills.split(' ').slice(0,2)]));
export const attributeName=key=>key==='oneOnOnes'?'One on ones':key.replace(/[A-Z]/g,c=>' '+c.toLowerCase()).replace(/^./,c=>c.toUpperCase());
export function signatureSkills(player){
  if(!player?.draftAttributes || !player.attributes)return [];
  return (focus.get(player.profile)??[]).filter(key=>Number.isFinite(player.attributes[key]))
    .map(key=>({key,label:attributeName(key),score:player.assessment?.ranges?.[key]?.join('–')??Math.round(5*player.attributes[key])}));
}
export function signingTier(bb){
  return bb===300000?'Cornerstone':bb===100000?'Specialist':'Standard';
}
