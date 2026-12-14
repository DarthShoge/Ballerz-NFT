import {createHash} from 'node:crypto';
import {technicalSkills} from './training-load.js';

const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');

export function squads(db,market,week){
  const teams=new Map();
  const retired=db.prepare('SELECT 1 FROM career_year_ends WHERE mint=? AND retired=1');
  const registered=db.prepare('SELECT 1 FROM sporting_players WHERE mint=?');
  const delivery=db.prepare('SELECT 1 FROM starter_titles WHERE mint=? AND player=?');
  const unissued=db.prepare('SELECT 1 FROM prospect_issues WHERE mint=? AND slot IS NULL');
  const unavailable=db.prepare('SELECT reason FROM training_absences WHERE mint=? AND week=?');
  function add(id,label,managers,p){
    if(retired.get(p.mint) || unissued.get(p.mint))return;
    let team=teams.get(id);
    if(!team){
      team={id,label,club:p.club,managers,players:new Map()};
      teams.set(id,team);
    }
    if(!team.managers.includes(managers[0]))throw Error('Conflicting club authority.');
    const proof=digest([id,p.mint,p.player,p.name,p.club,p.authority,p.network,p.lastLoan]);
    const absence=p.injury?'injury':unavailable.get(p.mint,week)?.reason;
    team.players.set(p.mint,{...p,proof,skills:technicalSkills(p.position),absence});
  }
  const rows=db.prepare(`SELECT c.doc,t.doc AS team,l.payroll FROM office_clubs c
    JOIN starter_teams t ON c.id=t.club LEFT JOIN office_payroll_links l ON c.id=l.club`).all();
  for(const row of rows){
    const c=JSON.parse(row.doc), t=JSON.parse(row.team);
    if(!t.active || c.pending)continue;
    for(const p of t.roster){
      const bound=p.kind==='club-bound';
      const mint=bound?p.id:p.mint;
      if(!mint || (!bound && (!delivery.get(mint,p.id) || registered.get(mint))))continue;
      add('office:'+c.id,c.name,[c.owner,c.manager].filter(Boolean),{
        club:row.payroll??c.id,mint,starter:p,player:p.id,name:p.name,position:p.position,
        authority:digest(['starter',c.id,c.owner,mint]),injury:t.absence[p.id]==='injury'
      });
    }
  }
  for(const p of market)add('registered:'+p.club,p.club+' · registered players',[p.wallet],p);
  return teams;
}
