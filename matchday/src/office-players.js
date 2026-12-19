import {developmentAbility} from './development-ability.js';
import {technicalSkills} from './training-load.js';

// A club-bound player keeps the same ID through promotion. A paid player has
// a separate sporting ID and may only use the title actually delivered for it.
// Once the sporting register takes over, the old starter entry grants no rights.
export function officeIdentity(db){
  const registered=db.prepare('SELECT 1 FROM sporting_players WHERE mint=?');
  const delivery=db.prepare('SELECT 1 FROM starter_titles WHERE mint=? AND player=?');
  const retired=db.prepare('SELECT 1 FROM career_year_ends WHERE mint=? AND retired=1');
  const pending=db.prepare('SELECT 1 FROM prospect_issues WHERE mint=? AND slot IS NULL');
  return player=>{
    // A Coast demo contract has a local sporting ID only. Never substitute
    // this ID for a mint in delivery, title or transfer checks.
    const bound=player.kind==='club-bound' || (player.kind==='coast-grant' && !player.mint);
    const mint=bound?player.id:player.mint;
    if(!mint || (!bound && !delivery.get(mint,player.id)))return {reason:'Delivery pending'};
    if(retired.get(mint))return {reason:'Retired'};
    if(pending.get(mint))return {reason:'Awaiting registration'};
    if(registered.get(mint))return {reason:'Moved to sporting register'};
    return {mint};
  };
}

export function officePlayers(db){
  const ability=developmentAbility(db);
  // The starter tables are created by the desk during store initialization.
  let identity;
  const gains=db.prepare(`SELECT s.skill,SUM(s.afterMilli-s.beforeMilli) AS gain
    FROM development_skill_changes s JOIN development_results d USING(session,mint)
    WHERE s.mint=? AND d.recordedAt<=? GROUP BY s.skill`);
  return (team,at)=>{
    identity??=officeIdentity(db);
    const absence={...team.absence};
    const roster=team.roster.map(p=>{
      const {mint,reason}=identity(p);
      if(reason){
        absence[p.id]=reason;
        return {...p,unavailable:reason};
      }
      const reading=ability.current(mint,at);
      const changes=gains.all(mint,at).filter(r=>technicalSkills(p.position).includes(r.skill));
      return {...p,trainingId:mint,ability:reading?.ability??p.ability,
        ...(changes.length && {skillGains:Object.fromEntries(changes.map(r=>[r.skill,r.gain]))}),
        ...(absence[p.id] && {unavailable:absence[p.id]})};
    });
    return {roster,absence};
  };
}
