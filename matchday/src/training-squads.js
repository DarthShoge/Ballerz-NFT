import {createHash} from 'node:crypto';
import {appointment} from './coast-assistant.js';
import {officeIdentity} from './office-players.js';
import {technicalSkills} from './training-load.js';
import {GAME_WEEK_MS} from './world-clock.js';

// A named development duty can only use a free slot. Re-evaluate fixture
// proximity and the signed rest and workload limits at booking and completion.
export function trainingHold(choices,week,now,kickoff,minutes){
  const day=GAME_WEEK_MS/7;
  if(minutes>Number(choices.minutes))return 'Recent workload above limit';
  if(Number(choices.rest)===1+Math.floor((now-week)/day))return 'Reserved rest day';
  if(kickoff && Math.abs(kickoff-now)<=day)return 'Recovery around fixture';
}

const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');

export function squads(db,market,week,now){
  const teams=new Map();
  const retired=db.prepare('SELECT 1 FROM career_year_ends WHERE mint=? AND retired=1');
  const identity=officeIdentity(db);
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
    const absence=p.inTransit?'Transfer pending':p.injury?'injury':unavailable.get(p.mint,week)?.reason;
    team.players.set(p.mint,{...p,proof,skills:technicalSkills(p.position),absence});
  }
  const rows=db.prepare(`SELECT c.doc,t.doc AS team,l.payroll, v.epoch FROM office_clubs c LEFT JOIN office_versions v ON v.wallet=c.owner
    JOIN starter_teams t ON c.id=t.club LEFT JOIN office_payroll_links l ON c.id=l.club`).all();
  const pending=db.prepare(`SELECT json_extract(s.job,'$.plan.mint') mint FROM club_sales s
    JOIN transfer_locks l USING(listing) WHERE l.club=? AND s.state IN ('pending','confirmed')`);
  for(const row of rows){
    const c=JSON.parse(row.doc), t=JSON.parse(row.team);
    if(!t.active || c.pending)continue;
    const moving=pending.get(c.id);
    for(const p of t.roster){
      const {mint}=identity(p);
      if(!mint)continue;
      const planned=!t.revisitPlan&&t.rolePlan?.promises?.find(r=>r.id===p.id);
      add('office:'+c.id,c.name,[c.owner,c.manager].filter(Boolean),{
        ...(planned&&mint!==moving?.mint&&{roleDraft:{role:planned.role,start:planned.start}}),
        club:row.payroll??c.id,mint,starter:p,player:p.id,name:p.name,position:p.position,
        ...(p.draftAttributes && {attributes:p.draftAttributes}),
        inTransit:mint===moving?.mint,authority:digest(['starter',c.id,c.owner,mint,...(p.arrival?[p.arrival]:[])]),injury:t.absence[p.id]==='injury'
      });
    }
    const team=teams.get('office:'+c.id);
    const staff=appointment(t,c.owner,row.epoch??0);
    if(team && ['training','both'].includes(staff?.mode))team.staff=staff;
    const duty=t.staffOrders?.find(o=>o.week===week && o.owner===c.owner && o.epoch===(row.epoch??0) &&
      o.season===t.recruitment?.season && o.duty==='delegate' && o.id==='patel' && !o.cancelled && o.proof);
    if(team && duty && duty.season===db.prepare('SELECT season FROM coast_intake WHERE id=1').get()?.season){
      const {player,skill}=duty.choices;
      const p=team.players.get(player);
      const game=t.game && JSON.parse(db.prepare('SELECT doc FROM starter_games WHERE id=?').get(t.game)?.doc??'null');
      const recent=db.prepare('SELECT doc FROM office_reports WHERE club=? ORDER BY at DESC,rowid DESC LIMIT 15')
        .all(c.id).map(r=>JSON.parse(r.doc)).filter(g=>g.score&&!g.ruling).slice(0,3);
      const minutes=recent.reduce((n,g)=>n+(g.players.find(x=>x.id===player&&!x.cover)?.minutes??0),0);
      const kickoff=game?.league?.kickoff??game?.deadline;
      const playing=db.prepare(`SELECT 1 FROM fixtures WHERE json_extract(state,'$.officeClub')=?
        AND json_extract(state,'$.result') IS NULL AND json_extract(state,'$.division') IS NOT NULL`).get(c.id);
      const hold=!p?.starter?.draftAttributes || p.inTransit || t.absence[player] || p.absence || !p.skills.includes(skill)
        ?'Named player unavailable':playing?'Division fixture in progress':trainingHold(duty.choices,week,now,kickoff,minutes)||
        trainingHold(duty.choices,week,now,recent[0]?.at,minutes);
      team.specialist={duty,p,skill,hold};
    }
  }
  for(const p of market)add('registered:'+p.club,p.club+' · registered players',[p.wallet],p);
  return teams;
}
