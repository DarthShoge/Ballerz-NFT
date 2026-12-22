import {requireClub as check} from './club-names.js';
import {staffMarket} from './staff-market.js';
import {academyDesk,reviewDeadline} from './academy.js';
import {eligible,specialists} from '../public/development-rules.js';
import {facilities,facilityBudget,goals,buildTerms} from '../public/facility-rules.js';

// Called inside the office transaction. Each paid level has one immutable deadline.
export function facilityDesk(db,prestige){
  db.exec(`
    CREATE TABLE IF NOT EXISTS facility_builds(
      club TEXT NOT NULL, kind TEXT NOT NULL, level INTEGER NOT NULL,
      cost INTEGER NOT NULL, started INTEGER NOT NULL, opens INTEGER NOT NULL,
      PRIMARY KEY(club,kind,level)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS facility_boards(
      club TEXT NOT NULL, kind TEXT NOT NULL, revision INTEGER NOT NULL, plans TEXT NOT NULL,
      PRIMARY KEY(club,kind)
    ) STRICT;
  `);
  const academy=academyDesk(db),market=staffMarket(db,prestige),{welfare}=market;
  const history=db.prepare('SELECT * FROM facility_builds WHERE club=? ORDER BY kind,level');
  const build=db.prepare('INSERT INTO facility_builds VALUES(?,?,?,?,?,?)');
  const board=db.prepare('SELECT * FROM facility_boards WHERE club=? AND kind=?');
  const save=db.prepare(`INSERT INTO facility_boards VALUES(?,?,?,?)
    ON CONFLICT(club,kind) DO UPDATE SET revision=excluded.revision,plans=excluded.plans`);

  function view(id,now,owner,squad){
    const site={coaching:{level:0},youth:{level:0}};
    let remaining=facilityBudget;
    for(const {kind,cost,level,started,opens} of history.all(id)){
      remaining-=cost;
      if(now>=opens)site[kind].level=level;
      else site[kind].work={level,started,opens};
    }
    if(owner)site.remaining=remaining;
    if(squad?.active)for(const kind of Object.keys(facilities)){
      const saved=board.get(id,kind);
      const players=kind==='youth'?squad.academy:squad.players;
      site[kind].revision=String(saved?.revision??0);
      site[kind].plans=JSON.parse(saved?.plans??'[]').filter(plan=>
        players.some(p=>p.id===plan.player) && (!plan.mentor || squad.players.some(p=>p.id===plan.mentor)));
    }
    if(squad?.active){
      academy.view(id,now,squad,site.youth);
      site.staff=market.view(id,now);
      site.people=welfare.view(id,site.staff,squad);
    }
    return site;
  }

  function upgrade(id,p,now){
    check(Object.hasOwn(facilities,p.kind));
    const site=view(id,now,true),current=site[p.kind];
    check(!current.work,'Construction already underway.');
    const next=facilities[p.kind][current.level+1];
    check(next,'Maximum level reached.');
    check(Object.entries(buildTerms(site,p.kind)).every(([k,v])=>p[k]===v) && site.remaining>=next.cost,
      'Facility terms changed. Refresh before signing.');
    build.run(id,p.kind,next.level,next.cost,now,now+next.hours*3600000);
  }

  function plan(id,p,now,squad){
    check(Object.hasOwn(facilities,p.kind) && squad.active && squad.version===p.version);
    const {plans,revision,level}=view(id,now,false,squad)[p.kind];
    check(revision===p.revision,'Plans changed. Refresh before signing.');
    const youth=p.kind==='youth';
    const player=(youth?squad.academy:squad.players).find(x=>x.id===p.player);
    check(player);
    const updated=plans.filter(x=>x.player!==p.player);
    if(p.goal){
      check(goals(player).includes(p.goal));
      check(youth?squad.players.some(x=>x.id===p.mentor):p.mentor==='');
      check(updated.length<facilities[p.kind][level].slots,'No open planning slots.');
      const same=plans.find(x=>x.player===p.player && x.goal===p.goal && x.mentor===p.mentor);
      updated.push({player:p.player,mentor:p.mentor,goal:p.goal,
        ...(youth && {reviewAt:same?.reviewAt??reviewDeadline(now)})});
    }else check(!p.mentor && updated.length<plans.length);
    save.run(id,p.kind,Number(revision)+1,JSON.stringify(updated));
  }
  function hire(id,p,now,squad){
    market.hire(id,p,now,view(id,now,true,squad));
  }

  function respond(id,p,now,squad,actor){
    check(squad.active);
    welfare.respond(id,p,view(id,now,true,squad),actor,now);
  }

  function assign(id,action,p,now,squad,actor){
    check(squad.active && squad.version===p.version);
    const site=view(id,now,false,squad);
    const hire=site.staff.contracts.find(x=>x.contract===p.contract);
    if(action==='staffScout'){
      check(hire?.kind==='youth' && hire.name===p.scout,'Scout contract unavailable.');
      academy.scout(id,p,now,squad,site.youth,hire);
      return welfare.work(hire,[p.player],actor,now);
    }
    if(action==='academyScout')return academy.scout(id,p,now,squad,site.youth);
    const {level,plans,revision}=site.coaching;
    const coach=action==='staffClinic'?
      (hire?.kind==='coaching' && hire.name===p.coach && hire.skills.includes(p.goal) && {...hire,goal:p.goal}):
      specialists.slice(0,level).find(x=>x.name===p.coach);
    check(coach && revision===p.revision,'Check unlocked coaches and current plans.');
    const ids=p.players.split(',');
    check(ids.length<=6 && new Set(ids).size===ids.length);
    const updated=plans.filter(x=>!ids.includes(x.player));
    check(updated.length+ids.length<=facilities.coaching[level].slots,'No open planning slots.');
    for(const player of ids){
      const member=squad.players.find(x=>x.id===player);
      check(member && eligible(member,coach));
      updated.push({player,goal:coach.goal,mentor:'',coach:coach.name,...(hire && {contract:hire.contract})});
    }
    save.run(id,'coaching',Number(revision)+1,JSON.stringify(updated));
    if(hire)welfare.work(hire,ids,actor,now);
  }

  function promote(id,player,now,squad){
    if(squad.active)academy.promote(id,player,now,view(id,now,false,squad).youth);
  }
  return {view,upgrade,plan,assign,promote,hire,respond};
}
